import crypto from "crypto";
import { NextResponse } from "next/server";
import { checkOtpCooldown, getUserByEmail, storeOtpCode } from "@/lib/server-db";
import { emailService } from "@/services/email.service";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ detail: "Email is required." }, { status: 400 });
    }

    const user = await getUserByEmail(email);
    if (!user) {
      return NextResponse.json({
        success: true,
        message: "If an account exists for that email, a password reset code has been sent.",
      });
    }

    const waitSec = await checkOtpCooldown(user.email, "reset_password");
    if (waitSec !== null && waitSec > 0) {
      return NextResponse.json(
        { detail: `Please wait ${waitSec}s before requesting another reset code.` },
        { status: 429 }
      );
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    await storeOtpCode(user.email, "reset_password", code);
    const sent = await emailService.sendPasswordResetEmail(user.email, code);
    if (!sent) {
      return NextResponse.json({ detail: "Could not dispatch password reset email." }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: `Password reset code sent to ${user.email}`,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to send password reset code.";
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
