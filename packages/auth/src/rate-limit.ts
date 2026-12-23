import type { Database } from "@photobook/db";
import { authAttempts } from "@photobook/db/schema";
import { eq } from "drizzle-orm";

export interface RateLimitOptions {
  max: number;
  windowSeconds: number;
  lockSeconds: number;
  now?: Date;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  count: number;
}

/**
 * Durable fixed-window rate limit backed by `auth_attempts`. Used where a
 * route cannot use the Fastify limiter (for example the Next.js magic-link
 * endpoint). The identifier must already be pseudonymous; callers should hash
 * emails rather than storing them here.
 */
export async function consumeRateLimit(
  db: Database,
  identifier: string,
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  const now = options.now ?? new Date();
  const windowMs = Math.max(1, options.windowSeconds) * 1000;
  const max = Math.max(1, options.max);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(authAttempts)
      .where(eq(authAttempts.identifier, identifier))
      .limit(1)
      .for("update");

    if (existing?.lockedUntil && existing.lockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((existing.lockedUntil.getTime() - now.getTime()) / 1000),
        ),
        count: existing.failureCount,
      };
    }

    const withinWindow =
      existing?.lastFailureAt !== null &&
      existing?.lastFailureAt !== undefined &&
      now.getTime() - existing.lastFailureAt.getTime() < windowMs;
    const count = withinWindow ? existing.failureCount + 1 : 1;
    const allowed = count <= max;
    const lockedUntil = allowed
      ? null
      : new Date(now.getTime() + Math.max(1, options.lockSeconds) * 1000);

    if (existing) {
      await tx
        .update(authAttempts)
        .set({
          failureCount: count,
          lockedUntil,
          lastFailureAt: now,
          updatedAt: now,
        })
        .where(eq(authAttempts.identifier, identifier));
    } else {
      await tx.insert(authAttempts).values({
        identifier,
        failureCount: count,
        lockedUntil,
        lastFailureAt: now,
        updatedAt: now,
      });
    }

    return {
      allowed,
      retryAfterSeconds: allowed
        ? 0
        : Math.max(1, Math.ceil((lockedUntil!.getTime() - now.getTime()) / 1000)),
      count,
    };
  });
}
