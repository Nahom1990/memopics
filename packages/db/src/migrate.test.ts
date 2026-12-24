import { afterEach, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "./test-utils";

const databases: TestDatabase[] = [];

async function database() {
  const db = await createTestDatabase();
  databases.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

describe("migrations", () => {
  it("applies the initial schema and creates UUIDv7 ids", async () => {
    const { client } = await database();
    const result = await client.query<{ id: string }>("SELECT luma_uuidv7() AS id");
    const id = result.rows[0]?.id;

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("rolls back cleanly and can apply again", async () => {
    const { client } = await database();
    const { migrateDown, migrateUp } = await import("./migrate");

    await migrateDown(client, 13);
    const afterDown = await client.query<{ users: string | null }>(
      "SELECT to_regclass('public.users')::text AS users",
    );
    expect(afterDown.rows[0]?.users).toBeNull();

    const applied = await migrateUp(client);
    expect(applied).toHaveLength(13);
    const afterUp = await client.query<{ users: string | null }>(
      "SELECT to_regclass('public.users')::text AS users",
    );
    expect(afterUp.rows[0]?.users).toBe("users");
  });

  it("enforces user email uniqueness and project ownership", async () => {
    const { db } = await database();
    const { users, projects } = await import("./schema");
    const { eq } = await import("drizzle-orm");

    await db.insert(users).values({ email: "one@luma.test" });
    const [inserted] = await db
      .select()
      .from(users)
      .where(eq(users.email, "one@luma.test"))
      .limit(1);
    expect(inserted?.id).toMatch(/^[0-9a-f-]{36}$/);

    await expect(db.insert(users).values({ email: "one@luma.test" })).rejects.toThrow();
    await expect(db.insert(projects).values({ title: "No owner" })).rejects.toThrow();
  });

  it("stores one draft per price list and keeps published versions immutable", async () => {
    const { db } = await database();
    const { priceListVersions, priceLists } = await import("./schema");
    const { placeholderPriceList } = await import("@photobook/pricing");
    const { eq } = await import("drizzle-orm");

    const [list] = await db
      .insert(priceLists)
      .values({ key: "test", name: "Test price list" })
      .returning();
    if (!list) throw new Error("missing list");
    const [draft] = await db
      .insert(priceListVersions)
      .values({
        priceListId: list.id,
        version: 1,
        status: "draft",
        document: placeholderPriceList(["a4"]),
      })
      .returning();
    expect(draft?.status).toBe("draft");

    await expect(
      db.insert(priceListVersions).values({
        priceListId: list.id,
        version: 2,
        status: "draft",
        document: placeholderPriceList(["a4"]),
      }),
    ).rejects.toThrow();

    await db
      .update(priceListVersions)
      .set({
        status: "published",
        publishedAt: new Date(),
      })
      .where(eq(priceListVersions.id, draft!.id));

    await expect(
      db
        .update(priceListVersions)
        .set({ changeSummary: "Should not change" })
        .where(eq(priceListVersions.id, draft!.id)),
    ).rejects.toThrow();
    await expect(
      db.delete(priceListVersions).where(eq(priceListVersions.id, draft!.id)),
    ).rejects.toThrow();
    const [stillPublished] = await db
      .select()
      .from(priceListVersions)
      .where(eq(priceListVersions.id, draft!.id));
    expect(stillPublished?.changeSummary).toBeNull();
  });
});
