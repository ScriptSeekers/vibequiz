import { NextResponse } from "next/server";
import { extractBearerToken, revokeSessionToken } from "@/lib/server-db";

export async function POST(req: Request) {
  const token = extractBearerToken(req);
  await revokeSessionToken(token);
  return NextResponse.json({ success: true });
}
