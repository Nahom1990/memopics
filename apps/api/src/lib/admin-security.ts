import {
  assertRecentStepUp,
  requireApiRole,
  resolveApiSession,
  type SessionPolicyOptions,
  type UserSession,
} from "@photobook/auth";
import type { Database } from "@photobook/db";
import { auditLog } from "@photobook/db/schema";
import type { FastifyRequest } from "fastify";

import { env } from "../env";
import { HttpError } from "./http";

export function sessionPolicy(): SessionPolicyOptions {
  return {
    admin: {
      idleMinutes: env.ADMIN_SESSION_IDLE_MINUTES,
      maxHours: env.ADMIN_SESSION_MAX_HOURS,
    },
    designer: {
      idleMinutes: env.DESIGNER_SESSION_IDLE_MINUTES,
      maxHours: env.DESIGNER_SESSION_MAX_HOURS,
    },
  };
}

export async function resolveAdminSession(
  request: FastifyRequest,
  database: Database,
): Promise<UserSession> {
  const session = await resolveApiSession(
    database,
    request.headers.cookie,
    new Date(),
    sessionPolicy(),
  );
  return requireApiRole(session, "admin") as UserSession;
}

export async function resolvePrivilegedSession(
  request: FastifyRequest,
  database: Database,
): Promise<UserSession> {
  const session = await resolveApiSession(
    database,
    request.headers.cookie,
    new Date(),
    sessionPolicy(),
  );
  return requireApiRole(session, "designer") as UserSession;
}

/**
 * Cookies are SameSite=Lax and CORS is allowlisted. Browsers attach Origin to
 * state-changing requests, so reject any other site. Non-browser callers
 * (health jobs, tests) have no Origin and are still subject to session + CSRF
 * header checks on the routes that need them.
 */
export function assertSameOrigin(request: FastifyRequest): void {
  const origin = request.headers.origin;
  if (typeof origin === "string" && origin.length > 0) {
    if (!env.CORS_ORIGINS.includes(origin)) {
      throw new HttpError(403, "Cross-site admin request rejected.");
    }
  }

  const fetchSite = request.headers["sec-fetch-site"];
  if (fetchSite === "cross-site") {
    throw new HttpError(403, "Cross-site admin request rejected.");
  }
}

/** Admin mutation guard: role + verified 2FA + fresh step-up + same origin. */
export async function requireAdminMutation(
  request: FastifyRequest,
  database: Database,
): Promise<UserSession> {
  assertSameOrigin(request);
  const admin = await resolveAdminSession(request, database);
  assertRecentStepUp(admin, env.ADMIN_2FA_STEP_UP_MINUTES);
  return admin;
}

export async function writeAudit(
  database: Database,
  input: {
    actorUserId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    requestId?: string | null;
    before?: unknown;
    after?: unknown;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await database.insert(auditLog).values({
    actorUserId: input.actorUserId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    metadata: {
      ...input.metadata,
      ...(input.requestId ? { requestId: input.requestId } : {}),
      ...(input.before !== undefined ? { before: input.before } : {}),
      ...(input.after !== undefined ? { after: input.after } : {}),
    },
  });
}

export function publicWebUrl(): string {
  return (env.PUBLIC_WEB_URL ?? env.AUTH_URL).replace(/\/$/, "");
}
