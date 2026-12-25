import { randomUUID } from "node:crypto";

import { createStarterDocument } from "@photobook/document";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "./app";
import {
  orderConsents,
  orderPayments,
  orderProductionCopies,
  orders,
  siteSettings,
} from "@photobook/db/schema";
import { createTestDatabase } from "@photobook/db/test-utils";
import { seedDatabase } from "@photobook/db/seed";
import { generateOrderCode } from "@photobook/orders";

import { signInUser } from "./test-helpers";

const origin = "http://localhost:3000";

async function setup() {
  const database = await createTestDatabase();
  await seedDatabase(database.db);
  const app = await buildApp({ db: database.db, logger: false });
  const admin = await signInUser(database, { role: "admin", twoFactorEnabled: true });
  const designer = await signInUser(database, { role: "designer", twoFactorEnabled: true });
  const [order] = await database.db
    .insert(orders)
    .values({
      code: generateOrderCode({ prefix: "LUMA" }),
      userId: admin.userId,
      status: "payment_received",
      productionStage: null,
      currency: "ETB",
      priceListVersion: 1,
      selections: {
        paperKey: "matte",
        bindingVariantKey: "layflat",
        coverVariantKey: "linen",
        premiumBoard: false,
        extras: [],
        copies: 1,
      },
      quote: {
        lines: [
          {
            code: "paper",
            key: "matte",
            label: "Matte paper",
            quantity: 1,
            unitMinor: 10000,
            amountMinor: 10000,
            basis: "base",
          },
        ],
      },
      subtotalMinor: 10000,
      totalMinor: 10000,
      depositMinor: 7500,
      balanceMinor: 2500,
      depositPercent: 75,
      balancePercent: 25,
      acknowledgedWarnings: [{ id: "w1", code: "low_res", message: "One photo is soft" }],
      contactName: "Secret Customer",
      contactPhone: "+251911777888",
      contactEmail: "secret@example.test",
      contactNote: "Private note",
      deliveryPreference: "pickup",
      projectTitle: "Secret Book",
      documentRevision: 1,
    })
    .returning();
  await database.db.insert(orderPayments).values({
    orderId: order!.id,
    kind: "payment",
    amountMinor: 7500,
    bankName: "CBE",
    reference: "REF-1",
    receivedAt: new Date(),
  });
  await database.db.insert(orderConsents).values({
    orderId: order!.id,
    textVersion: "order-consent-v1",
    privacyPageVersion: "privacy-2026-11-30",
    consentText: "I agree",
    shownAt: new Date(),
  });
  await database.db
    .insert(siteSettings)
    .values({ key: "orderSnapshotsTest", value: {} })
    .onConflictDoNothing();
  // Snapshot with a valid immutable starter document via direct SQL table import lazily
  const { orderSnapshots } = await import("@photobook/db/schema");
  const snapshotConfig = {
    size: "20x20" as const,
    binding: "hardcover" as const,
    cover: "linen" as const,
    pageCount: 24,
  };
  const snapshotDocument = createStarterDocument({
    projectId: randomUUID(),
    title: "Secret Book",
    config: snapshotConfig,
    photos: [],
    now: "2026-12-04T00:00:00.000Z",
  });
  await database.db.insert(orderSnapshots).values({
    orderId: order!.id,
    document: snapshotDocument as unknown as Record<string, unknown>,
    productConfig: snapshotConfig as unknown as Record<string, unknown>,
  });
  return {
    database,
    app,
    admin,
    designer,
    order: order!,
    snapshotDocument,
    close: async () => {
      await app.close();
      await database.close();
    },
  };
}

describe("Stage C admin order operations", () => {
  it("enforces roles, redacts designer payloads, and protects production copy and erasure", async () => {
    const t = await setup();
    try {
      const adminHeaders = { cookie: t.admin.cookie, origin, "content-type": "application/json" };
      const designerHeaders = {
        cookie: t.designer.cookie,
        origin,
        "content-type": "application/json",
      };

      const listDesigner = await t.app.inject({
        url: "/v1/admin/orders",
        headers: designerHeaders,
      });
      expect(listDesigner.statusCode).toBe(200);
      expect(listDesigner.body).not.toContain("+251911777888");
      expect(listDesigner.body).not.toContain("Secret Customer");
      expect(listDesigner.body).not.toContain("totalMinor");
      expect(listDesigner.body).not.toContain("10000");
      expect(listDesigner.body).toContain("Secret Book");

      const detailDesigner = await t.app.inject({
        url: `/v1/admin/orders/${t.order.id}`,
        headers: designerHeaders,
      });
      expect(detailDesigner.statusCode).toBe(200);
      expect(detailDesigner.body).not.toContain("Secret Customer");
      expect(detailDesigner.body).not.toContain("secret@example.test");
      expect(detailDesigner.body).not.toContain("bankName");
      expect(detailDesigner.body).toContain("payment_received");

      // Designer cannot erase, add notes, record payments, export CSV or read dashboard.
      for (const req of [
        {
          method: "POST" as const,
          url: `/v1/admin/orders/${t.order.id}/erasure`,
          payload: { confirm: true },
        },
        {
          method: "POST" as const,
          url: `/v1/admin/orders/${t.order.id}/notes`,
          payload: { body: "x" },
        },
        {
          method: "POST" as const,
          url: `/v1/admin/orders/${t.order.id}/payments`,
          payload: { amountMinor: 100, bankName: "CBE" },
        },
        { method: "GET" as const, url: "/v1/admin/orders/export.csv" },
        { method: "GET" as const, url: "/v1/admin/orders/dashboard" },
      ]) {
        const r = await t.app.inject({ ...req, headers: designerHeaders });
        expect(r.statusCode, req.url).toBe(403);
      }

      // Designer can move paid order into progress and ready, but not complete/cancel.
      const start = await t.app.inject({
        method: "PATCH",
        url: `/v1/admin/orders/${t.order.id}/status`,
        headers: designerHeaders,
        payload: { status: "in_progress", revision: 1, productionStage: "Printing", reopen: false },
      });
      expect(start.statusCode, start.body).toBe(200);
      expect(start.body).not.toContain("Secret Customer");
      const stageOnly = await t.app.inject({
        method: "PATCH",
        url: `/v1/admin/orders/${t.order.id}/status`,
        headers: designerHeaders,
        payload: { status: "in_progress", revision: 2, productionStage: "Binding", reopen: false },
      });
      expect(stageOnly.statusCode, stageOnly.body).toBe(200);
      expect(stageOnly.json<{ order: { productionStage: string } }>().order.productionStage).toBe(
        "Binding",
      );
      const tracked = await t.app.inject({
        url: `/v1/orders/${encodeURIComponent(t.order.code)}`,
        headers: { cookie: t.admin.cookie },
      });
      expect(tracked.statusCode, tracked.body).toBe(200);
      const timeline = tracked.json<{
        order: { timeline: Array<{ productionStage: string | null }> };
      }>().order.timeline;
      expect(timeline.every((item) => item.productionStage === null)).toBe(true);
      expect(timeline).toHaveLength(1);
      const forbiddenCancel = await t.app.inject({
        method: "PATCH",
        url: `/v1/admin/orders/${t.order.id}/status`,
        headers: designerHeaders,
        payload: { status: "cancelled", revision: 2, reason: "nope", reopen: false },
      });
      expect(forbiddenCancel.statusCode).toBe(403);

      // Production copy independent lifecycle.
      const created = await t.app.inject({
        method: "POST",
        url: `/v1/admin/orders/${t.order.id}/production-copy`,
        headers: designerHeaders,
        payload: {},
      });
      expect(created.statusCode, created.body).toBe(201);
      const copy = created.json<{ productionCopy: { id: string; revision: number } }>()
        .productionCopy;
      const invalidUpdate = await t.app.inject({
        method: "PUT",
        url: `/v1/admin/orders/${t.order.id}/production-copy`,
        headers: designerHeaders,
        payload: {
          document: { revision: 1, pages: [] },
          revision: 1,
          note: "Not a valid document",
        },
      });
      expect(invalidUpdate.statusCode, invalidUpdate.body).toBe(400);
      const updated = await t.app.inject({
        method: "PUT",
        url: `/v1/admin/orders/${t.order.id}/production-copy`,
        headers: designerHeaders,
        payload: {
          document: { ...t.snapshotDocument, revision: 1 },
          revision: 1,
          note: "Adjusted",
        },
      });
      expect(updated.statusCode, updated.body).toBe(200);
      const wrongFormat = await t.app.inject({
        method: "PUT",
        url: `/v1/admin/orders/${t.order.id}/production-copy`,
        headers: designerHeaders,
        payload: {
          document: {
            ...t.snapshotDocument,
            product: { ...t.snapshotDocument.product, coverType: "softcover" },
          },
          revision: 2,
          note: "Try changing ordered format",
        },
      });
      expect(wrongFormat.statusCode, wrongFormat.body).toBe(400);
      expect(wrongFormat.body).toContain("cannot change the ordered book format");
      const reset = await t.app.inject({
        method: "POST",
        url: `/v1/admin/orders/${t.order.id}/production-copy/reset`,
        headers: designerHeaders,
        payload: { reason: "Start over" },
      });
      expect(reset.statusCode, reset.body).toBe(200);
      const copies = await t.database.db
        .select()
        .from(orderProductionCopies)
        .where(eq(orderProductionCopies.orderId, t.order.id));
      expect(copies).toHaveLength(2);
      expect(copies.find((c) => c.id === copy.id)?.status).toBe("archived");
      const compare = await t.app.inject({
        url: `/v1/admin/orders/${t.order.id}/production-copy`,
        headers: designerHeaders,
      });
      expect(
        compare.json<{
          customerDocument: { id: string; spreads: unknown[] };
          productionCopy: { revision: number };
        }>().customerDocument.id,
      ).toBe(t.snapshotDocument.id);
      expect(
        compare.json<{ customerDocument: { spreads: unknown[] } }>().customerDocument.spreads,
      ).toHaveLength(t.snapshotDocument.spreads.length);
      expect(compare.json<{ productionCopy: { revision: number } }>().productionCopy.revision).toBe(
        1,
      );

      // Conflict check on old revision.
      const conflict = await t.app.inject({
        method: "PUT",
        url: `/v1/admin/orders/${t.order.id}/production-copy`,
        headers: designerHeaders,
        payload: { document: { ...t.snapshotDocument, revision: 2 }, revision: 1 },
      });
      expect(conflict.statusCode, conflict.body).toBe(200);
      const stale = await t.app.inject({
        method: "PUT",
        url: `/v1/admin/orders/${t.order.id}/production-copy`,
        headers: designerHeaders,
        payload: { document: { ...t.snapshotDocument, revision: 3 }, revision: 1 },
      });
      expect(stale.statusCode).toBe(409);

      // Notes and CSV audited, dashboard parity.
      expect(
        (
          await t.app.inject({
            method: "POST",
            url: `/v1/admin/orders/${t.order.id}/notes`,
            headers: adminHeaders,
            payload: { body: "Call about paper" },
          })
        ).statusCode,
      ).toBe(201);
      const csv = await t.app.inject({ url: "/v1/admin/orders/export.csv", headers: adminHeaders });
      expect(csv.statusCode).toBe(200);
      expect(csv.headers["content-type"]).toContain("text/csv");
      expect(csv.body).toContain("+251911777888");
      expect(
        (await t.app.inject({ url: "/v1/admin/orders/export.csv", headers: designerHeaders }))
          .statusCode,
      ).toBe(403);
      const listRes = await t.app.inject({ url: "/v1/admin/orders", headers: adminHeaders });
      const dash = await t.app.inject({ url: "/v1/admin/orders/dashboard", headers: adminHeaders });
      expect(listRes.statusCode).toBe(200);
      expect(dash.statusCode).toBe(200);
      expect(dash.json<{ cards: { inProgress: { count: number } } }>().cards.inProgress.count).toBe(
        1,
      );
      const filtered = await t.app.inject({
        url: "/v1/admin/orders?status=in_progress",
        headers: adminHeaders,
      });
      expect(filtered.json<{ total: number }>().total).toBe(
        dash.json<{ cards: { inProgress: { count: number } } }>().cards.inProgress.count,
      );

      // Erasure requires admin step-up and replaces PII, keeping amounts/status.
      const erased = await t.app.inject({
        method: "POST",
        url: `/v1/admin/orders/${t.order.id}/erasure`,
        headers: adminHeaders,
        payload: { confirm: true },
      });
      expect(erased.statusCode, erased.body).toBe(200);
      const after = await t.app.inject({
        url: `/v1/admin/orders/${t.order.id}`,
        headers: adminHeaders,
      });
      const detail = after.json<{
        order: {
          contact: { fullName: string; phone: string; email: string | null; note: string };
          totalMinor: number;
          status: string;
          erasure: { erased: boolean };
        };
      }>().order;
      expect(detail.contact).toMatchObject({
        fullName: "[erased]",
        phone: "+100000000000",
        email: null,
        note: "[erased]",
      });
      expect(detail.totalMinor).toBe(10000);
      expect(detail.erasure.erased).toBe(true);
      // Audit contains actions for note/export/erasure and no PII in audit metadata.
      const { auditLog } = await import("@photobook/db/schema");
      const audits = await t.database.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.entityType, "order"));
      const actions = audits.map((a) => a.action);
      expect(actions).toContain("order.note.add");
      expect(actions).toContain("order.export.csv");
      expect(actions).toContain("order.customer_data.erase");
      expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain("+251911777888");
    } finally {
      await t.close();
    }
  });

  it("never logs customer phone or email in API log output", async () => {
    const database = await createTestDatabase();
    await seedDatabase(database.db);
    let output = "";
    const stream = {
      write(line: string) {
        output += line;
      },
    };
    const app = await buildApp({
      db: database.db,
      logger: { level: "info", stream } as never,
      rateLimitMax: 5000,
    });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/orders/track",
        headers: { origin, "content-type": "application/json" },
        payload: { code: "LUMA-AAAA-AAAA-0", phone: "+251911777888" },
      });
      expect([400, 404]).toContain(response.statusCode);
      await app.inject({
        method: "POST",
        url: "/v1/auth/email",
        headers: { origin, "content-type": "application/json" },
        payload: { email: "logscan@example.test" },
      });
      expect(output).not.toContain("+251911777888");
      expect(output).not.toContain("logscan@example.test");
    } finally {
      await app.close();
      await database.close();
    }
  });
});
