import { NextResponse } from "next/server";
import {
  authenticateUser,
  AuthPermissionError,
  AuthUnauthorizedError,
} from "@/lib/server-db";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { user, token } = await authenticateUser(
      String(body.email || ""),
      String(body.password || "")
    );
    return NextResponse.json({ user, token });
  } catch (err: unknown) {
    if (err instanceof AuthPermissionError) {
      return NextResponse.json({ detail: err.message }, { status: 403 });
    }
    if (err instanceof AuthUnauthorizedError) {
      return NextResponse.json({ detail: err.message }, { status: 401 });
    }
    const msg = err instanceof Error ? err.message : "Sign in failed.";
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
