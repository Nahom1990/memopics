import { describe, expect, it, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";
import {
  orderPayments,
  orderSnapshots,
  orders,
  photos,
  projects,
  siteSettings,
  users,
} from "@photobook/db/schema";
import { projectPurgeAllowed, purgeProject } from "./queues";

const databases: TestDatabase[] = [];
afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

async function setup() {
  const database = await createTestDatabase();
  databases.push(database);
  const [user] = await database.db
    .insert(users)
    .values({ email: `ret-${crypto.randomUUID()}@luma.test` })
    .returning();
  await database.db.insert(siteSettings).values({
    key: "orders",
    value: { orderRetentionDays: 30 },
  });
  return { db: database.db, user: user! };
}

async function makeOrderedProject(
  db: TestDatabase["db"],
  userId: string,
  status:
    "awaiting_payment" | "payment_received" | "in_progress" | "ready" | "completed" | "cancelled",
  closedDaysAgo: number,
) {
  const [project] = await db
    .insert(projects)
    .values({ userId, title: `Ret-${status}`, productConfig: {} })
    .returning();
  await db.insert(photos).values({
    projectId: project!.id,
    originalBucket: "luma-originals",
    originalKey: `originals/${project!.id}/p.jpg`,
    originalFilename: "p.jpg",
    originalSizeBytes: 10,
    declaredMimeType: "image/jpeg",
    state: "ready",
  });
  const closed = new Date(Date.now() - closedDaysAgo * 24 * 60 * 60 * 1000);
  const [order] = await db
    .insert(orders)
    .values({
      code: `LUMA-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}0000-0`,
      projectId: project!.id,
      userId,
      status,
      currency: "ETB",
      priceListVersion: 1,
      selections: {},
      quote: { totalMinor: 10000 },
      subtotalMinor: 10000,
      totalMinor: 10000,
      depositMinor: 7500,
      balanceMinor: 2500,
      depositPercent: 75,
      balancePercent: 25,
      contactName: "Test",
      contactPhone: "+251911234567",
      deliveryPreference: "pickup",
      projectTitle: "Ret",
      documentRevision: 1,
      completedAt: status === "completed" ? closed : null,
      cancelledAt: status === "cancelled" ? closed : null,
      updatedAt: closed,
      createdAt: closed,
    })
    .returning();
  await db.insert(orderSnapshots).values({
    orderId: order!.id,
    document: {},
    productConfig: {},
  });
  await db.insert(orderPayments).values({
    orderId: order!.id,
    kind: "payment",
    amountMinor: 7500,
    receivedAt: closed,
  });
  return { project: project!, order: order! };
}

const ACTIVE = ["awaiting_payment", "payment_received", "in_progress", "ready"] as const;

describe("order photo retention", () => {
  it("never purges photos for active orders, and waits for closed order plus retention days", async () => {
    const { db, user } = await setup();
    const storageCalls: string[] = [];
    const storage = {
      deletePrefix: async (bucket: string, prefix: string) => {
        storageCalls.push(`${bucket}:${prefix}`);
        return 1;
      },
    };
    for (const status of ACTIVE) {
      const { project } = await makeOrderedProject(db, user.id, status, 365);
      expect(await projectPurgeAllowed(db, project.id)).toBe(false);
      expect(
        await purgeProject(project.id, {
          db,
          storage,
          derivativesBucketName: "luma-derivatives",
          originalsBucketName: "luma-originals",
        }),
      ).toBe(false);
      expect((await db.select().from(projects).where(eq(projects.id, project.id))).length).toBe(1);
    }
    const completedRecent = await makeOrderedProject(db, user.id, "completed", 10);
    expect(await projectPurgeAllowed(db, completedRecent.project.id)).toBe(false);
    const cancelledRecent = await makeOrderedProject(db, user.id, "cancelled", 29);
    expect(await projectPurgeAllowed(db, cancelledRecent.project.id)).toBe(false);
    expect(storageCalls).toEqual([]);

    const completedOld = await makeOrderedProject(db, user.id, "completed", 31);
    expect(await projectPurgeAllowed(db, completedOld.project.id)).toBe(true);
    expect(
      await purgeProject(completedOld.project.id, {
        db,
        storage,
        derivativesBucketName: "luma-derivatives",
        originalsBucketName: "luma-originals",
      }),
    ).toBe(true);
    expect(storageCalls).toEqual([
      `luma-derivatives:derivatives/${completedOld.project.id}/`,
      `luma-originals:originals/${completedOld.project.id}/`,
    ]);
    expect(
      (await db.select().from(projects).where(eq(projects.id, completedOld.project.id))).length,
    ).toBe(0);
    // Financial/order/snapshot data survive project purge.
    const retained = await db.select().from(orders).where(eq(orders.id, completedOld.order.id));
    expect(retained).toHaveLength(1);
    expect(retained[0]!.projectId).toBeNull();
    expect(retained[0]!.totalMinor).toBe(10000);
    expect(
      (await db.select().from(orderSnapshots).where(eq(orderSnapshots.orderId, retained[0]!.id)))
        .length,
    ).toBe(1);
    expect(
      (await db.select().from(orderPayments).where(eq(orderPayments.orderId, retained[0]!.id)))
        .length,
    ).toBe(1);

    const cancelledOld = await makeOrderedProject(db, user.id, "cancelled", 31);
    expect(
      await purgeProject(cancelledOld.project.id, {
        db,
        storage,
        derivativesBucketName: "luma-derivatives",
        originalsBucketName: "luma-originals",
      }),
    ).toBe(true);
    const cancelledOrder = await db
      .select()
      .from(orders)
      .where(eq(orders.id, cancelledOld.order.id));
    expect(cancelledOrder[0]!.status).toBe("cancelled");
  });
});
