import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/server-db";
import { emailService } from "@/services/email.service";

export async function POST(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const sent = await emailService.sendQuizReportEmail(
      ctx.user.email,
      String(body.quizTitle || "Quiz"),
      Number(body.scorePercent || 0),
      String(body.grade || "F")
    );
    if (!sent) {
      return NextResponse.json({ detail: "Could not send scorecard email." }, { status: 500 });
    }
    return NextResponse.json({ success: true, message: `Scorecard sent to ${ctx.user.email}` });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not send scorecard email.";
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
