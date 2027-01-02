import hashlib
import hmac
import re
import secrets
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from app.config import settings
from app.database import get_db

_PBKDF2_ITERATIONS = 120_000
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def validate_email(email: str) -> str:
    normalized = (email or "").strip().lower()
    if not _EMAIL_RE.match(normalized):
        raise ValueError("Please provide a valid email address.")
    return normalized


def validate_password_strength(password: str) -> None:
    if (
        not password
        or len(password) < 8
        or not re.search(r"[A-Z]", password)
        or not re.search(r"[0-9]", password)
    ):
        raise ValueError(
            "Password must be at least 8 characters and include an uppercase letter and a number."
        )


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    ).hex()
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iter_str, salt, expected_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        actual_hex = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            iterations,
        ).hex()
        return hmac.compare_digest(actual_hex, expected_hex)
    except Exception:
        return False


def _row_to_user(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "fullName": row["full_name"],
        "email": row["email"],
        "avatarUrl": row["avatar_url"],
        "role": row["role"],
        "educationLevel": row["education_level"],
        "preferredLanguage": row["preferred_language"],
        "bio": row["bio"],
        "emailVerified": bool(row["email_verified"]),
        "createdAt": row["created_at"],
    }


def _create_session(conn: Any, user_id: str) -> str:
    token = f"vq_{secrets.token_urlsafe(32)}"
    expires_at = time.time() + (settings.SESSION_TTL_DAYS * 86400)
    conn.execute(
        "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        (token, user_id, expires_at, _now_iso()),
    )
    return token


def register_user(
    full_name: str, email: str, password: str, auto_verify: bool = False
) -> Tuple[Dict[str, Any], Optional[str]]:
    normalized = validate_email(email)
    validate_password_strength(password)
    if len((full_name or "").strip()) < 2:
        raise ValueError("Full name must be at least 2 characters.")

    user_id = f"usr_{secrets.token_hex(8)}"
    now = _now_iso()
    pw_hash = hash_password(password)
    verified_flag = 1 if auto_verify else 0

    with get_db() as conn:
        existing = conn.execute("SELECT * FROM users WHERE email = ?", (normalized,)).fetchone()
        if existing:
            if bool(existing["email_verified"]):
                raise ValueError("An account with this email already exists.")
            conn.execute(
                """
                UPDATE users
                SET full_name = ?, password_hash = ?, email_verified = ?, updated_at = ?
                WHERE id = ?
                """,
                (full_name.strip(), pw_hash, verified_flag, now, existing["id"]),
            )
            token = _create_session(conn, existing["id"]) if auto_verify else None
            row = conn.execute("SELECT * FROM users WHERE id = ?", (existing["id"],)).fetchone()
            return _row_to_user(row), token

        conn.execute(
            """
            INSERT INTO users (
                id, email, password_hash, full_name, role, education_level,
                preferred_language, bio, avatar_url, email_verified, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'student', 'undergraduate', 'english', '', NULL, ?, ?, ?)
            """,
            (user_id, normalized, pw_hash, full_name.strip(), verified_flag, now, now),
        )
        token = _create_session(conn, user_id) if auto_verify else None
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _row_to_user(row), token


def authenticate_user(email: str, password: str) -> Tuple[Dict[str, Any], str]:
    normalized = (email or "").strip().lower()
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (normalized,)).fetchone()
        if not row or not verify_password(password, row["password_hash"]):
            raise ValueError("Invalid email or password.")
        if settings.is_smtp_configured and not bool(row["email_verified"]):
            raise PermissionError(
                "Email not verified. Please check your inbox and verify your account before signing in."
            )
        token = _create_session(conn, row["id"])
        return _row_to_user(row), token


def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    normalized = (email or "").strip().lower()
    if not normalized:
        return None
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (normalized,)).fetchone()
        return _row_to_user(row) if row else None


def issue_session_for_email(email: str) -> Tuple[Dict[str, Any], str]:
    normalized = (email or "").strip().lower()
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (normalized,)).fetchone()
        if not row:
            raise ValueError("Account not found.")
        conn.execute(
            "UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?",
            (_now_iso(), row["id"]),
        )
        token = _create_session(conn, row["id"])
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
        return _row_to_user(updated), token


def get_user_by_token(token: Optional[str]) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    now_ts = time.time()
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT u.* FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.expires_at > ?
            """,
            (token, now_ts),
        ).fetchone()
        if not row:
            conn.execute("DELETE FROM sessions WHERE token = ? AND expires_at <= ?", (token, now_ts))
            return None
        return _row_to_user(row)


def revoke_session(token: Optional[str]) -> None:
    if not token:
        return
    with get_db() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))


def mark_email_verified(email: str) -> None:
    normalized = email.strip().lower()
    with get_db() as conn:
        conn.execute(
            "UPDATE users SET email_verified = 1, updated_at = ? WHERE email = ?",
            (_now_iso(), normalized),
        )


def update_user_profile(
    user_id: str,
    full_name: Optional[str] = None,
    education_level: Optional[str] = None,
    preferred_language: Optional[str] = None,
    bio: Optional[str] = None,
) -> Dict[str, Any]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise ValueError("User not found.")

        conn.execute(
            """
            UPDATE users
            SET full_name = ?, education_level = ?, preferred_language = ?, bio = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                full_name.strip() if full_name is not None and full_name.strip() else row["full_name"],
                education_level or row["education_level"],
                preferred_language or row["preferred_language"],
                bio if bio is not None else row["bio"],
                _now_iso(),
                user_id,
            ),
        )
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _row_to_user(updated)


def change_password_for_email(email: str, new_password: str) -> None:
    normalized = email.strip().lower()
    validate_password_strength(new_password)
    pw_hash = hash_password(new_password)
    with get_db() as conn:
        row = conn.execute("SELECT id FROM users WHERE email = ?", (normalized,)).fetchone()
        if not row:
            raise ValueError("No account found with that email address.")
        conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (pw_hash, _now_iso(), row["id"]),
        )
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))


def change_password_for_user(user_id: str, current_password: str, new_password: str) -> None:
    validate_password_strength(new_password)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row or not verify_password(current_password, row["password_hash"]):
            raise ValueError("Current password is incorrect.")
        conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (hash_password(new_password), _now_iso(), user_id),
        )
