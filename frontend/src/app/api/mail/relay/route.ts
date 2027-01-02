import crypto from "crypto";
import nodemailer from "nodemailer";
import { NextResponse } from "next/server";

const smtpUser = process.env.SMTP_USER || "";
const smtpPass = process.env.SMTP_PASSWORD || "";
const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
const smtpPort = Number(process.env.SMTP_PORT) || 587;

export async function POST(req: Request) {
  try {
    if (!smtpUser || !smtpPass) {
      return NextResponse.json({ error: "SMTP not configured" }, { status: 500 });
    }

    const ts = req.headers.get("x-relay-timestamp") || "";
    const sigHex = req.headers.get("x-relay-signature") || "";
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 120) {
      return NextResponse.json({ error: "Unauthorized relay timestamp" }, { status: 401 });
    }

    const body = await req.json();
    const toEmail = String(body.toEmail || "").trim().toLowerCase();
    const subject = String(body.subject || "");
    const htmlBody = String(body.htmlBody || "");
    const senderLabel = String(body.senderLabel || "Vibe Quiz").replace(/["\r\n]/g, "");

    if (!toEmail || !subject || !htmlBody) {
      return NextResponse.json({ error: "Missing email fields" }, { status: 400 });
    }

    const bodyHash = crypto.createHash("sha256").update(htmlBody).digest("hex");
    const expectedHex = crypto
      .createHmac("sha256", smtpPass)
      .update(`${ts}|${toEmail}|${subject}|${bodyHash}`)
      .digest("hex");

    if (!/^[0-9a-f]{64}$/i.test(sigHex)) {
      return NextResponse.json({ error: "Unauthorized relay signature" }, { status: 401 });
    }
    const provided = Buffer.from(sigHex, "hex");
    const expected = Buffer.from(expectedHex, "hex");
    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
      return NextResponse.json({ error: "Invalid relay signature" }, { status: 401 });
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: false,
      auth: { user: smtpUser, pass: smtpPass },
    });

    await transporter.sendMail({
      from: `"${senderLabel}" <${smtpUser}>`,
      to: toEmail,
      subject,
      html: htmlBody,
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Relay failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
