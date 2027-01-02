import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/server-db";

export async function GET(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }
  return NextResponse.json({ user: ctx.user });
}
