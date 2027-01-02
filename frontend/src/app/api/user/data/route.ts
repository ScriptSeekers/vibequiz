import { NextResponse } from "next/server";
import { clearUserData, getAuthenticatedContext } from "@/lib/server-db";

export async function DELETE(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }
  const deleted = await clearUserData(ctx.user.id);
  return NextResponse.json({ success: true, ...deleted });
}
