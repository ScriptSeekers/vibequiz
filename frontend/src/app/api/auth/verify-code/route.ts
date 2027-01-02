import { NextRequest, NextResponse } from "next/server";
import { issueSessionForEmail, verifyStoredOtpCode } from "@/lib/server-db";
import { emailService } from "@/services/email.service";

export async function POST(req: NextRequest) {
  try {
    const { email, code, verificationToken } = await req.json();

    if (!email || !code) {
      return NextResponse.json(
        { detail: "Email and code are required", error: "Email and code are required" },
        { status: 400 }
      );
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const cleanedCode = String(code).replace(/\s+/g, "").trim();

    let cookieToken: string | undefined;
    const rawCookie = req.cookies.get("vq_verify_token")?.value;
    if (rawCookie) {
      const pipeIdx = rawCookie.indexOf("|");
      if (pipeIdx > 0) {
        const cookieEmail = rawCookie.slice(0, pipeIdx).trim().toLowerCase();
        if (cookieEmail === normalizedEmail) {
          cookieToken = rawCookie.slice(pipeIdx + 1);
        }
      }
    }

    const isValidInDb = await verifyStoredOtpCode(normalizedEmail, "verify_email", cleanedCode);
    const isValid =
      isValidInDb ||
      emailService.verifyCode(normalizedEmail, cleanedCode, verificationToken) ||
      (cookieToken ? emailService.verifyCode(normalizedEmail, cleanedCode, cookieToken) : false);

    if (!isValid) {
      return NextResponse.json(
        { detail: "Invalid or expired verification code", error: "Invalid or expired verification code" },
        { status: 400 }
      );
    }

    const issued = await issueSessionForEmail(normalizedEmail);
    const res = NextResponse.json({
      success: true,
      message: "Email successfully verified",
      ...(issued ? { user: issued.user, token: issued.token } : {}),
    });
    res.cookies.delete("vq_verify_token");
    return res;
  } catch (err: unknown) {
    console.error("Verification error:", err);
    const msg = err instanceof Error ? err.message : "Failed to verify code";
    return NextResponse.json({ detail: msg, error: msg }, { status: 500 });
  }
}
