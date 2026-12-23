import { afterEach, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";

import { consumeRateLimit } from "./rate-limit";

const databases: TestDatabase[] = [];

async function database() {
  const db = await createTestDatabase();
  databases.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

describe("consumeRateLimit", () => {
  it("allows a fixed window, then locks until the lock expires", async () => {
    const { db } = await database();
    const now = new Date("2026-12-11T10:00:00.000Z");
    const options = { max: 5, windowSeconds: 900, lockSeconds: 900, now };

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(consumeRateLimit(db, "magic-link:test", options)).resolves.toMatchObject({
        allowed: true,
        count: attempt,
      });
    }

    await expect(consumeRateLimit(db, "magic-link:test", options)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 900,
      count: 6,
    });

    await expect(
      consumeRateLimit(db, "magic-link:test", {
        ...options,
        now: new Date(now.getTime() + 899_000),
      }),
    ).resolves.toMatchObject({ allowed: false });

    await expect(
      consumeRateLimit(db, "magic-link:test", {
        ...options,
        now: new Date(now.getTime() + 900_000),
      }),
    ).resolves.toMatchObject({ allowed: true, count: 1 });
  });

  it("starts a new window after the window passes", async () => {
    const { db } = await database();
    const now = new Date("2026-12-11T10:00:00.000Z");
    const options = { max: 2, windowSeconds: 60, lockSeconds: 60, now };

    await consumeRateLimit(db, "other:test", options);
    await consumeRateLimit(db, "other:test", options);

    await expect(
      consumeRateLimit(db, "other:test", {
        ...options,
        now: new Date(now.getTime() + 61_000),
      }),
    ).resolves.toMatchObject({ allowed: true, count: 1 });
  });
});
