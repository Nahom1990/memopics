import type { Database } from "@photobook/db";
import { sessions, users } from "@photobook/db/schema";
import { eq } from "drizzle-orm";

import { resolveGuestSession } from "./guest";
import { assertAdminTwoFactor, AuthorizationError, requireRole, type AuthRole } from "./roles";
import { AUTH_SESSION_COOKIE_NAMES, GUEST_COOKIE_NAME, parseCookieHeader } from "./tokens";

export interface UserSession {
  kind: "user";
  userId: string;
  email: string;
  name: string | null;
  role: Extract<AuthRole, "customer" | "designer" | "admin">;
  twoFactorEnabled: boolean;
}

export interface GuestAuthSession {
  kind: "guest";
  guestSessionId: string;
  role: "guest";
}

export interface AnonymousSession {
  kind: "anonymous";
  role: "guest";
}

export type ApiSession = UserSession | GuestAuthSession | AnonymousSession;

export async function resolveApiSession(
  db: Database,
  cookieHeader: string | undefined,
  now: Date = new Date(),
): Promise<ApiSession> {
  const cookies = parseCookieHeader(cookieHeader);
  const sessionToken = AUTH_SESSION_COOKIE_NAMES.map((name) => cookies.get(name)).find(Boolean);

  if (sessionToken) {
    const [row] = await db
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        twoFactorEnabled: users.twoFactorEnabled,
        expires: sessions.expires,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.sessionToken, sessionToken))
      .limit(1);

    if (row && row.expires > now) {
      return {
        kind: "user",
        userId: row.userId,
        email: row.email,
        name: row.name,
        role: row.role,
        twoFactorEnabled: row.twoFactorEnabled,
      };
    }
  }

  const guestToken = cookies.get(GUEST_COOKIE_NAME);
  if (guestToken) {
    const guest = await resolveGuestSession(db, guestToken, now);
    if (guest) {
      return {
        kind: "guest",
        guestSessionId: guest.id,
        role: "guest",
      };
    }
  }

  return { kind: "anonymous", role: "guest" };
}

export function requireUser(session: ApiSession): UserSession {
  if (session.kind !== "user") {
    throw new AuthorizationError(401, "not_authenticated", "Sign in to continue.");
  }
  return session;
}

export function requireApiRole(session: ApiSession, required: AuthRole): ApiSession {
  if (session.kind !== "user") {
    throw new AuthorizationError(401, "not_authenticated", "Sign in to continue.");
  }

  requireRole(session.role, required);

  if (required === "admin") {
    assertAdminTwoFactor(session);
  }

  return session;
}

export type SerializedApiSession =
  | {
      kind: "user";
      role: Extract<AuthRole, "customer" | "designer" | "admin">;
      user: {
        id: string;
        email: string;
        name: string | null;
        role: Extract<AuthRole, "customer" | "designer" | "admin">;
        twoFactorEnabled: boolean;
      };
    }
  | { kind: "guest"; role: "guest"; guestSessionId: string }
  | { kind: "anonymous"; role: "guest" };

/** Stable public shape shared by the API and the Next.js session route. */
export function serializeApiSession(session: ApiSession): SerializedApiSession {
  if (session.kind === "user") {
    return {
      kind: "user",
      role: session.role,
      user: {
        id: session.userId,
        email: session.email,
        name: session.name,
        role: session.role,
        twoFactorEnabled: session.twoFactorEnabled,
      },
    };
  }

  if (session.kind === "guest") {
    return {
      kind: "guest",
      role: "guest",
      guestSessionId: session.guestSessionId,
    };
  }

  return { kind: "anonymous", role: "guest" };
}
