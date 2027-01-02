import { NextResponse } from "next/server";
import { emailService } from "@/services/email.service";

export async function POST(req: Request) {
  try {
    const { email, code, verificationToken } = await req.json();

    if (!email || !code) {
      return NextResponse.json({ error: "Email and code are required" }, { status: 400 });
    }

    const isValid = emailService.verifyCode(email, code, verificationToken);

    if (isValid) {
      return NextResponse.json({ success: true, message: "Email successfully verified" });
    } else {
      return NextResponse.json({ error: "Invalid or expired verification code" }, { status: 400 });
    }
  } catch (err: unknown) {
    console.error("Verification error:", err);
    const msg = err instanceof Error ? err.message : "Failed to verify code";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
