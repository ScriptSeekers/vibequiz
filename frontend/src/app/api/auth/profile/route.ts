import { NextResponse } from "next/server";
import { getAuthenticatedContext, updateUserProfile } from "@/lib/server-db";

export async function PATCH(req: Request) {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return NextResponse.json({ detail: "Authentication required. Please sign in." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const updated = await updateUserProfile(ctx.record, {
      fullName: body.fullName,
      educationLevel: body.educationLevel,
      preferredLanguage: body.preferredLanguage,
      bio: body.bio,
    });
    return NextResponse.json({ user: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not update profile.";
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
