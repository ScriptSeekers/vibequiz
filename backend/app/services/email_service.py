import hashlib
import hmac
import html
import secrets
import smtplib
import socket
import time
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional, Tuple

import httpx

from app.config import settings
from app.database import get_db

_CODE_TTL_SECONDS = 15 * 60  # 15 minutes
_RESEND_COOLDOWN_SECONDS = 45
_MAX_OTP_ATTEMPTS = 5


def _generate_otp() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def _check_cooldown(email: str, purpose: str) -> Optional[int]:
    normalized = email.strip().lower()
    now_ts = time.time()
    with get_db() as conn:
        row = conn.execute(
            "SELECT last_sent_at FROM verification_codes WHERE email = ? AND purpose = ?",
            (normalized, purpose),
        ).fetchone()
        if row and row["last_sent_at"]:
            elapsed = now_ts - float(row["last_sent_at"])
            if elapsed < _RESEND_COOLDOWN_SECONDS:
                return int(_RESEND_COOLDOWN_SECONDS - elapsed)
    return None


def _store_code(email: str, code: str, purpose: str = "verify_email") -> None:
    normalized = email.strip().lower()
    now_ts = time.time()
    expires_at = now_ts + _CODE_TTL_SECONDS
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO verification_codes (email, purpose, code, attempts, last_sent_at, expires_at, created_at)
            VALUES (?, ?, ?, 0, ?, ?, ?)
            ON CONFLICT(email, purpose) DO UPDATE SET
                code = excluded.code,
                attempts = 0,
                last_sent_at = excluded.last_sent_at,
                expires_at = excluded.expires_at,
                created_at = excluded.created_at
            """,
            (normalized, purpose, code, now_ts, expires_at, now_iso),
        )


def verify_code(email: str, code: str, purpose: str = "verify_email") -> bool:
    normalized = email.strip().lower()
    submitted = code.strip()

    with get_db() as conn:
        row = conn.execute(
            "SELECT code, attempts, expires_at FROM verification_codes WHERE email = ? AND purpose = ?",
            (normalized, purpose),
        ).fetchone()
        if not row:
            return False
        if time.time() > float(row["expires_at"]) or int(row["attempts"]) >= _MAX_OTP_ATTEMPTS:
            conn.execute(
                "DELETE FROM verification_codes WHERE email = ? AND purpose = ?",
                (normalized, purpose),
            )
            return False
        if secrets.compare_digest(row["code"], submitted):
            conn.execute(
                "DELETE FROM verification_codes WHERE email = ? AND purpose = ?",
                (normalized, purpose),
            )
            return True

        next_attempts = int(row["attempts"]) + 1
        if next_attempts >= _MAX_OTP_ATTEMPTS:
            conn.execute(
                "DELETE FROM verification_codes WHERE email = ? AND purpose = ?",
                (normalized, purpose),
            )
        else:
            conn.execute(
                "UPDATE verification_codes SET attempts = ? WHERE email = ? AND purpose = ?",
                (next_attempts, normalized, purpose),
            )
        return False


def _send_via_https_relay(to_email: str, subject: str, html_body: str, sender_label: str) -> None:
    frontend = (settings.FRONTEND_URL or "").strip().rstrip("/")
    if not frontend.startswith("https://"):
        raise RuntimeError("No HTTPS mail relay configured.")

    ts = str(int(time.time()))
    body_hash = hashlib.sha256(html_body.encode("utf-8")).hexdigest()
    normalized_to = to_email.strip().lower()
    signing_msg = f"{ts}|{normalized_to}|{subject}|{body_hash}".encode("utf-8")
    sig = hmac.new(settings.SMTP_PASSWORD.encode("utf-8"), signing_msg, hashlib.sha256).hexdigest()

    resp = httpx.post(
        f"{frontend}/api/mail/relay",
        json={
            "toEmail": normalized_to,
            "subject": subject,
            "htmlBody": html_body,
            "senderLabel": sender_label,
        },
        headers={
            "x-relay-timestamp": ts,
            "x-relay-signature": sig,
        },
        timeout=20.0,
    )
    if resp.status_code != 200:
        raise RuntimeError(f"HTTPS mail relay error ({resp.status_code}): {resp.text[:200]}")


def _send_smtp_html(to_email: str, subject: str, html_body: str, sender_label: str = "Vibe Quiz") -> None:
    if not settings.is_smtp_configured:
        raise RuntimeError("SMTP credentials are not configured on the backend.")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{sender_label} <{settings.SMTP_USER}>"
    msg["To"] = to_email
    msg.attach(MIMEText(html_body, "html"))

    try:
        # Resolve IPv4 explicitly first to avoid IPv6-only unreachable errors on cloud containers
        ipv4 = socket.getaddrinfo(settings.SMTP_HOST, settings.SMTP_PORT, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        with smtplib.SMTP(timeout=6) as server:
            server.connect(ipv4, settings.SMTP_PORT)
            server._host = settings.SMTP_HOST  # Preserve SNI/certificate hostname for TLS
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.sendmail(settings.SMTP_USER, [to_email], msg.as_string())
    except Exception as smtp_exc:
        # Render Free tier blocks outbound SMTP port 587; relay securely over HTTPS via Vercel frontend
        try:
            _send_via_https_relay(to_email, subject, html_body, sender_label)
        except Exception as relay_exc:
            raise RuntimeError(f"SMTP failed ({smtp_exc}) and relay failed ({relay_exc})") from smtp_exc


def send_verification_email(to_email: str, full_name: str | None = None, enforce_cooldown: bool = True) -> Tuple[bool, str]:
    normalized = to_email.strip().lower()
    if enforce_cooldown:
        remaining = _check_cooldown(normalized, "verify_email")
        if remaining is not None and remaining > 0:
            return False, f"Please wait {remaining}s before requesting another verification code."

    code = _generate_otp()
    _store_code(normalized, code, purpose="verify_email")

    safe_name = html.escape((full_name or "").strip() or "Learner")
    year = datetime.now(timezone.utc).year

    html_content = f"""
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #7655E8 0%, #477CF4 100%); padding: 32px 24px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px;">Vibe Quiz</h1>
        <p style="margin: 8px 0 0; font-size: 14px; opacity: 0.9;">AI-Powered Assessment &amp; Learning Platform</p>
      </div>
      <div style="padding: 32px 28px; color: #1e293b;">
        <h2 style="font-size: 20px; font-weight: 700; margin-top: 0; color: #0f172a;">Verify Your Email Address</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #475569;">
          Hello {safe_name},<br/>
          Thank you for registering with Vibe Quiz. Please use the 6-digit verification code below to verify your account and activate your study workspace:
        </p>
        <div style="text-align: center; margin: 32px 0;">
          <div style="display: inline-block; padding: 16px 36px; background: #f1f5f9; border: 2px dashed #7655E8; border-radius: 16px; font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #7655E8;">
            {code}
          </div>
          <p style="font-size: 12px; color: #94a3b8; margin-top: 10px;">Valid for 15 minutes. Never share this code with anyone.</p>
        </div>
        <p style="font-size: 13px; line-height: 1.5; color: #64748b; border-top: 1px solid #f1f5f9; padding-top: 20px; margin-bottom: 0;">
          If you did not request this verification, you can safely ignore this email.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 18px 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #f1f5f9;">
        &copy; {year} Vibe Quiz. Built for intelligent mastery.
      </div>
    </div>
    """

    try:
        _send_smtp_html(
            to_email=normalized,
            subject=f"{code} is your Vibe Quiz verification code",
            html_body=html_content,
            sender_label="Vibe Quiz",
        )
        return True, f"Verification code sent to {normalized}"
    except Exception as exc:
        return False, str(exc)


def send_password_reset_email(to_email: str) -> Tuple[bool, str]:
    normalized = to_email.strip().lower()
    remaining = _check_cooldown(normalized, "reset_password")
    if remaining is not None and remaining > 0:
        return False, f"Please wait {remaining}s before requesting another reset code."

    code = _generate_otp()
    _store_code(normalized, code, purpose="reset_password")

    html_content = f"""
    <div style="font-family: 'Segoe UI', Tahoma, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 16px; background: #ffffff;">
      <h2 style="color: #7655E8; margin-top: 0;">Reset Your Password</h2>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Use the 6-digit security code below to reset your Vibe Quiz password. This code expires in 15 minutes.
      </p>
      <div style="text-align: center; margin: 24px 0;">
        <span style="display: inline-block; padding: 12px 28px; background: #f3f0fe; border-radius: 12px; font-family: monospace; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #7655E8;">
          {code}
        </span>
      </div>
      <p style="font-size: 12px; color: #94a3b8; margin-bottom: 0;">
        If you didn't request a password reset, you can safely ignore this message.
      </p>
    </div>
    """

    try:
        _send_smtp_html(
            to_email=normalized,
            subject=f"Reset your Vibe Quiz password ({code})",
            html_body=html_content,
            sender_label="Vibe Quiz Security",
        )
        return True, f"Password reset code sent to {normalized}"
    except Exception as exc:
        return False, str(exc)


def send_quiz_scorecard_email(to_email: str, quiz_title: str, score_percent: float, grade: str) -> Tuple[bool, str]:
    normalized = to_email.strip().lower()
    safe_title = html.escape(quiz_title)
    safe_grade = html.escape(grade)
    html_content = f"""
    <div style="font-family: 'Segoe UI', Tahoma, sans-serif; max-width: 540px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 16px; background: #ffffff;">
      <h2 style="color: #0f172a; margin-top: 0;">Assessment Completed!</h2>
      <p style="font-size: 14px; color: #475569;">Congratulations on completing <strong>{safe_title}</strong>.</p>
      <div style="background: #f8fafc; padding: 18px; border-radius: 12px; margin: 20px 0;">
        <p style="margin: 0; font-size: 14px; color: #475569;">Score: <strong style="font-size: 22px; color: #7655E8;">{round(score_percent)}%</strong></p>
        <p style="margin: 8px 0 0; font-size: 14px; color: #475569;">Performance Grade: <strong>{safe_grade}</strong></p>
      </div>
      <p style="font-size: 12px; color: #64748b; margin-bottom: 0;">Review full explanations and topic breakdowns on your Vibe Quiz dashboard.</p>
    </div>
    """

    try:
        _send_smtp_html(
            to_email=normalized,
            subject=f"Your Quiz Results: {quiz_title} — {round(score_percent)}% ({grade})",
            html_body=html_content,
            sender_label="Vibe Quiz Reports",
        )
        return True, f"Scorecard sent to {normalized}"
    except Exception as exc:
        return False, str(exc)
