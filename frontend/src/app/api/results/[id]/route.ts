import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext, getUserResult } from "@/lib/server-db";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  const { id } = await context.params;
  const result = await getUserResult(ctx.user.id, id);
  if (!result) {
    return NextResponse.json({ detail: "Result not found." }, { status: 404 });
  }
  return NextResponse.json({ result });
}
