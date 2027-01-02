import crypto from "crypto";
import { NextResponse } from "next/server";
import { checkOtpCooldown, getUserByEmail, storeOtpCode } from "@/lib/server-db";
import { emailService } from "@/services/email.service";

export async function POST(req: Request) {
  try {
    const { email, fullName } = await req.json();

    if (!email || typeof email !== "string") {
      return NextResponse.json({ detail: "Email is required", error: "Email is required" }, { status: 400 });
    }

    const normalized = email.trim().toLowerCase();
    const user = await getUserByEmail(normalized);
    if (!user || user.emailVerified) {
      return NextResponse.json({
        success: true,
        message: "If this account is pending verification, a verification code has been sent.",
      });
    }

    const waitSec = await checkOtpCooldown(normalized, "verify_email");
    if (waitSec !== null && waitSec > 0) {
      const msg = `Please wait ${waitSec}s before requesting another verification code.`;
      return NextResponse.json({ detail: msg, error: msg }, { status: 429 });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    await storeOtpCode(normalized, "verify_email", code);

    const result = await emailService.sendVerificationEmail(
      normalized,
      user.fullName || fullName,
      code
    );

    if (result.success) {
      const res = NextResponse.json({
        success: true,
        message: result.message,
        verificationToken: result.verificationToken,
      });
      if (result.verificationToken) {
        const cookieVal = `${normalized}|${result.verificationToken}`;
        res.cookies.set("vq_verify_token", cookieVal, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 15 * 60,
        });
      }
      return res;
    }

    return NextResponse.json({ detail: result.message, error: result.message }, { status: 500 });
  } catch (err: unknown) {
    console.error("API error:", err);
    const msg = err instanceof Error ? err.message : "Failed to process request";
    return NextResponse.json({ detail: msg, error: msg }, { status: 500 });
  }
}
