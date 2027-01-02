import { NextRequest, NextResponse } from "next/server";
import {
  deleteUserQuiz,
  getAuthenticatedContext,
  getUserQuiz,
  stripQuizAnswers,
} from "@/lib/server-db";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  const { id } = await context.params;
  const quiz = await getUserQuiz(ctx.user.id, id);
  if (!quiz) {
    return NextResponse.json({ detail: "Quiz not found." }, { status: 404 });
  }

  const includeAnswers = req.nextUrl.searchParams.get("include_answers") !== "false";
  return NextResponse.json({ quiz: includeAnswers ? quiz : stripQuizAnswers(quiz) });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  const { id } = await context.params;
  const deleted = await deleteUserQuiz(ctx.user.id, id);
  if (!deleted) {
    return NextResponse.json({ detail: "Quiz not found." }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
