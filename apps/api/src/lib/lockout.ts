import type { Database } from "@photobook/db";
import { authAttempts } from "@photobook/db/schema";
import { eq } from "drizzle-orm";

export interface LockoutState {
  locked: boolean;
  retryAfterSeconds: number;
  failureCount: number;
}

export async function readLockout(
  db: Database,
  identifier: string,
  now: Date = new Date(),
): Promise<LockoutState> {
  const [row] = await db
    .select()
    .from(authAttempts)
    .where(eq(authAttempts.identifier, identifier))
    .limit(1);

  if (!row?.lockedUntil || row.lockedUntil <= now) {
    return { locked: false, retryAfterSeconds: 0, failureCount: row?.failureCount ?? 0 };
  }

  return {
    locked: true,
    retryAfterSeconds: Math.max(1, Math.ceil((row.lockedUntil.getTime() - now.getTime()) / 1000)),
    failureCount: row.failureCount,
  };
}

export async function recordAuthFailure(
  db: Database,
  identifier: string,
  options: { threshold: number; baseSeconds: number; now?: Date },
): Promise<LockoutState> {
  const now = options.now ?? new Date();
  const threshold = Math.max(1, options.threshold);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(authAttempts)
      .where(eq(authAttempts.identifier, identifier))
      .limit(1)
      .for("update");

    const failureCount = (existing?.failureCount ?? 0) + 1;
    const exponent = Math.max(0, failureCount - threshold);
    const lockSeconds =
      failureCount >= threshold ? Math.min(3600, options.baseSeconds * 2 ** exponent) : 0;
    const lockedUntil = lockSeconds > 0 ? new Date(now.getTime() + lockSeconds * 1000) : null;

    if (existing) {
      await tx
        .update(authAttempts)
        .set({
          failureCount,
          lockedUntil,
          lastFailureAt: now,
          updatedAt: now,
        })
        .where(eq(authAttempts.identifier, identifier));
    } else {
      await tx.insert(authAttempts).values({
        identifier,
        failureCount,
        lockedUntil,
        lastFailureAt: now,
        updatedAt: now,
      });
    }

    return {
      locked: Boolean(lockedUntil),
      retryAfterSeconds: lockSeconds,
      failureCount,
    };
  });
}

export async function clearAuthFailures(db: Database, identifier: string): Promise<void> {
  await db.delete(authAttempts).where(eq(authAttempts.identifier, identifier));
}
