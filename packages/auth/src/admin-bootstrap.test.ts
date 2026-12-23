import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";
import { users } from "@photobook/db/schema";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import {
  AdminBootstrapError,
  bootstrapFirstAdmin,
  consumeAdminSetupToken,
} from "./admin-bootstrap";

const databases: TestDatabase[] = [];

afterEach(async () => {
  await Promise.all(databases.splice(0).map((database) => database.close()));
});

async function database(): Promise<TestDatabase> {
  const db = await createTestDatabase();
  databases.push(db);
  return db;
}

describe("first admin bootstrap", () => {
  it("creates one admin, refuses a second, and consumes the setup link once", async () => {
    const db = await database();
    const now = new Date("2026-12-11T10:00:00Z");

    const result = await bootstrapFirstAdmin(db.db, {
      email: "Owner@Luma.test",
      webUrl: "http://localhost:3000/",
      now,
      ttlMinutes: 30,
    });

    expect(result.email).toBe("owner@luma.test");
    expect(result.setupUrl).toContain("/api/admin/bootstrap?token=");
    expect(result.expiresAt).toEqual(new Date("2026-12-11T10:30:00Z"));

    const [admin] = await db.db.select().from(users).where(eq(users.id, result.userId));
    expect(admin).toMatchObject({ role: "admin", email: "owner@luma.test" });

    await expect(
      bootstrapFirstAdmin(db.db, { email: "second@luma.test", webUrl: "http://localhost:3000" }),
    ).rejects.toBeInstanceOf(AdminBootstrapError);

    const consumed = await consumeAdminSetupToken(db.db, result.setupToken, now);
    expect(consumed).toEqual({
      userId: result.userId,
      email: "owner@luma.test",
      name: null,
    });
    await expect(consumeAdminSetupToken(db.db, result.setupToken, now)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("promotes an existing customer instead of creating a duplicate account", async () => {
    const db = await database();
    const [customer] = await db.db
      .insert(users)
      .values({ email: "person@luma.test", role: "customer" })
      .returning();

    const result = await bootstrapFirstAdmin(db.db, {
      email: "person@luma.test",
      webUrl: "http://localhost:3000",
    });
    expect(result.userId).toBe(customer?.id);
    const [promoted] = await db.db.select().from(users).where(eq(users.id, result.userId));
    expect(promoted?.role).toBe("admin");
  });

  it("rejects expired setup links", async () => {
    const db = await database();
    const result = await bootstrapFirstAdmin(db.db, {
      email: "owner@luma.test",
      webUrl: "http://localhost:3000",
      ttlMinutes: 5,
      now: new Date("2026-12-11T10:00:00Z"),
    });

    await expect(
      consumeAdminSetupToken(db.db, result.setupToken, new Date("2026-12-11T10:06:00Z")),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
