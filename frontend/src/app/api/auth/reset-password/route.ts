import { NextResponse } from "next/server";
import { resetPasswordForEmail, verifyStoredOtpCode } from "@/lib/server-db";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").replace(/\s+/g, "").trim();
    const newPassword = String(body.newPassword || "");

    if (!email || !code) {
      return NextResponse.json({ detail: "Email and verification code are required." }, { status: 400 });
    }

    const valid = await verifyStoredOtpCode(email, "reset_password", code);
    if (!valid) {
      return NextResponse.json({ detail: "Invalid or expired password reset code." }, { status: 400 });
    }

    await resetPasswordForEmail(email, newPassword);
    return NextResponse.json({
      success: true,
      message: "Your password has been updated. You may now sign in.",
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not reset password.";
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
