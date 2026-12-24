import { createStarterDocument } from "@photobook/document";
import { expandQuoteForCopies } from "@photobook/orders";
import { listOptions, quote, type PriceList } from "@photobook/pricing";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { createDatabase, type DatabaseHandle } from "@photobook/db";
import { migrateUp, type MigrationClient } from "@photobook/db/migrate";
import { seedDatabase } from "@photobook/db/seed";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app";

const enabled = process.env.RUN_POSTGRES_INTEGRATION === "true";

describe.skipIf(!enabled)("API against real PostgreSQL", () => {
  let container: Awaited<ReturnType<PostgreSqlContainer["start"]>>;
  let handle: DatabaseHandle;
  let app: FastifyInstance;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine")
      .withDatabase("luma_api_integration")
      .withUsername("luma")
      .withPassword("luma_api_integration")
      .start();
    handle = createDatabase(container.getConnectionUri());
    const client: MigrationClient = {
      query: async <T>(text: string, values?: unknown[]) =>
        (await handle.pool.query(text, values)) as unknown as { rows: T[] },
      exec: async (sql: string) => handle.pool.query(sql),
    };
    await migrateUp(client);
    await seedDatabase(handle.db);
    app = await buildApp({ logger: false, db: handle.db, rateLimitMax: 5000 });
    await app.ready();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await handle?.close();
    await container?.stop();
  }, 60_000);

  it("serves filtered catalog data from real PostgreSQL", async () => {
    const response = await app.inject({
      remoteAddress: remote(),
      method: "GET",
      url: "/v1/catalog/templates?group=travel",
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ total: 14 });
  });

  const origin = "http://localhost:3000";
  let ipCounter = 1;
  function remote() {
    const n = ipCounter++;
    return `10.${Math.floor(n / 250)}.${n % 250}.${((n * 7) % 250) + 1}`;
  }

  async function guestProject() {
    const response = await app.inject({
      remoteAddress: remote(),
      method: "POST",
      url: "/v1/projects",
      headers: { "idempotency-key": `pg-${crypto.randomUUID()}` },
      payload: {
        templateSlug: "custom-blank-classic",
        config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
      },
    });
    expect(response.statusCode, response.body).toBe(201);
    const id = response.json<{ id: string }>().id;
    const header = response.headers["set-cookie"];
    const value = Array.isArray(header) ? header[0] : header;
    const token = /luma_guest=([^;]+)/.exec(String(value))![1]!;
    const cookie = `luma_guest=${decodeURIComponent(token)}`;
    const document = createStarterDocument({
      projectId: id,
      title: "PG concurrency book",
      config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
      photos: [],
      now: "2026-12-04T00:00:00.000Z",
    });
    const saved = await app.inject({
      remoteAddress: remote(),
      method: "PUT",
      url: `/v1/projects/${id}/document`,
      headers: { cookie, "if-match": "0", origin, "content-type": "application/json" },
      payload: { document },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const revision = saved.json<{ revision: number }>().revision;
    const pricing = (await app.inject({ url: "/v1/pricing/active" })).json<{
      version: { id: string; version: number };
      document: PriceList;
    }>();
    const options = listOptions(
      { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
      pricing.document,
    );
    const selections = {
      paperKey: options.papers.find((p) => p.available)!.key,
      bindingVariantKey: (
        options.bindings.find((b) => b.available && b.selected) ??
        options.bindings.find((b) => b.available)!
      ).key,
      coverVariantKey: (
        options.covers.find((c) => c.available && c.selected) ??
        options.covers.find((c) => c.available)!
      ).key,
      premiumBoard: false,
      extras: [],
      copies: 1,
    };
    const expanded = expandQuoteForCopies(
      quote(
        { pageCount: 24, size: "20x20", binding: "hardcover", cover: "photo-wrap", ...selections },
        pricing.document,
        pricing.document.settings,
      ),
      1,
      pricing.document.settings.depositPercent,
    );
    const preflight = await app.inject({
      remoteAddress: remote(),
      method: "POST",
      url: `/v1/projects/${id}/preflight`,
      headers: { cookie, "content-type": "application/json" },
      payload: {},
    });
    const warnings = preflight
      .json<{ issues: Array<{ id: string; severity: string }> }>()
      .issues.filter((i) => i.severity === "warning")
      .map((i) => i.id);
    const payload = {
      projectId: id,
      documentRevision: revision,
      expectedPriceListVersionId: pricing.version.id,
      expectedTotalMinor: expanded.totalMinor,
      selections,
      acknowledgedWarningIds: warnings,
      contact: {
        fullName: "Hana Tesfaye",
        phone: "0911234567",
        email: "hana@example.test",
        note: "",
        deliveryPreference: "pickup" as const,
      },
      privacyConsent: { textVersion: "order-consent-v1", privacyVersion: "privacy-2026-11-30" },
    };
    return { id, cookie, revision, payload, expanded };
  }

  function headers(cookie: string, extra: Record<string, string> = {}) {
    return { cookie, origin, "content-type": "application/json", ...extra };
  }

  async function adminHeaders(): Promise<Record<string, string>> {
    const email = `pg-admin-${crypto.randomUUID()}@luma.test`;
    const token = `pg-admin-session-${crypto.randomUUID()}`;
    const user = await handle.pool.query<{ id: string }>(
      `INSERT INTO users (email, role, name, email_verified, two_factor_enabled)
       VALUES ($1, 'admin', 'PG Admin', now(), true) RETURNING id`,
      [email],
    );
    await handle.pool.query(
      `INSERT INTO sessions (session_token, user_id, expires, last_seen_at, two_factor_verified_at)
       VALUES ($1, $2, now() + interval '1 hour', now(), now())`,
      [token, user.rows[0]!.id],
    );
    return { cookie: `authjs.session-token=${token}`, origin, "content-type": "application/json" };
  }

  it("serializes double-click and two-tab checkout through idempotency and project locks", async () => {
    const project = await guestProject();
    const key = `double-${crypto.randomUUID()}`;
    const doubleClick = await Promise.all([
      app.inject({
        remoteAddress: remote(),
        method: "POST",
        url: "/v1/orders",
        headers: headers(project.cookie, { "idempotency-key": key }),
        payload: project.payload,
      }),
      app.inject({
        remoteAddress: remote(),
        method: "POST",
        url: "/v1/orders",
        headers: headers(project.cookie, { "idempotency-key": key }),
        payload: project.payload,
      }),
    ]);
    expect(doubleClick.map((r) => r.statusCode).sort()).toEqual([200, 201]);
    expect(doubleClick[0]!.json<{ order: { code: string } }>().order.code).toBe(
      doubleClick[1]!.json<{ order: { code: string } }>().order.code,
    );
    const count = await handle.pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM orders WHERE project_id = $1`,
      [project.id],
    );
    expect(count.rows[0]!.n).toBe("1");

    const tab = await guestProject();
    const tabs = await Promise.all([
      app.inject({
        remoteAddress: remote(),
        method: "POST",
        url: "/v1/orders",
        headers: headers(tab.cookie, { "idempotency-key": `tab-a-${crypto.randomUUID()}` }),
        payload: tab.payload,
      }),
      app.inject({
        remoteAddress: remote(),
        method: "POST",
        url: "/v1/orders",
        headers: headers(tab.cookie, { "idempotency-key": `tab-b-${crypto.randomUUID()}` }),
        payload: tab.payload,
      }),
    ]);
    expect(tabs.map((r) => r.statusCode).sort()).toEqual([201, 423]);
    const tabCount = await handle.pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM orders WHERE project_id = $1`,
      [tab.id],
    );
    expect(tabCount.rows[0]!.n).toBe("1");

    // Stale tab: saved document changed after checkout prepared.
    const stale = await guestProject();
    const nextDoc = createStarterDocument({
      projectId: stale.id,
      title: "Edited in another tab",
      config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
      photos: [],
      now: "2026-12-04T01:00:00.000Z",
    });
    const saved = await app.inject({
      remoteAddress: remote(),
      method: "PUT",
      url: `/v1/projects/${stale.id}/document`,
      headers: { ...headers(stale.cookie), "if-match": String(stale.revision) },
      payload: { document: nextDoc },
    });
    expect(saved.statusCode).toBe(200);
    const staleOrder = await app.inject({
      remoteAddress: remote(),
      method: "POST",
      url: "/v1/orders",
      headers: headers(stale.cookie, { "idempotency-key": `stale-${crypto.randomUUID()}` }),
      payload: stale.payload,
    });
    expect(staleOrder.statusCode).toBe(409);
    expect(staleOrder.json<{ code: string }>().code).toBe("document_changed");

    // Price list published between quote and submit.
    const priceChange = await guestProject();
    const active = await handle.pool.query<{
      id: string;
      version: number;
      document: PriceList;
      price_list_id: string;
    }>(
      `SELECT v.id, v.version, v.document, v.price_list_id
         FROM price_lists l JOIN price_list_versions v ON v.id = l.active_version_id
        WHERE l.key = 'default'`,
    );
    const current = active.rows[0]!;
    const next = await handle.pool.query<{ id: string }>(
      `INSERT INTO price_list_versions (price_list_id, version, status, document, change_summary, published_at)
       VALUES ($1, $2, 'published', $3::jsonb, 'Concurrent publish', now()) RETURNING id`,
      [current.price_list_id, current.version + 1, JSON.stringify(current.document)],
    );
    await handle.pool.query(`UPDATE price_lists SET active_version_id = $1 WHERE id = $2`, [
      next.rows[0]!.id,
      current.price_list_id,
    ]);
    const changed = await app.inject({
      remoteAddress: remote(),
      method: "POST",
      url: "/v1/orders",
      headers: headers(priceChange.cookie, { "idempotency-key": `price-${crypto.randomUUID()}` }),
      payload: priceChange.payload,
    });
    expect(changed.statusCode).toBe(409);
    expect(changed.json<{ code: string }>().code).toBe("price_changed");

    // Two admins race the same status revision: one wins, one gets a conflict.
    const admin = await adminHeaders();
    const listed = await app.inject({
      remoteAddress: remote(),
      method: "GET",
      url: "/v1/admin/orders?limit=50",
      headers: admin,
    });
    expect(listed.statusCode).toBe(200);
    const target = listed
      .json<{ items: Array<{ id: string; status: string }> }>()
      .items.find((o) => o.status === "awaiting_payment");
    expect(target).toBeTruthy();
    const detail = await app.inject({
      remoteAddress: remote(),
      method: "GET",
      url: `/v1/admin/orders/${target!.id}`,
      headers: admin,
    });
    const revision = detail.json<{ order: { revision: number } }>().order.revision;
    const raced = await Promise.all([
      app.inject({
        remoteAddress: remote(),
        method: "PATCH",
        url: `/v1/admin/orders/${target!.id}/status`,
        headers: admin,
        payload: { status: "payment_received", revision, reopen: false },
      }),
      app.inject({
        remoteAddress: remote(),
        method: "PATCH",
        url: `/v1/admin/orders/${target!.id}/status`,
        headers: admin,
        payload: { status: "cancelled", revision, reopen: false, reason: "Customer asked" },
      }),
    ]);
    console.log(
      "RACE",
      raced.map((r) => ({ status: r.statusCode, body: r.body })),
    );
    expect(raced.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  }, 120_000);

  it("creates 50 concurrent orders with unique codes and consistent totals", async () => {
    const started = performance.now();
    const projects = await Promise.all(Array.from({ length: 50 }, () => guestProject()));
    const preparedMs = performance.now() - started;
    const createStarted = performance.now();
    const responses = await Promise.all(
      projects.map((project) =>
        app.inject({
          remoteAddress: remote(),
          method: "POST",
          url: "/v1/orders",
          headers: headers(project.cookie, { "idempotency-key": `load-${crypto.randomUUID()}` }),
          payload: project.payload,
        }),
      ),
    );
    const orderMs = performance.now() - createStarted;
    expect(responses.every((r) => r.statusCode === 201)).toBe(true);
    const codes = responses.map(
      (r) => r.json<{ order: { code: string; totalMinor: number } }>().order.code,
    );
    expect(new Set(codes).size).toBe(50);
    const totals = responses.map(
      (r) => r.json<{ order: { totalMinor: number } }>().order.totalMinor,
    );
    expect(totals.every((t) => t === projects[0]!.expanded.totalMinor)).toBe(true);
    console.log(
      `[load] prepare 50 projects ${Math.round(preparedMs)}ms; create 50 orders ${Math.round(orderMs)}ms`,
    );
  }, 120_000);
});
