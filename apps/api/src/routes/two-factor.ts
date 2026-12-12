import {
  AuthorizationError,
  buildTotpUri,
  decryptTwoFactorSecret,
  encryptTwoFactorSecret,
  generateRecoveryCodes,
  generateTwoFactorSecret,
  hashRecoveryCode,
  isPrivilegedRole,
  normaliseRecoveryCode,
  requireUser,
  resolveApiSession,
  verifyTotpCode,
} from "@photobook/auth";
import { twoFactorRecoveryCodes, sessions, users } from "@photobook/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { authSecret, env } from "../env";
import { assertSameOrigin, sessionPolicy, writeAudit } from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import { clearAuthFailures, readLockout, recordAuthFailure } from "../lib/lockout";
import { problemResponses } from "../schemas";

const codeBodySchema = z.object({
  code: z.string().min(4).max(64),
  method: z.enum(["totp", "recovery"]).optional(),
});

function requirePrivilegedUser(session: Awaited<ReturnType<typeof resolveApiSession>>) {
  const user = requireUser(session);
  if (!isPrivilegedRole(user.role)) {
    throw new AuthorizationError(403, "forbidden", "Two-factor settings are for staff accounts.");
  }
  return user;
}

async function remainingRecoveryCodes(
  db: ReturnType<typeof requireDatabase>,
  userId: string,
): Promise<number> {
  const rows = await db
    .select({ id: twoFactorRecoveryCodes.id })
    .from(twoFactorRecoveryCodes)
    .where(and(eq(twoFactorRecoveryCodes.userId, userId), isNull(twoFactorRecoveryCodes.usedAt)));
  return rows.length;
}

export const twoFactorRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/2fa/status",
    {
      schema: {
        tags: ["auth"],
        summary: "Current 2FA enrolment and step-up state",
        response: {
          200: z.object({
            enabled: z.boolean(),
            verified: z.boolean(),
            verifiedAt: z.string().nullable(),
            recoveryCodesRemaining: z.number().int(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(
        db,
        request.headers.cookie,
        new Date(),
        sessionPolicy(),
      );
      const user = requirePrivilegedUser(session);
      reply.header("cache-control", "no-store");
      return {
        enabled: user.twoFactorEnabled,
        verified: Boolean(user.twoFactorVerifiedAt),
        verifiedAt: user.twoFactorVerifiedAt?.toISOString() ?? null,
        recoveryCodesRemaining: await remainingRecoveryCodes(db, user.userId),
      };
    },
  );

  app.post(
    "/2fa/enrol",
    {
      config: { rateLimit: { max: env.RATE_LIMIT_MAX, timeWindow: "1 minute" } },
      schema: {
        tags: ["auth"],
        summary: "Start TOTP enrolment (idempotent until verified)",
        response: {
          200: z.object({
            secret: z.string(),
            otpauthUrl: z.string(),
            issuer: z.string(),
            account: z.string(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      assertSameOrigin(request);
      const db = requireDatabase(app);
      const session = await resolveApiSession(
        db,
        request.headers.cookie,
        new Date(),
        sessionPolicy(),
      );
      const user = requirePrivilegedUser(session);
      if (user.twoFactorEnabled) {
        throw new HttpError(409, "Two-factor authentication is already enabled.");
      }

      // The setup screen can render twice in development (React Strict Mode).
      // Reuse an unverified secret so both responses agree with what the
      // verification endpoint will read back.
      const secret = await db.transaction(async (tx) => {
        const [pending] = await tx
          .select({ twoFactorSecret: users.twoFactorSecret })
          .from(users)
          .where(eq(users.id, user.userId))
          .limit(1)
          .for("update");
        if (pending?.twoFactorSecret) {
          try {
            return decryptTwoFactorSecret(pending.twoFactorSecret, authSecret());
          } catch {
            // Fall through and replace an unreadable pending secret.
          }
        }
        const generated = generateTwoFactorSecret();
        await tx
          .update(users)
          .set({
            twoFactorSecret: encryptTwoFactorSecret(generated, authSecret()),
            twoFactorEnabled: false,
            updatedAt: new Date(),
          })
          .where(eq(users.id, user.userId));
        return generated;
      });

      const otpauthUrl = buildTotpUri({
        secret,
        email: user.email,
        issuer: env.TWO_FACTOR_ISSUER,
      });
      reply.header("cache-control", "no-store");
      return {
        secret,
        otpauthUrl,
        issuer: env.TWO_FACTOR_ISSUER,
        account: user.email,
      };
    },
  );

  app.post(
    "/2fa/enrol/verify",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
      schema: {
        tags: ["auth"],
        summary: "Verify the first authenticator code and issue recovery codes",
        body: codeBodySchema,
        response: {
          200: z.object({
            enabled: z.literal(true),
            recoveryCodes: z.array(z.string()),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      assertSameOrigin(request);
      const db = requireDatabase(app);
      const now = new Date();
      const session = await resolveApiSession(db, request.headers.cookie, now, sessionPolicy());
      const user = requirePrivilegedUser(session);
      if (user.twoFactorEnabled) {
        throw new HttpError(409, "Two-factor authentication is already enabled.");
      }

      const lockout = await readLockout(db, `2fa-enrol:${user.userId}`, now);
      if (lockout.locked) {
        reply.header("retry-after", String(lockout.retryAfterSeconds));
        throw new HttpError(429, "Too many verification attempts. Try again later.");
      }

      const [row] = await db
        .select({ twoFactorSecret: users.twoFactorSecret })
        .from(users)
        .where(eq(users.id, user.userId))
        .limit(1);
      if (!row?.twoFactorSecret) {
        throw new HttpError(409, "Start enrolment before verifying a code.");
      }

      let valid = false;
      try {
        valid = verifyTotpCode(
          decryptTwoFactorSecret(row.twoFactorSecret, authSecret()),
          request.body.code,
          { timestampMs: now.getTime() },
        );
      } catch {
        valid = false;
      }

      if (!valid) {
        await recordAuthFailure(db, `2fa-enrol:${user.userId}`, {
          threshold: env.AUTH_LOCKOUT_THRESHOLD,
          baseSeconds: env.AUTH_LOCKOUT_BASE_SECONDS,
          now,
        });
        throw new HttpError(401, "That code is not valid.");
      }

      const { codes, hashes } = generateRecoveryCodes(10, authSecret());
      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ twoFactorEnabled: true, updatedAt: now })
          .where(eq(users.id, user.userId));
        await tx
          .delete(twoFactorRecoveryCodes)
          .where(eq(twoFactorRecoveryCodes.userId, user.userId));
        await tx.insert(twoFactorRecoveryCodes).values(
          hashes.map((codeHash) => ({
            userId: user.userId,
            codeHash,
          })),
        );
        await tx
          .update(sessions)
          .set({ twoFactorVerifiedAt: now, lastSeenAt: now })
          .where(eq(sessions.sessionToken, user.sessionToken));
        await writeAudit(tx as unknown as Parameters<typeof writeAudit>[0], {
          actorUserId: user.userId,
          action: "auth.2fa.enabled",
          entityType: "user",
          entityId: user.userId,
          requestId: request.id,
        });
      });
      await clearAuthFailures(db, `2fa-enrol:${user.userId}`);

      reply.header("cache-control", "no-store");
      return { enabled: true as const, recoveryCodes: codes };
    },
  );

  app.post(
    "/2fa/verify",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
      schema: {
        tags: ["auth"],
        summary: "Verify a TOTP or single-use recovery code for this session",
        body: codeBodySchema,
        response: {
          200: z.object({
            ok: z.literal(true),
            method: z.enum(["totp", "recovery"]),
            remainingRecoveryCodes: z.number().int(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      assertSameOrigin(request);
      const db = requireDatabase(app);
      const now = new Date();
      const session = await resolveApiSession(db, request.headers.cookie, now, sessionPolicy());
      const user = requirePrivilegedUser(session);
      if (!user.twoFactorEnabled) {
        throw new HttpError(409, "Enable two-factor authentication first.");
      }

      const identifier = `2fa:${user.userId}`;
      const lockout = await readLockout(db, identifier, now);
      if (lockout.locked) {
        reply.header("retry-after", String(lockout.retryAfterSeconds));
        throw new HttpError(429, "Too many verification attempts. Try again later.");
      }

      const [row] = await db
        .select({ twoFactorSecret: users.twoFactorSecret })
        .from(users)
        .where(eq(users.id, user.userId))
        .limit(1);

      const normalised = normaliseRecoveryCode(request.body.code);
      const wantsRecovery = request.body.method === "recovery" || normalised.length === 10;
      let method: "totp" | "recovery" | null = null;

      if (!wantsRecovery && row?.twoFactorSecret) {
        try {
          if (
            verifyTotpCode(
              decryptTwoFactorSecret(row.twoFactorSecret, authSecret()),
              request.body.code,
              { timestampMs: now.getTime() },
            )
          ) {
            method = "totp";
          }
        } catch {
          method = null;
        }
      }

      if (!method && wantsRecovery) {
        const codeHash = hashRecoveryCode(request.body.code, authSecret());
        const consumed = await db.transaction(async (tx) => {
          const [found] = await tx
            .select({ id: twoFactorRecoveryCodes.id })
            .from(twoFactorRecoveryCodes)
            .where(
              and(
                eq(twoFactorRecoveryCodes.userId, user.userId),
                eq(twoFactorRecoveryCodes.codeHash, codeHash),
                isNull(twoFactorRecoveryCodes.usedAt),
              ),
            )
            .limit(1)
            .for("update");
          if (!found) return false;
          await tx
            .update(twoFactorRecoveryCodes)
            .set({ usedAt: now })
            .where(eq(twoFactorRecoveryCodes.id, found.id));
          return true;
        });
        if (consumed) method = "recovery";
      }

      if (!method) {
        await recordAuthFailure(db, identifier, {
          threshold: env.AUTH_LOCKOUT_THRESHOLD,
          baseSeconds: env.AUTH_LOCKOUT_BASE_SECONDS,
          now,
        });
        throw new HttpError(401, "That code is not valid.");
      }

      await db.transaction(async (tx) => {
        await tx
          .update(sessions)
          .set({ twoFactorVerifiedAt: now, lastSeenAt: now })
          .where(eq(sessions.sessionToken, user.sessionToken));
        await writeAudit(tx as unknown as Parameters<typeof writeAudit>[0], {
          actorUserId: user.userId,
          action: method === "recovery" ? "auth.2fa.recovery_used" : "auth.2fa.verified",
          entityType: "user",
          entityId: user.userId,
          requestId: request.id,
          metadata: { method },
        });
      });
      await clearAuthFailures(db, identifier);

      reply.header("cache-control", "no-store");
      return {
        ok: true as const,
        method,
        remainingRecoveryCodes: await remainingRecoveryCodes(db, user.userId),
      };
    },
  );
};
