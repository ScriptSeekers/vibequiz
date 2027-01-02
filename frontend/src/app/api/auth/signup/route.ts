import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  AuthConflictError,
  isSmtpConfigured,
  registerUser,
  storeOtpCode,
} from "@/lib/server-db";
import { emailService } from "@/services/email.service";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const fullName = String(body.fullName || "");
    const email = String(body.email || "");
    const password = String(body.password || "");
    const smtpEnabled = isSmtpConfigured();

    const { user, token } = await registerUser(fullName, email, password, !smtpEnabled);

    if (!smtpEnabled) {
      return NextResponse.json({
        user,
        token,
        requiresVerification: false,
        verificationMessage: null,
      });
    }

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    await storeOtpCode(user.email, "verify_email", otpCode);

    const mailRes = await emailService.sendVerificationEmail(user.email, user.fullName, otpCode);
    if (!mailRes.success) {
      return NextResponse.json(
        { detail: `Could not send verification OTP email: ${mailRes.message}` },
        { status: 502 }
      );
    }

    const res = NextResponse.json({
      user,
      token: null,
      requiresVerification: true,
      verificationMessage: mailRes.message,
      verificationToken: mailRes.verificationToken,
    });
    if (mailRes.verificationToken) {
      res.cookies.set("vq_verify_token", `${user.email}|${mailRes.verificationToken}`, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 15 * 60,
      });
    }
    return res;
  } catch (err: unknown) {
    if (err instanceof AuthConflictError) {
      return NextResponse.json({ detail: err.message }, { status: 409 });
    }
    const msg = err instanceof Error ? err.message : "Could not create account.";
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
