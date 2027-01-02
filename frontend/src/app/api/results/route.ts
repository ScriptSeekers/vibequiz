import { NextResponse } from "next/server";
import { getAuthenticatedContext, listUserResults, saveUserResult } from "@/lib/server-db";

export async function GET(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }
  const results = await listUserResults(ctx.user.id);
  return NextResponse.json({ results });
}

export async function POST(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  try {
    const payload = await req.json();
    const saved = await saveUserResult(ctx.user.id, payload);
    return NextResponse.json({ result: saved });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not save result.";
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
