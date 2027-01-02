import { NextResponse } from "next/server";
import { getAuthenticatedContext, listUserQuizzes, saveUserQuiz } from "@/lib/server-db";

export async function GET(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }
  const quizzes = await listUserQuizzes(ctx.user.id);
  return NextResponse.json({ quizzes });
}

export async function POST(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  try {
    const payload = await req.json();
    const saved = await saveUserQuiz(ctx.user.id, payload);
    return NextResponse.json({ quiz: saved });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not save quiz.";
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
