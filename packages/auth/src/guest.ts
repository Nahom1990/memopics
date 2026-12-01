import type { Database, GuestSession } from "@photobook/db";
import { guestSessions } from "@photobook/db/schema";
import { and, eq, gt, isNull } from "drizzle-orm";

import { generateOpaqueToken, hashOpaqueToken } from "./tokens";

export interface CreateGuestSessionOptions {
  ttlDays: number;
  metadata?: Record<string, unknown>;
  now?: Date;
}

export interface CreatedGuestSession {
  token: string;
  session: GuestSession;
}

export async function createGuestSession(
  db: Database,
  options: CreateGuestSessionOptions,
): Promise<CreatedGuestSession> {
  if (!Number.isFinite(options.ttlDays) || options.ttlDays <= 0) {
    throw new Error("Guest session TTL must be a positive number of days.");
  }

  const now = options.now ?? new Date();
  const token = generateOpaqueToken();
  const expiresAt = new Date(now.getTime() + options.ttlDays * 24 * 60 * 60 * 1000);

  const [session] = await db
    .insert(guestSessions)
    .values({
      tokenHash: hashOpaqueToken(token),
      expiresAt,
      metadata: options.metadata ?? {},
    })
    .returning();

  if (!session) {
    throw new Error("Failed to create guest session.");
  }

  return { token, session };
}

export async function resolveGuestSession(
  db: Database,
  token: string,
  now: Date = new Date(),
): Promise<GuestSession | undefined> {
  const [session] = await db
    .select()
    .from(guestSessions)
    .where(
      and(eq(guestSessions.tokenHash, hashOpaqueToken(token)), gt(guestSessions.expiresAt, now)),
    )
    .limit(1);

  return session;
}

/**
 * Attach a guest session to a newly signed-in user. Returns null if the token is
 * missing, expired or was already claimed. The raw token never enters the DB.
 */
export async function claimGuestSession(
  db: Database,
  token: string,
  userId: string,
  now: Date = new Date(),
): Promise<GuestSession | undefined> {
  const [claimed] = await db
    .update(guestSessions)
    .set({ userId, claimedAt: now, lastSeenAt: now })
    .where(
      and(
        eq(guestSessions.tokenHash, hashOpaqueToken(token)),
        gt(guestSessions.expiresAt, now),
        isNull(guestSessions.userId),
        isNull(guestSessions.claimedAt),
      ),
    )
    .returning();

  return claimed;
}

export async function touchGuestSession(
  db: Database,
  sessionId: string,
  now: Date = new Date(),
): Promise<void> {
  await db.update(guestSessions).set({ lastSeenAt: now }).where(eq(guestSessions.id, sessionId));
}
