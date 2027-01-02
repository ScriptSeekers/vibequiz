import { NextResponse } from "next/server";
import { changeUserPassword, getAuthenticatedContext } from "@/lib/server-db";

export async function POST(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  try {
    const body = await req.json();
    await changeUserPassword(
      ctx.record,
      String(body.currentPassword || ""),
      String(body.newPassword || "")
    );
    return NextResponse.json({ success: true, message: "Password updated successfully." });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not update password.";
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
