import { consumeAdminSetupToken, generateOpaqueToken } from "@photobook/auth";
import { getDatabase } from "@photobook/db";
import { sessions } from "@photobook/db/schema";
import { NextResponse, type NextRequest } from "next/server";

import { serverEnv } from "@/env";
import { sessionCookieName } from "@/lib/admin-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const database = getDatabase().db;

  try {
    const admin = await consumeAdminSetupToken(database, token);
    const sessionToken = generateOpaqueToken(48);
    const maxAgeSeconds = serverEnv.ADMIN_SESSION_MAX_HOURS * 60 * 60;
    const now = new Date();

    await database.insert(sessions).values({
      sessionToken,
      userId: admin.userId,
      expires: new Date(now.getTime() + maxAgeSeconds * 1000),
      lastSeenAt: now,
      createdAt: now,
    });

    const response = NextResponse.redirect(new URL("/admin/2fa/setup", serverEnv.AUTH_URL));
    response.cookies.set(sessionCookieName(serverEnv.AUTH_URL), sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: serverEnv.AUTH_URL.startsWith("https://"),
      path: "/",
      maxAge: maxAgeSeconds,
    });
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
    return response;
  } catch {
    const response = NextResponse.redirect(
      new URL("/admin/setup?error=invalid", serverEnv.AUTH_URL),
    );
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
    return response;
  }
}
