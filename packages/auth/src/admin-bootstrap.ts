import type { Database } from "@photobook/db";
import { adminSetupTokens, users } from "@photobook/db/schema";
import { and, count, eq, isNull } from "drizzle-orm";

import { generateOpaqueToken, hashOpaqueToken } from "./tokens";

export class AdminBootstrapError extends Error {
  readonly statusCode: 400 | 409 | 500;

  constructor(statusCode: 400 | 409 | 500, message: string) {
    super(message);
    this.name = "AdminBootstrapError";
    this.statusCode = statusCode;
  }
}

export interface BootstrapAdminInput {
  email: string;
  webUrl: string;
  ttlMinutes?: number;
  now?: Date;
}

export interface BootstrapAdminResult {
  userId: string;
  email: string;
  setupToken: string;
  setupUrl: string;
  expiresAt: Date;
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Create the first admin and a single-use setup token. Refuses once any admin
 * exists so the command cannot silently add an extra privileged account.
 */
export async function bootstrapFirstAdmin(
  db: Database,
  input: BootstrapAdminInput,
): Promise<BootstrapAdminResult> {
  const email = normaliseEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AdminBootstrapError(400, "A valid email address is required.");
  }

  const now = input.now ?? new Date();
  const ttlMinutes = input.ttlMinutes ?? 30;
  const webUrl = input.webUrl.replace(/\/$/, "");

  return db.transaction(async (tx) => {
    const [{ total = 0 } = { total: 0 }] = await tx
      .select({ total: count() })
      .from(users)
      .where(eq(users.role, "admin"));

    if (Number(total) > 0) {
      throw new AdminBootstrapError(
        409,
        "An admin already exists. Use the admin user screen to invite another admin.",
      );
    }

    const [existing] = await tx.select().from(users).where(eq(users.email, email)).limit(1);
    let userId: string;

    if (existing) {
      if (existing.role !== "admin" || existing.disabledAt) {
        await tx
          .update(users)
          .set({
            role: "admin",
            disabledAt: null,
            emailVerified: existing.emailVerified ?? now,
            updatedAt: now,
          })
          .where(eq(users.id, existing.id));
      }
      userId = existing.id;
    } else {
      const [created] = await tx
        .insert(users)
        .values({
          email,
          role: "admin",
          emailVerified: now,
          updatedAt: now,
        })
        .returning({ id: users.id });
      if (!created) throw new AdminBootstrapError(500, "Could not create the first admin.");
      userId = created.id;
    }

    await tx
      .delete(adminSetupTokens)
      .where(and(eq(adminSetupTokens.userId, userId), isNull(adminSetupTokens.usedAt)));

    const setupToken = generateOpaqueToken(32);
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
    await tx.insert(adminSetupTokens).values({
      userId,
      tokenHash: hashOpaqueToken(setupToken),
      expiresAt,
    });

    return {
      userId,
      email,
      setupToken,
      setupUrl: `${webUrl}/api/admin/bootstrap?token=${encodeURIComponent(setupToken)}`,
      expiresAt,
    };
  });
}

export interface ConsumedSetupToken {
  userId: string;
  email: string;
  name: string | null;
}

/** Consume a setup token exactly once and return the administrator. */
export async function consumeAdminSetupToken(
  db: Database,
  token: string,
  now: Date = new Date(),
): Promise<ConsumedSetupToken> {
  if (!token || token.length < 32) {
    throw new AdminBootstrapError(400, "This setup link is invalid.");
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        tokenId: adminSetupTokens.id,
        userId: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        expiresAt: adminSetupTokens.expiresAt,
        usedAt: adminSetupTokens.usedAt,
      })
      .from(adminSetupTokens)
      .innerJoin(users, eq(adminSetupTokens.userId, users.id))
      .where(eq(adminSetupTokens.tokenHash, hashOpaqueToken(token)))
      .limit(1)
      .for("update");

    if (!row || row.usedAt || row.expiresAt <= now || row.role !== "admin") {
      throw new AdminBootstrapError(400, "This setup link is invalid or has expired.");
    }

    await tx
      .update(adminSetupTokens)
      .set({ usedAt: now })
      .where(eq(adminSetupTokens.id, row.tokenId));

    return { userId: row.userId, email: row.email, name: row.name };
  });
}
