import { createGuestSession, GUEST_COOKIE_NAME, resolveGuestSession } from "@photobook/auth";
import { getDatabase } from "@photobook/db";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import { serverEnv } from "@/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

export async function POST() {
  const database = getDatabase().db;
  const cookieStore = await cookies();
  const existingToken = cookieStore.get(GUEST_COOKIE_NAME)?.value;

  if (existingToken) {
    const existing = await resolveGuestSession(database, existingToken);
    if (existing) {
      return NextResponse.json(
        { created: false, expiresAt: existing.expiresAt.toISOString() },
        { headers: NO_STORE },
      );
    }
  }

  const created = await createGuestSession(database, {
    ttlDays: serverEnv.GUEST_SESSION_TTL_DAYS,
  });

  cookieStore.set(GUEST_COOKIE_NAME, created.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: serverEnv.AUTH_URL.startsWith("https://"),
    path: "/",
    maxAge: serverEnv.GUEST_SESSION_TTL_DAYS * 24 * 60 * 60,
  });

  return NextResponse.json(
    { created: true, expiresAt: created.session.expiresAt.toISOString() },
    { status: 201, headers: NO_STORE },
  );
}
