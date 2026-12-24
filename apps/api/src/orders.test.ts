import { createStarterDocument } from "@photobook/document";
import { expandQuoteForCopies } from "@photobook/orders";
import { listOptions, quote, type PriceList } from "@photobook/pricing";
import { describe, expect, it } from "vitest";

import { createTestApp, signInUser, type TestApp } from "./test-helpers";

const origin = "http://localhost:3000";

function guestToken(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  const match = typeof value === "string" ? /luma_guest=([^;]+)/.exec(value) : null;
  if (!match?.[1]) throw new Error("No guest cookie");
  return decodeURIComponent(match[1]);
}

async function createGuestProject(app: TestApp["app"]) {
  const response = await app.inject({
    method: "POST",
    url: "/v1/projects",
    headers: { "idempotency-key": `order-test-${crypto.randomUUID()}` },
    payload: {
      templateSlug: "custom-blank-classic",
      config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    },
  });
  expect(response.statusCode).toBe(201);
  const id = response.json<{ id: string }>().id;
  const cookie = `luma_guest=${guestToken(response)}`;
  const doc = createStarterDocument({
    projectId: id,
    title: "Order test book",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    photos: [],
    now: "2026-12-04T00:00:00.000Z",
  });
  const saved = await app.inject({
    method: "PUT",
    url: `/v1/projects/${id}/document`,
    headers: { cookie, "if-match": "0", origin, "content-type": "application/json" },
    payload: { document: doc },
  });
  expect(saved.statusCode).toBe(200);
  return { id, cookie, revision: saved.json<{ revision: number }>().revision };
}

async function prepare(app: TestApp["app"], cookie: string, projectId: string, revision: number) {
  const pricing = (await app.inject({ url: "/v1/pricing/active" })).json<{
    version: { id: string; version: number };
    document: PriceList;
  }>();
  const options = listOptions(
    { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    pricing.document,
  );
  const paper = options.papers.find((p) => p.available)!;
  const binding =
    options.bindings.find((b) => b.available && b.selected) ??
    options.bindings.find((b) => b.available)!;
  const cover =
    options.covers.find((c) => c.available && c.selected) ??
    options.covers.find((c) => c.available)!;
  const selections = {
    paperKey: paper.key,
    bindingVariantKey: binding.key,
    coverVariantKey: cover.key,
    premiumBoard: false,
    extras: [],
    copies: 1,
  };
  const single = quote(
    { pageCount: 24, size: "20x20", binding: "hardcover", cover: "photo-wrap", ...selections },
    pricing.document,
    pricing.document.settings,
  );
  const expanded = expandQuoteForCopies(single, 1, pricing.document.settings.depositPercent);
  const preflight = await app.inject({
    method: "POST",
    url: `/v1/projects/${projectId}/preflight`,
    headers: { cookie, "content-type": "application/json" },
    payload: {},
  });
  const issues = preflight.json<{ issues: Array<{ id: string; severity: string }> }>().issues;
  const warnings = issues.filter((i) => i.severity === "warning").map((i) => i.id);
  return {
    pricing,
    expanded,
    payload: {
      projectId,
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
        deliveryPreference: "pickup",
      },
      privacyConsent: {
        textVersion: "order-consent-v1",
        privacyVersion: "privacy-2026-11-30",
      },
    },
    issues,
  };
}

function orderHeaders(cookie: string, extra: Record<string, string> = {}) {
  return { cookie, origin, "content-type": "application/json", ...extra };
}

describe("orders API integration", () => {
  it("creates idempotently, locks, tracks, reports payment, cancels and enforces access", async () => {
    const test = await createTestApp();
    try {
      const project = await createGuestProject(test.app);
      const ready = await prepare(test.app, project.cookie, project.id, project.revision);
      const key = `idem-${crypto.randomUUID()}`;
      const created = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, { "idempotency-key": key }),
        payload: ready.payload,
      });
      expect(created.statusCode, created.body).toBe(201);
      const body = created.json<{
        order: {
          code: string;
          status: string;
          totalMinor: number;
          preview: unknown;
          bankAccounts: unknown[];
          contact: { phone: string };
        };
      }>();
      expect(body.order.code).toMatch(
        /^LUMA-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]$/,
      );
      expect(body.order.status).toBe("awaiting_payment");
      expect(body.order.totalMinor).toBe(ready.expanded.totalMinor);
      expect(body.order.contact.phone).toBe("+251911234567");
      expect(body.order.preview).toBeTruthy();
      expect(body.order.bankAccounts.length).toBeGreaterThan(0);

      const replay = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, { "idempotency-key": key }),
        payload: ready.payload,
      });
      expect([200, 201]).toContain(replay.statusCode);
      expect(replay.json<{ order: { code: string } }>().order.code).toBe(body.order.code);

      const different = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, { "idempotency-key": key }),
        payload: {
          ...ready.payload,
          contact: { ...ready.payload.contact, fullName: "Other Name" },
        },
      });
      expect(different.statusCode).toBe(409);

      const second = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, { "idempotency-key": `other-${key}` }),
        payload: ready.payload,
      });
      expect(second.statusCode).toBe(423);

      const copyProject = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/duplicate`,
        headers: { cookie: project.cookie, origin },
      });
      expect(copyProject.statusCode).toBe(201);
      const noConsent = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, {
          "idempotency-key": `noconsent-${crypto.randomUUID()}`,
        }),
        payload: {
          ...ready.payload,
          projectId: copyProject.json<{ id: string }>().id,
          privacyConsent: undefined,
        },
      });
      expect(noConsent.statusCode).toBe(400);
      const staleConsent = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, {
          "idempotency-key": `staleconsent-${crypto.randomUUID()}`,
        }),
        payload: {
          ...ready.payload,
          projectId: copyProject.json<{ id: string }>().id,
          privacyConsent: {
            textVersion: "order-consent-v0",
            privacyVersion: "privacy-2026-11-30",
          },
        },
      });
      expect(staleConsent.statusCode, staleConsent.body).toBe(422);

      const locked = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: orderHeaders(project.cookie, { "if-match": String(project.revision) }),
        payload: {
          document: createStarterDocument({
            projectId: project.id,
            title: "Changed",
            config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
            photos: [],
            now: "2026-12-04T03:00:00.000Z",
          }),
        },
      });
      expect(locked.statusCode).toBe(423);

      const duplicate = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/duplicate`,
        headers: { cookie: project.cookie, origin },
      });
      expect(duplicate.statusCode).toBe(201);
      expect(duplicate.json<{ id: string }>().id).not.toBe(project.id);

      const trackOk = await test.app.inject({
        method: "POST",
        url: "/v1/orders/track",
        headers: orderHeaders(""),
        payload: {
          code: body.order.code.toLowerCase().replaceAll("-", " "),
          phone: "0911 234 567",
        },
      });
      expect(trackOk.statusCode).toBe(200);
      const tracked = trackOk.json<{ order: { firstNameInitial: string; contact?: unknown } }>();
      expect(tracked.order.firstNameInitial).toBe("H");
      expect(tracked.order.contact).toBeUndefined();

      const wrongPhone = await test.app.inject({
        method: "POST",
        url: "/v1/orders/track",
        headers: orderHeaders(""),
        payload: { code: body.order.code, phone: "0911222222" },
      });
      const wrongCode = await test.app.inject({
        method: "POST",
        url: "/v1/orders/track",
        headers: orderHeaders(""),
        payload: { code: "LUMA-AAAA-BBBB-0", phone: "0911234567" },
      });
      expect(wrongPhone.statusCode).toBe(404);
      expect(wrongCode.statusCode).toBe(404);
      const stripRequestId = (value: Record<string, unknown>) => {
        const copy = { ...value };
        delete copy.requestId;
        return copy;
      };
      expect(stripRequestId(wrongPhone.json())).toEqual(stripRequestId(wrongCode.json()));
      expect(wrongPhone.json<{ detail: string }>().detail).toBe(
        "We could not find an order with those details.",
      );

      const other = await signInUser(test.database, { role: "customer" });
      expect(
        (
          await test.app.inject({
            url: `/v1/orders/${body.order.code}`,
            headers: { cookie: other.cookie },
          })
        ).statusCode,
      ).toBe(404);

      const report = await test.app.inject({
        method: "POST",
        url: `/v1/orders/${body.order.code}/payment-report`,
        headers: orderHeaders(project.cookie),
        payload: { bankName: "CBE", reference: "TX-12345" },
      });
      expect(report.statusCode).toBe(201);
      const duplicateReport = await test.app.inject({
        method: "POST",
        url: `/v1/orders/${body.order.code}/payment-report`,
        headers: orderHeaders(project.cookie),
        payload: { bankName: "CBE", reference: "TX-99999" },
      });
      expect(duplicateReport.statusCode).toBe(409);
      const stillUnpaid = await test.app.inject({
        url: `/v1/orders/${body.order.code}`,
        headers: { cookie: project.cookie },
      });
      expect(
        stillUnpaid.json<{ order: { status: string; pendingPaymentReport: boolean } }>().order,
      ).toMatchObject({
        status: "awaiting_payment",
        pendingPaymentReport: true,
      });

      const cancelled = await test.app.inject({
        method: "POST",
        url: `/v1/orders/${body.order.code}/cancel`,
        headers: orderHeaders(project.cookie),
        payload: { reason: "Changed my mind" },
      });
      expect(cancelled.statusCode).toBe(200);
      expect(cancelled.json<{ order: { status: string } }>().order.status).toBe("cancelled");
      const unlocked = await test.app.inject({
        url: `/v1/projects/${project.id}`,
        headers: { cookie: project.cookie },
      });
      expect(unlocked.json<{ orderLocked: boolean }>().orderLocked).toBe(false);
      expect(
        (
          await test.app.inject({
            method: "POST",
            url: `/v1/orders/${body.order.code}/cancel`,
            headers: orderHeaders(project.cookie),
            payload: {},
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await test.app.inject({
            url: `/v1/orders/${body.order.code}/export`,
            headers: { cookie: project.cookie },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("recomputes prices (409), blocks admin-less designer data, and runs admin lifecycle", async () => {
    const test = await createTestApp();
    try {
      const project = await createGuestProject(test.app);
      const ready = await prepare(test.app, project.cookie, project.id, project.revision);
      expect(ready.issues.filter((issue) => issue.severity === "critical")).toEqual([]);

      const stale = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, {
          "idempotency-key": `stale-${crypto.randomUUID()}`,
        }),
        payload: { ...ready.payload, expectedTotalMinor: ready.expanded.totalMinor + 1 },
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json<{ code: string }>().code).toBe("price_changed");

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/orders",
        headers: orderHeaders(project.cookie, { "idempotency-key": `life-${crypto.randomUUID()}` }),
        payload: ready.payload,
      });
      expect(created.statusCode, created.body).toBe(201);
      const order = created.json<{
        order: {
          id: string;
          code: string;
          revision: number;
          depositMinor: number;
          totalMinor: number;
          balanceMinor: number;
        };
      }>().order;

      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const adminHeaders = orderHeaders(admin.cookie);
      const probe = await test.app.inject({
        method: "POST",
        url: `/v1/admin/orders/${order.id}/payments`,
        headers: adminHeaders,
        payload: { amountMinor: order.depositMinor, bankName: "CBE", reference: "PROBE" },
      });
      expect(probe.statusCode).toBe(201);
      expect(
        probe.json<{ suggestsMarkPaymentReceived: boolean }>().suggestsMarkPaymentReceived,
      ).toBe(true);
      const probeDetail = await test.app.inject({
        url: `/v1/admin/orders/${order.id}`,
        headers: adminHeaders,
      });
      expect(probeDetail.json<{ order: { status: string } }>().order.status).toBe(
        "awaiting_payment",
      );
      await test.app.inject({
        method: "POST",
        url: `/v1/admin/orders/${order.id}/payments/${probe.json<{ paymentId: string }>().paymentId}/void`,
        headers: adminHeaders,
        payload: { reason: "Probe cleanup" },
      });
      const designer = await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
      });
      const headers = orderHeaders(admin.cookie);
      const designerDetail = await test.app.inject({
        url: `/v1/admin/orders/${order.id}`,
        headers: { cookie: designer.cookie },
      });
      expect(designerDetail.statusCode).toBe(200);
      expect(designerDetail.body).not.toContain("0911234567");
      expect(designerDetail.body).not.toContain("hana@example.test");
      expect(designerDetail.body).not.toContain("totalMinor");
      expect(
        designerDetail.json<{ order: { contact?: unknown; payments?: unknown } }>().order.contact,
      ).toBeUndefined();
      const detail = await test.app.inject({ url: `/v1/admin/orders/${order.id}`, headers });
      expect(detail.statusCode).toBe(200);
      expect(
        detail.json<{ order: { contact: { phone: string }; payments: unknown[] } }>().order.contact
          .phone,
      ).toBe("+251911234567");
      const consentDetail = detail.json<{
        order: {
          consent: {
            textVersion: string;
            privacyPageVersion: string;
            ipHash: string | null;
            userAgentSummary: string;
          };
        };
      }>().order.consent;
      expect(consentDetail).toMatchObject({
        textVersion: "order-consent-v1",
        privacyPageVersion: "privacy-2026-11-30",
      });
      expect(consentDetail?.ipHash).toMatch(/^[0-9a-f]{32}$/);

      expect(
        (
          await test.app.inject({
            method: "PATCH",
            url: `/v1/admin/orders/${order.id}/status`,
            headers,
            payload: { status: "ready", revision: 1, reopen: false },
          })
        ).statusCode,
      ).toBe(409);

      const paymentReceived = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/orders/${order.id}/status`,
        headers,
        payload: {
          status: "payment_received",
          revision: 1,
          reopen: false,
          customerMessage: "Thanks",
        },
      });
      expect(paymentReceived.statusCode).toBe(200);
      expect(
        (
          await test.app.inject({
            method: "PATCH",
            url: `/v1/admin/orders/${order.id}/status`,
            headers,
            payload: { status: "in_progress", revision: 2, reopen: false },
          })
        ).statusCode,
      ).toBe(409);

      const partial = await test.app.inject({
        method: "POST",
        url: `/v1/admin/orders/${order.id}/payments`,
        headers,
        payload: {
          amountMinor: Math.max(1, order.depositMinor - 1),
          bankName: "CBE",
          reference: "DEP-1",
        },
      });
      expect(partial.statusCode).toBe(201);
      expect(
        partial.json<{ suggestsMarkPaymentReceived: boolean }>().suggestsMarkPaymentReceived,
      ).toBe(false);
      const rest = await test.app.inject({
        method: "POST",
        url: `/v1/admin/orders/${order.id}/payments`,
        headers,
        payload: { amountMinor: 1, bankName: "CBE", reference: "DEP-2" },
      });
      expect(rest.statusCode).toBe(201);
      const detail2 = await test.app.inject({ url: `/v1/admin/orders/${order.id}`, headers });
      expect(detail2.json<{ order: { status: string } }>().order.status).toBe("payment_received");
      const paymentId = partial.json<{ paymentId: string }>().paymentId;
      expect(
        (
          await test.app.inject({
            method: "POST",
            url: `/v1/admin/orders/${order.id}/payments/${paymentId}/void`,
            headers,
            payload: { reason: "Duplicate entry" },
          })
        ).statusCode,
      ).toBe(200);
      const afterVoid = await test.app.inject({ url: `/v1/admin/orders/${order.id}`, headers });
      expect(
        afterVoid.json<{ order: { paymentSummary: { netPaidMinor: number } } }>().order
          .paymentSummary.netPaidMinor,
      ).toBe(1);
      expect(
        (
          await test.app.inject({
            method: "POST",
            url: `/v1/admin/orders/${order.id}/payments`,
            headers,
            payload: { amountMinor: order.depositMinor - 1, bankName: "CBE", reference: "DEP-3" },
          })
        ).statusCode,
      ).toBe(201);

      const inProgress = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/orders/${order.id}/status`,
        headers,
        payload: { status: "in_progress", revision: 2, productionStage: "Printing", reopen: false },
      });
      expect(inProgress.statusCode).toBe(200);
      expect(
        (
          await test.app.inject({
            method: "PATCH",
            url: `/v1/admin/orders/${order.id}/status`,
            headers,
            payload: { status: "ready", revision: 2, reopen: false },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await test.app.inject({
            method: "PATCH",
            url: `/v1/admin/orders/${order.id}/status`,
            headers,
            payload: { status: "ready", revision: 3, reopen: false },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await test.app.inject({
            method: "PATCH",
            url: `/v1/admin/orders/${order.id}/status`,
            headers,
            payload: { status: "completed", revision: 4, reopen: false },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await test.app.inject({
            method: "PATCH",
            url: `/v1/admin/orders/${order.id}/status`,
            headers,
            payload: { status: "in_progress", revision: 5, reopen: true },
          })
        ).statusCode,
      ).toBe(422);
      expect(
        (
          await test.app.inject({
            method: "PATCH",
            url: `/v1/admin/orders/${order.id}/status`,
            headers,
            payload: {
              status: "in_progress",
              revision: 5,
              reopen: true,
              reason: "Customer asked for a correction",
            },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await test.app.inject({ method: "GET", url: `/v1/admin/orders`, headers })).statusCode,
      ).toBe(200);
    } finally {
      await test.close();
    }
  });
});
