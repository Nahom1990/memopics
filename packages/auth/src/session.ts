import type { Database } from "@photobook/db";
import { sessions, users } from "@photobook/db/schema";
import { eq } from "drizzle-orm";

import { resolveGuestSession } from "./guest";
import {
  assertRecentStepUp,
  assertTwoFactorVerified,
  AuthorizationError,
  isPrivilegedRole,
  requireRole,
  type AuthRole,
} from "./roles";
import { AUTH_SESSION_COOKIE_NAMES, GUEST_COOKIE_NAME, parseCookieHeader } from "./tokens";

export interface UserSession {
  kind: "user";
  userId: string;
  email: string;
  name: string | null;
  role: Extract<AuthRole, "customer" | "designer" | "admin">;
  twoFactorEnabled: boolean;
  twoFactorVerifiedAt: Date | null;
  disabledAt: Date | null;
  sessionToken: string;
  sessionCreatedAt: Date;
  lastSeenAt: Date;
  /** Database expiry for Auth.js compatibility. Admin policy is stricter. */
  expiresAt: Date;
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

export interface SessionLifetime {
  idleMinutes: number;
  maxHours: number;
}

export interface SessionPolicyOptions {
  admin?: SessionLifetime;
  designer?: SessionLifetime;
}

function lifetimeFor(
  role: UserSession["role"],
  options: SessionPolicyOptions | undefined,
): SessionLifetime | undefined {
  if (role === "admin") return options?.admin;
  if (role === "designer") return options?.designer;
  return undefined;
}

/**
 * Resolve a database session and apply the privileged-role idle/absolute
 * policy. Customer sessions keep the Auth.js lifetime. Expired privileged
 * sessions are deleted rather than merely ignored, so a stolen cookie cannot be
 * revived by a later request.
 */
export async function resolveApiSession(
  db: Database,
  cookieHeader: string | undefined,
  now: Date = new Date(),
  options?: SessionPolicyOptions,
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
        disabledAt: users.disabledAt,
        expires: sessions.expires,
        lastSeenAt: sessions.lastSeenAt,
        twoFactorVerifiedAt: sessions.twoFactorVerifiedAt,
        sessionCreatedAt: sessions.createdAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.sessionToken, sessionToken))
      .limit(1);

    if (row && row.expires > now && !row.disabledAt) {
      const lifetime = lifetimeFor(row.role, options);
      const idleExpired =
        lifetime !== undefined &&
        now.getTime() - row.lastSeenAt.getTime() > lifetime.idleMinutes * 60_000;
      const absoluteExpired =
        lifetime !== undefined &&
        now.getTime() - row.sessionCreatedAt.getTime() > lifetime.maxHours * 3_600_000;

      if (!idleExpired && !absoluteExpired) {
        if (now.getTime() - row.lastSeenAt.getTime() > 60_000) {
          await db
            .update(sessions)
            .set({ lastSeenAt: now })
            .where(eq(sessions.sessionToken, sessionToken));
        }

        return {
          kind: "user",
          userId: row.userId,
          email: row.email,
          name: row.name,
          role: row.role,
          twoFactorEnabled: row.twoFactorEnabled,
          twoFactorVerifiedAt: row.twoFactorVerifiedAt,
          disabledAt: row.disabledAt,
          sessionToken,
          sessionCreatedAt: row.sessionCreatedAt,
          lastSeenAt: row.lastSeenAt,
          expiresAt: row.expires,
        };
      }

      await db.delete(sessions).where(eq(sessions.sessionToken, sessionToken));
    } else if (row && row.disabledAt) {
      // Disabling an account must immediately invalidate its sessions.
      await db.delete(sessions).where(eq(sessions.sessionToken, sessionToken));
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

  // Designer and admin areas are gated on a verified 2FA session, not just the
  // presence of a boolean on the user record.
  if (isPrivilegedRole(session.role)) {
    assertTwoFactorVerified(session);
  }

  return session;
}

export function requireRecentStepUp(session: ApiSession, minutes: number): UserSession {
  const user = requireUser(session);
  assertRecentStepUp(user, minutes);
  return user;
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
        twoFactorVerified: boolean;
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
        twoFactorVerified: Boolean(session.twoFactorVerifiedAt),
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
