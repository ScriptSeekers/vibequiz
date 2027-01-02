import { NextResponse } from "next/server";
import { evaluateQuizSubmission, getAuthenticatedContext } from "@/lib/server-db";

export async function POST(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const evaluated = await evaluateQuizSubmission(
      ctx.user.id,
      String(body.quizId || ""),
      body.userAnswers || {},
      Number(body.timeSpentSeconds) || 30,
      body.attemptId ? String(body.attemptId) : undefined,
      body.quizSnapshot || null
    );
    return NextResponse.json({ result: evaluated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not evaluate quiz.";
    return NextResponse.json({ detail: msg }, { status: 404 });
  }
}
