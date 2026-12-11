import { seedDatabase } from "@photobook/db/seed";
import { sessions, users } from "@photobook/db/schema";
import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";
import type { FastifyInstance } from "fastify";

import { buildApp } from "./app";

export interface TestApp {
  app: FastifyInstance;
  database: TestDatabase;
  close: () => Promise<void>;
}

export async function createTestApp(options: { seed?: boolean } = {}): Promise<TestApp> {
  const database = await createTestDatabase();
  if (options.seed !== false) {
    await seedDatabase(database.db);
  }
  const app = await buildApp({ db: database.db, logger: false });

  return {
    app,
    database,
    close: async () => {
      await app.close();
      await database.close();
    },
  };
}

export async function signInUser(
  database: TestDatabase,
  options: {
    email?: string;
    role?: "customer" | "designer" | "admin";
    twoFactorEnabled?: boolean;
    twoFactorVerifiedAt?: Date | null;
    disabled?: boolean;
  } = {},
): Promise<{ userId: string; cookie: string }> {
  const email = options.email ?? `${options.role ?? "customer"}-${Date.now()}@luma.test`;
  const [user] = await database.db
    .insert(users)
    .values({
      email,
      role: options.role ?? "customer",
      twoFactorEnabled: options.twoFactorEnabled ?? false,
      disabledAt: options.disabled ? new Date() : null,
    })
    .returning();

  if (!user) {
    throw new Error("Failed to create test user.");
  }

  const token = `test-session-${user.id}`;
  await database.db.insert(sessions).values({
    sessionToken: token,
    userId: user.id,
    expires: new Date(Date.now() + 60 * 60 * 1000),
    lastSeenAt: new Date(),
    twoFactorVerifiedAt:
      options.twoFactorVerifiedAt ?? (options.twoFactorEnabled ? new Date() : null),
  });

  return { userId: user.id, cookie: `authjs.session-token=${token}` };
}
