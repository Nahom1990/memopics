import { resolveApiSession, serializeApiSession } from "@photobook/auth";
import { getDatabase } from "@photobook/db";
import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await resolveApiSession(
    getDatabase().db,
    request.headers.get("cookie") ?? undefined,
  );

  return NextResponse.json(
    { session: serializeApiSession(session) },
    { headers: { "cache-control": "no-store" } },
  );
}
