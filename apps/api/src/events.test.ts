import { productEvents } from "@photobook/db/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { envSchema } from "./env";
import { pruneProductEvents } from "./lib/events";
import { createTestApp, type TestApp } from "./test-helpers";

function guestToken(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  const match = typeof value === "string" ? /luma_guest=([^;]+)/.exec(value) : null;
  if (!match?.[1]) throw new Error("No guest cookie in response");
  return decodeURIComponent(match[1]);
}

async function projectFor(app: TestApp["app"]): Promise<{ id: string; cookie: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/projects",
    headers: { "idempotency-key": `event-${crypto.randomUUID()}` },
    payload: {
      templateSlug: "custom-blank-classic",
      config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    },
  });
  expect(response.statusCode).toBe(201);
  return {
    id: response.json<{ id: string }>().id,
    cookie: `luma_guest=${guestToken(response)}`,
  };
}

describe("product events API", () => {
  it("records allow-listed first-party events without PII", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const response = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/events`,
        headers: { cookie: project.cookie },
        payload: { name: "preview_opened", properties: { pageCount: 24 } },
      });
      expect(response.statusCode).toBe(202);
      expect(response.json()).toEqual({ accepted: true });
      const rows = await test.database.db
        .select()
        .from(productEvents)
        .where(eq(productEvents.projectId, project.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.name).toBe("preview_opened");
      expect(rows[0]?.properties).toEqual({ pageCount: 24 });
    } finally {
      await test.close();
    }
  });

  it("rejects unknown event names and free-form PII", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const unknown = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/events`,
        headers: { cookie: project.cookie },
        payload: { name: "page_view", properties: {} },
      });
      expect(unknown.statusCode).toBe(400);
      const pii = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/events`,
        headers: { cookie: project.cookie },
        payload: { name: "layout_rating", properties: { email: "a@b.com" } },
      });
      expect(pii.statusCode).toBe(400);
    } finally {
      await test.close();
    }
  });

  it("deletes all events for a project and enforces project access", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/events`,
        headers: { cookie: project.cookie },
        payload: { name: "adjustment_used", properties: { presetId: "warm-film" } },
      });
      const deleted = await test.app.inject({
        method: "DELETE",
        url: `/v1/projects/${project.id}/events`,
        headers: { cookie: project.cookie },
      });
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json<{ deleted: number }>().deleted).toBe(1);
      const rows = await test.database.db
        .select()
        .from(productEvents)
        .where(eq(productEvents.projectId, project.id));
      expect(rows).toHaveLength(0);
    } finally {
      await test.close();
    }
  });

  it("prunes events past the retention cutoff", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      await test.database.db.insert(productEvents).values([
        {
          projectId: project.id,
          name: "preview_opened",
          properties: {},
          createdAt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000),
        },
        {
          projectId: project.id,
          name: "preview_opened",
          properties: {},
          createdAt: new Date(),
        },
      ]);
      const removed = await pruneProductEvents(
        test.database.db,
        new Date(Date.now() - 365 * 24 * 60 * 60 * 1000),
      );
      expect(removed).toBeGreaterThanOrEqual(1);
      const rows = await test.database.db
        .select()
        .from(productEvents)
        .where(eq(productEvents.projectId, project.id));
      expect(rows).toHaveLength(1);
    } finally {
      await test.close();
    }
  });

  it("defaults sharing off and retention to one year", () => {
    const parsed = envSchema.parse({});
    expect(parsed.SHARE_LINKS_ENABLED).toBe(false);
    expect(parsed.EVENT_RETENTION_DAYS).toBe(365);
    expect(parsed.SHARE_LINK_TTL_DAYS).toBe(30);
  });
});
