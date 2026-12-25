import type { PriceList, PricingIssue } from "@photobook/pricing";
import { priceListVersions } from "@photobook/db/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createTestApp, signInUser, type TestApp } from "./test-helpers";

const origin = "http://localhost:3000";

function jsonHeaders(cookie: string, extra: Record<string, string> = {}) {
  return { cookie, origin, "content-type": "application/json", ...extra };
}

interface VersionMeta {
  id: string;
  version: number;
  status: "draft" | "published";
  changeSummary: string | null;
  isActive: boolean;
  publishedAt: string | null;
}

interface QuoteLine {
  code: string;
  key: string;
  label: string;
  quantity: number;
  unitMinor: number;
  amountMinor: number;
  basis: string;
}

interface QuoteResponse {
  subtotalMinor: number;
  roundingMinor: number;
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
  sheets: number;
  lines: QuoteLine[];
  selections: {
    paperKey: string;
    bindingVariantKey: string;
    coverVariantKey: string;
    premiumBoard: boolean;
    extras: string[];
  };
  warnings: Array<{ code: string; message: string }>;
}

interface BankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  instructions: string;
  active: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

interface PublicActive {
  list: { key: string; name: string };
  version: VersionMeta;
  document: PriceList;
  bankAccounts: BankAccount[];
  warnings: Array<{ code: string; message: string }>;
}

interface Grant {
  id: string;
  userId: string;
  email: string;
  canViewPrices: boolean;
  grantedBy: string | null;
  grantedByEmail: string | null;
}

interface Overview {
  access: { role: string; canViewPrices: boolean; canEdit: boolean };
  active: VersionMeta | null;
  draft: VersionMeta | null;
  activeDocument: PriceList | null;
  draftDocument: PriceList | null;
  validation: { active: PricingIssue[]; draft: PricingIssue[] };
  versions: VersionMeta[];
  sizes: Array<{ key: string; label: string }>;
  designers: Array<{ id: string; email: string }>;
  bankAccounts: BankAccount[];
  grants: Grant[];
  audit: Array<{
    action: string;
    entityType: string;
    entityId: string | null;
    actorEmail: string | null;
  }>;
}

interface DraftResponse {
  draft: VersionMeta;
  document: PriceList;
  validation: PricingIssue[];
}

interface PublishResponse {
  version: VersionMeta;
  activeDocument: PriceList;
  validation: PricingIssue[];
}

interface DiffResponse {
  from: VersionMeta;
  to: VersionMeta;
  entries: Array<{ path: string; kind: string; before?: unknown; after?: unknown }>;
}

async function adminCookie(test: TestApp) {
  return signInUser(test.database, { role: "admin", twoFactorEnabled: true });
}

function priceAt(document: PriceList, paperKey: string, sizeKey: string) {
  const paper = document.papers.find((entry) => entry.key === paperKey);
  if (!paper) throw new Error(`Paper ${paperKey} missing`);
  const price = paper.prices[sizeKey];
  if (!price) throw new Error(`Price ${paperKey}/${sizeKey} missing`);
  return price;
}

async function activateA4Printing(test: TestApp, cookie: string) {
  const printer = {
    key: "statetest-roll-24",
    name: "24-inch roll printer",
    kind: "roll-fed",
    status: "in_service",
    maxWidthMm: 610,
    maxHeightMm: null,
    marginMm: 0,
    borderless: true,
    rotationAllowed: true,
    duplex: false,
    notes: "Fictional test printer",
    costFactor: 1.1,
    sortOrder: 100,
  };
  const created = await test.app.inject({
    method: "POST",
    url: "/v1/admin/print/equipment",
    headers: jsonHeaders(cookie),
    payload: printer,
  });
  expect(created.statusCode).toBe(201);

  for (const [bindingKey, coverKey] of [
    ["hardcover", "photo-wrap"],
    ["layflat", "photo-wrap"],
    ["hardcover", "softcover"],
    ["layflat", "softcover"],
  ] as const) {
    const enabled = await test.app.inject({
      method: "PATCH",
      url: "/v1/admin/print/combinations",
      headers: jsonHeaders(cookie),
      payload: { sizeKey: "a4", bindingKey, coverKey, enabled: true },
    });
    expect(enabled.statusCode).toBe(200);
  }
}

describe("public pricing endpoints", () => {
  it("serves the seeded active placeholder price list and bank accounts", async () => {
    const test = await createTestApp();
    try {
      const response = await test.app.inject({ method: "GET", url: "/v1/pricing/active" });
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      const body = response.json<PublicActive>();
      expect(body.list).toEqual({ key: "default", name: "Default price list" });
      expect(body.version).toMatchObject({
        version: 1,
        status: "published",
        isActive: true,
      });
      expect(body.document.settings).toMatchObject({
        currency: "ETB",
        locale: "en-ET",
        depositPercent: 75,
        balancePercent: 25,
        rounding: "none",
        pricesReviewed: false,
      });
      expect(body.document.papers.map((entry) => entry.key)).toEqual([
        "matte",
        "glossy",
        "lustre",
        "fine-art",
      ]);
      expect(body.document.bindings.map((entry) => entry.key)).toEqual([
        "classic-hardcover",
        "wire-o",
        "layflat-standard",
      ]);
      expect(body.document.covers.map((entry) => entry.key)).toEqual([
        "softcover",
        "photo-wrap",
        "linen",
      ]);
      expect(body.document.premiumBoard).toMatchObject({
        enabled: true,
        rateMinor: 1200,
        basis: "per_page",
      });
      expect(priceAt(body.document, "glossy", "a4")).toEqual({
        sheetMinor: 2000,
        spreadMinor: 4000,
      });
      expect(priceAt(body.document, "matte", "a4")).toEqual({
        sheetMinor: 1800,
        spreadMinor: null,
      });
      expect(body.bankAccounts).toHaveLength(2);
      expect(body.bankAccounts.every((entry) => entry.bankName.includes("EXAMPLE, replace"))).toBe(
        true,
      );
      expect(body.bankAccounts.every((entry) => entry.createdAt === undefined)).toBe(true);
      expect(body.warnings).toHaveLength(1);
      expect(body.warnings[0]?.code).toBe("prices_unreviewed");
    } finally {
      await test.close();
    }
  });

  it("rejects non-offerable A4 combinations and invalid product configs before quoting", async () => {
    const test = await createTestApp();
    try {
      const blocked = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
          paperKey: "glossy",
        },
      });
      expect(blocked.statusCode).toBe(422);
      expect(blocked.json()).toMatchObject({
        code: "combination_not_offerable",
        issues: [expect.objectContaining({ code: "combination_not_offerable", severity: "error" })],
      });

      const badPages = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 22,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
          paperKey: "glossy",
        },
      });
      expect(badPages.statusCode).toBe(422);
      expect(badPages.json()).toMatchObject({
        code: "below_min_pages",
        issues: [expect.objectContaining({ path: "pageCount", severity: "error" })],
      });

      const invalidBody = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 2,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
        },
      });
      expect(invalidBody.statusCode).toBe(400);
    } finally {
      await test.close();
    }
  });

  it("quotes the owner's worked example with spread overrides and premium board", async () => {
    const test = await createTestApp();
    try {
      const admin = await adminCookie(test);
      await activateA4Printing(test, admin.cookie);

      const hardcover = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
          paperKey: "glossy",
        },
      });
      expect(hardcover.statusCode).toBe(200);
      expect(hardcover.headers["cache-control"]).toBe("no-store");
      const base = hardcover.json<QuoteResponse>();
      expect(base).toMatchObject({
        sheets: 15,
        subtotalMinor: 100_000,
        roundingMinor: 0,
        totalMinor: 100_000,
        depositMinor: 75_000,
        balanceMinor: 25_000,
        selections: {
          paperKey: "glossy",
          bindingVariantKey: "classic-hardcover",
          coverVariantKey: "photo-wrap",
          premiumBoard: false,
          extras: [],
        },
      });
      expect(base.lines).toEqual([
        expect.objectContaining({
          code: "paper",
          key: "glossy",
          quantity: 15,
          unitMinor: 2000,
          amountMinor: 30_000,
          basis: "per_sheet",
        }),
        expect.objectContaining({
          code: "binding",
          key: "classic-hardcover",
          quantity: 1,
          unitMinor: 25_000,
          amountMinor: 25_000,
          basis: "flat",
        }),
        expect.objectContaining({
          code: "cover",
          key: "photo-wrap",
          quantity: 1,
          unitMinor: 45_000,
          amountMinor: 45_000,
          basis: "flat",
        }),
      ]);
      expect(base.warnings[0]?.code).toBe("prices_unreviewed");

      const layflat = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "layflat",
          cover: "photo-wrap",
          paperKey: "glossy",
        },
      });
      expect(layflat.statusCode).toBe(200);
      const layflatBody = layflat.json<QuoteResponse>();
      expect(layflatBody.totalMinor).toBe(145_000);
      expect(layflatBody.lines[0]).toMatchObject({
        code: "paper",
        key: "glossy",
        quantity: 15,
        unitMinor: 4000,
        amountMinor: 60_000,
        basis: "per_spread",
      });
      expect(layflatBody.selections.bindingVariantKey).toBe("layflat-standard");

      const premium = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "layflat",
          cover: "photo-wrap",
          paperKey: "glossy",
          premiumBoard: true,
        },
      });
      expect(premium.statusCode).toBe(200);
      const premiumBody = premium.json<QuoteResponse>();
      expect(premiumBody.totalMinor).toBe(181_000);
      expect(premiumBody.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "premium_board",
            quantity: 30,
            unitMinor: 1200,
            amountMinor: 36_000,
            basis: "per_page",
          }),
        ]),
      );

      const defaultPaper = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
        },
      });
      expect(defaultPaper.statusCode).toBe(200);
      const defaultPaperBody = defaultPaper.json<QuoteResponse>();
      expect(defaultPaperBody.selections.paperKey).toBe("matte");
      expect(defaultPaperBody.totalMinor).toBe(97_000);

      const withExtras = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
          paperKey: "glossy",
          extras: ["foil-embossing", "ribbon"],
        },
      });
      expect(withExtras.statusCode).toBe(200);
      expect(withExtras.json<QuoteResponse>().totalMinor).toBe(141_000);

      const missingPaper = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
          paperKey: "does-not-exist",
        },
      });
      expect(missingPaper.statusCode).toBe(422);
      expect(missingPaper.json()).toMatchObject({ code: "paper_unavailable" });

      const duplicateExtra = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
          paperKey: "glossy",
          extras: ["ribbon", "ribbon"],
        },
      });
      expect(duplicateExtra.statusCode).toBe(422);
      expect(duplicateExtra.json()).toMatchObject({ code: "extra_duplicate" });
    } finally {
      await test.close();
    }
  });

  it("applies a published per-spread premium-board basis to quotes", async () => {
    const test = await createTestApp();
    try {
      const admin = await adminCookie(test);
      await activateA4Printing(test, admin.cookie);
      const overview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      const document = structuredClone(overview.json<Overview>().activeDocument!);
      document.premiumBoard.basis = "per_spread";
      const saved = await test.app.inject({
        method: "PUT",
        url: "/v1/admin/pricing/draft",
        headers: jsonHeaders(admin.cookie),
        payload: { document, changeSummary: "Price board per spread" },
      });
      expect(saved.statusCode).toBe(200);
      const published = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(admin.cookie),
        payload: { changeSummary: "Publish per-spread board" },
      });
      expect(published.statusCode).toBe(200);

      const quote = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "layflat",
          cover: "photo-wrap",
          paperKey: "glossy",
          premiumBoard: true,
        },
      });
      expect(quote.statusCode).toBe(200);
      const body = quote.json<QuoteResponse>();
      expect(body.totalMinor).toBe(145_000 + 15 * 1200);
      expect(body.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "premium_board",
            quantity: 15,
            unitMinor: 1200,
            amountMinor: 18_000,
            basis: "per_spread",
          }),
        ]),
      );
    } finally {
      await test.close();
    }
  });
});

describe("admin pricing versioning", () => {
  it("drafts, diffs, publishes, restores, discards and keeps published versions immutable", async () => {
    const test = await createTestApp();
    try {
      const admin = await adminCookie(test);
      const overviewResponse = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      expect(overviewResponse.statusCode).toBe(200);
      const overview = overviewResponse.json<Overview>();
      expect(overview.access).toEqual({ role: "admin", canViewPrices: true, canEdit: true });
      expect(overview.active?.version).toBe(1);
      expect(overview.draft).toBeNull();
      expect(overview.versions).toHaveLength(1);
      expect(overview.sizes.map((entry) => entry.key)).toEqual(expect.arrayContaining(["a4"]));
      expect(overview.bankAccounts).toHaveLength(2);
      expect(overview.validation.active).toEqual([
        expect.objectContaining({ code: "prices_unreviewed", severity: "warning" }),
      ]);
      const activeId = overview.active!.id;

      const draftState = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing/draft",
        headers: { cookie: admin.cookie },
      });
      expect(draftState.statusCode).toBe(200);
      expect(draftState.json()).toEqual({ draft: null, document: null, validation: [] });

      const changed = structuredClone(overview.activeDocument!);
      const glossyA4 = priceAt(changed, "glossy", "a4");
      glossyA4.sheetMinor = 2200;
      glossyA4.spreadMinor = 4400;

      const saved = await test.app.inject({
        method: "PUT",
        url: "/v1/admin/pricing/draft",
        headers: jsonHeaders(admin.cookie),
        payload: { document: changed, changeSummary: "Raise glossy A4" },
      });
      expect(saved.statusCode).toBe(200);
      const draft = saved.json<DraftResponse>();
      expect(draft.draft).toMatchObject({
        version: 2,
        status: "draft",
        isActive: false,
        changeSummary: "Raise glossy A4",
      });
      expect(priceAt(draft.document, "glossy", "a4").sheetMinor).toBe(2200);
      expect(draft.validation.some((issue) => issue.severity === "error")).toBe(false);

      // Saving again updates the same draft rather than creating version 3.
      const savedAgain = await test.app.inject({
        method: "PUT",
        url: "/v1/admin/pricing/draft",
        headers: jsonHeaders(admin.cookie),
        payload: { document: changed, changeSummary: "Raise glossy A4 (confirmed)" },
      });
      expect(savedAgain.statusCode).toBe(200);
      expect(savedAgain.json<DraftResponse>().draft.version).toBe(2);
      expect(savedAgain.json<DraftResponse>().draft.changeSummary).toBe(
        "Raise glossy A4 (confirmed)",
      );

      // Public active prices do not change until publish.
      const publicBefore = await test.app.inject({ method: "GET", url: "/v1/pricing/active" });
      expect(priceAt(publicBefore.json<PublicActive>().document, "glossy", "a4").sheetMinor).toBe(
        2000,
      );

      const versions = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing/versions",
        headers: { cookie: admin.cookie },
      });
      expect(versions.statusCode).toBe(200);
      expect(versions.json<{ items: VersionMeta[] }>().items.map((item) => item.version)).toEqual([
        2, 1,
      ]);

      const versionDetail = await test.app.inject({
        method: "GET",
        url: `/v1/admin/pricing/versions/${activeId}`,
        headers: { cookie: admin.cookie },
      });
      expect(versionDetail.statusCode).toBe(200);
      expect(
        priceAt(versionDetail.json<{ document: PriceList }>().document, "glossy", "a4").sheetMinor,
      ).toBe(2000);

      const draftId = draft.draft.id;
      const diff = await test.app.inject({
        method: "GET",
        url: `/v1/admin/pricing/diff?from=${activeId}&to=${draftId}`,
        headers: { cookie: admin.cookie },
      });
      expect(diff.statusCode).toBe(200);
      const diffBody = diff.json<DiffResponse>();
      expect(diffBody.from.id).toBe(activeId);
      expect(diffBody.to.id).toBe(draftId);
      expect(diffBody.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: "papers.glossy.prices.a4.sheetMinor",
            kind: "changed",
            before: 2000,
            after: 2200,
          }),
          expect.objectContaining({
            path: "papers.glossy.prices.a4.spreadMinor",
            kind: "changed",
            before: 4000,
            after: 4400,
          }),
        ]),
      );

      const published = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(admin.cookie),
        payload: { changeSummary: "Publish glossy A4 increase" },
      });
      expect(published.statusCode).toBe(200);
      const publishedBody = published.json<PublishResponse>();
      expect(publishedBody.version).toMatchObject({
        id: draftId,
        version: 2,
        status: "published",
        isActive: true,
        changeSummary: "Publish glossy A4 increase",
      });
      expect(priceAt(publishedBody.activeDocument, "glossy", "a4").sheetMinor).toBe(2200);
      expect(publishedBody.version.publishedAt).toEqual(expect.any(String));

      const publicAfter = await test.app.inject({ method: "GET", url: "/v1/pricing/active" });
      expect(publicAfter.json<PublicActive>().version.version).toBe(2);
      expect(priceAt(publicAfter.json<PublicActive>().document, "glossy", "a4").sheetMinor).toBe(
        2200,
      );

      const publishAgain = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(publishAgain.statusCode).toBe(409);

      // Database-level trigger protects published versions from edits or deletion.
      const stored = await test.database.db
        .select()
        .from(priceListVersions)
        .where(eq(priceListVersions.id, draftId))
        .limit(1);
      const tampered = structuredClone(stored[0]!.document as PriceList);
      priceAt(tampered, "glossy", "a4").sheetMinor = 1;
      await expect(
        test.database.client.query(
          "UPDATE price_list_versions SET document = $1::jsonb WHERE id = $2",
          [JSON.stringify(tampered), draftId],
        ),
      ).rejects.toThrow(/immutable/i);
      await expect(
        test.database.client.query("DELETE FROM price_list_versions WHERE id = $1", [draftId]),
      ).rejects.toThrow(/cannot be deleted/i);

      const restored = await test.app.inject({
        method: "POST",
        url: `/v1/admin/pricing/versions/${activeId}/restore`,
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(restored.statusCode).toBe(200);
      const restoredBody = restored.json<DraftResponse>();
      expect(restoredBody.draft).toMatchObject({
        version: 3,
        status: "draft",
        isActive: false,
        changeSummary: "Restored from version 1.",
      });
      expect(priceAt(restoredBody.document, "glossy", "a4").sheetMinor).toBe(2000);

      const restoreDraftSource = await test.app.inject({
        method: "POST",
        url: `/v1/admin/pricing/versions/${restoredBody.draft.id}/restore`,
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(restoreDraftSource.statusCode).toBe(400);

      const unknownId = "01890000-0000-7000-8000-000000000000";
      const unknownVersion = await test.app.inject({
        method: "GET",
        url: `/v1/admin/pricing/versions/${unknownId}`,
        headers: { cookie: admin.cookie },
      });
      expect(unknownVersion.statusCode).toBe(404);
      const unknownRestore = await test.app.inject({
        method: "POST",
        url: `/v1/admin/pricing/versions/${unknownId}/restore`,
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(unknownRestore.statusCode).toBe(404);

      // Restoring again replaces the existing draft in place.
      const restoredAgain = await test.app.inject({
        method: "POST",
        url: `/v1/admin/pricing/versions/${activeId}/restore`,
        headers: jsonHeaders(admin.cookie),
        payload: { changeSummary: "Roll back to version 1" },
      });
      expect(restoredAgain.statusCode).toBe(200);
      expect(restoredAgain.json<DraftResponse>().draft).toMatchObject({
        id: restoredBody.draft.id,
        version: 3,
        changeSummary: "Roll back to version 1",
      });

      const discarded = await test.app.inject({
        method: "DELETE",
        url: "/v1/admin/pricing/draft",
        headers: { cookie: admin.cookie },
      });
      expect(discarded.statusCode).toBe(200);
      expect(discarded.json()).toEqual({ deleted: true });
      const discardedAgain = await test.app.inject({
        method: "DELETE",
        url: "/v1/admin/pricing/draft",
        headers: { cookie: admin.cookie },
      });
      expect(discardedAgain.json()).toEqual({ deleted: false });

      const finalOverview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      const auditActions = finalOverview.json<Overview>().audit.map((entry) => entry.action);
      expect(auditActions).toEqual(
        expect.arrayContaining([
          "pricing.draft.save",
          "pricing.version.publish",
          "pricing.version.restore",
          "pricing.draft.delete",
        ]),
      );
    } finally {
      await test.close();
    }
  });

  it("saves drafts with validation errors but blocks publishing until they are fixed", async () => {
    const test = await createTestApp();
    try {
      const admin = await adminCookie(test);
      const overview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      const base = overview.json<Overview>().activeDocument!;

      const invalid = structuredClone(base);
      invalid.settings.depositPercent = 60;
      invalid.settings.balancePercent = 30;
      // Missing price warnings are allowed but reported.
      delete invalid.papers[0]!.prices.a4;

      const saved = await test.app.inject({
        method: "PUT",
        url: "/v1/admin/pricing/draft",
        headers: jsonHeaders(admin.cookie),
        payload: { document: invalid, changeSummary: "Broken deposit split" },
      });
      expect(saved.statusCode).toBe(200);
      const savedBody = saved.json<DraftResponse>();
      expect(savedBody.validation).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "deposit_balance_mismatch",
            severity: "error",
            path: "settings.depositPercent",
          }),
          expect.objectContaining({
            code: "paper_missing_size",
            severity: "warning",
          }),
        ]),
      );

      const blocked = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(blocked.statusCode).toBe(422);
      expect(blocked.json()).toMatchObject({
        code: "invalid_price_list",
        issues: expect.arrayContaining([
          expect.objectContaining({ code: "deposit_balance_mismatch", severity: "error" }),
        ]),
      });

      const fixed = structuredClone(base);
      // Warnings (unreviewed prices + missing size) do not block publishing.
      delete fixed.papers[0]!.prices.a4;
      const savedFixed = await test.app.inject({
        method: "PUT",
        url: "/v1/admin/pricing/draft",
        headers: jsonHeaders(admin.cookie),
        payload: { document: fixed },
      });
      expect(savedFixed.statusCode).toBe(200);
      expect(savedFixed.json<DraftResponse>().draft.version).toBe(2);
      const published = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(published.statusCode).toBe(200);
      expect(published.json<PublishResponse>().version.version).toBe(2);

      const savedDraft = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing/draft",
        headers: { cookie: admin.cookie },
      });
      expect(savedDraft.json()).toEqual({ draft: null, document: null, validation: [] });
    } finally {
      await test.close();
    }
  });
});

describe("admin pricing CSV and bank accounts", () => {
  it("round-trips paper CSV through draft import with validation and audit", async () => {
    const test = await createTestApp();
    try {
      const admin = await adminCookie(test);
      const exported = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing/export.csv",
        headers: { cookie: admin.cookie },
      });
      expect(exported.statusCode).toBe(200);
      expect(exported.headers["content-type"]).toContain("text/csv");
      expect(exported.headers["content-disposition"]).toContain("price-list-v1-published.csv");
      const csv = exported.body;
      expect(csv).toContain(
        "paper_key,paper_name,gsm,sort_order,active,size_key,sheet_minor,spread_minor",
      );
      expect(csv).toContain("glossy,Glossy 170 gsm,170,20,true,a4,2000,4000");

      const overview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      const activeId = overview.json<Overview>().active!.id;
      const exportedVersion = await test.app.inject({
        method: "GET",
        url: `/v1/admin/pricing/export.csv?versionId=${activeId}`,
        headers: { cookie: admin.cookie },
      });
      expect(exportedVersion.statusCode).toBe(200);
      expect(exportedVersion.headers["content-disposition"]).toContain("price-list-v1.csv");

      const updatedCsv = csv.replace(
        "glossy,Glossy 170 gsm,170,20,true,a4,2000,4000",
        "glossy,Glossy 170 gsm,170,20,true,a4,2300,4600",
      );
      const imported = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/import.csv",
        headers: jsonHeaders(admin.cookie),
        payload: { csv: updatedCsv, changeSummary: "CSV glossy update" },
      });
      expect(imported.statusCode).toBe(200);
      const importedBody = imported.json<DraftResponse>();
      expect(importedBody.draft).toMatchObject({
        version: 2,
        status: "draft",
        changeSummary: "CSV glossy update",
      });
      expect(priceAt(importedBody.document, "glossy", "a4")).toEqual({
        sheetMinor: 2300,
        spreadMinor: 4600,
      });
      expect(importedBody.document.papers).toHaveLength(4);

      const exportedDraft = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing/export.csv",
        headers: { cookie: admin.cookie },
      });
      expect(exportedDraft.headers["content-disposition"]).toContain("price-list-v2-draft.csv");
      expect(exportedDraft.body).toContain("glossy,Glossy 170 gsm,170,20,true,a4,2300,4600");

      const invalidHeader = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/import.csv",
        headers: jsonHeaders(admin.cookie),
        payload: { csv: "not,a,valid,header\n" },
      });
      expect(invalidHeader.statusCode).toBe(422);
      expect(invalidHeader.json()).toMatchObject({
        code: "csv_invalid",
        issues: [expect.objectContaining({ code: "csv_header_invalid" })],
      });

      const badRow = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/import.csv",
        headers: jsonHeaders(admin.cookie),
        payload: {
          csv: `${csv.trim()}\nbadrow,Paper,170,10,true,a4,-5,`,
        },
      });
      expect(badRow.statusCode).toBe(422);
      expect(badRow.json()).toMatchObject({
        code: "csv_invalid",
        issues: [
          expect.objectContaining({
            code: "csv_sheet_minor_invalid",
            path: "csv.row.62.sheet_minor",
          }),
        ],
      });

      const finalOverview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      expect(finalOverview.json<Overview>().audit.map((entry) => entry.action)).toContain(
        "pricing.csv.import",
      );
    } finally {
      await test.close();
    }
  });

  it("creates, edits, deactivates and deletes payment bank accounts with audit and public visibility", async () => {
    const test = await createTestApp();
    try {
      const admin = await adminCookie(test);
      const designer = await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
      });

      const deniedList = await test.app.inject({
        method: "GET",
        url: "/v1/admin/payment/bank-accounts",
        headers: { cookie: designer.cookie },
      });
      expect(deniedList.statusCode).toBe(403);

      const list = await test.app.inject({
        method: "GET",
        url: "/v1/admin/payment/bank-accounts",
        headers: { cookie: admin.cookie },
      });
      expect(list.statusCode).toBe(200);
      const listed = list.json<{ items: BankAccount[] }>().items;
      expect(listed).toHaveLength(2);
      expect(listed[0]?.createdAt).toEqual(expect.any(String));

      const invalid = await test.app.inject({
        method: "POST",
        url: "/v1/admin/payment/bank-accounts",
        headers: jsonHeaders(admin.cookie),
        payload: { bankName: "Missing account number" },
      });
      expect(invalid.statusCode).toBe(400);

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/payment/bank-accounts",
        headers: jsonHeaders(admin.cookie),
        payload: {
          bankName: "Awash Bank (test)",
          accountName: "Luma Test Account",
          accountNumber: "1234567890",
          branch: "Piassa",
          instructions: "Use reference LUMA-TEST",
          sortOrder: 5,
        },
      });
      expect(created.statusCode).toBe(201);
      const account = created.json<BankAccount>();
      expect(account).toMatchObject({
        bankName: "Awash Bank (test)",
        accountName: "Luma Test Account",
        accountNumber: "1234567890",
        branch: "Piassa",
        instructions: "Use reference LUMA-TEST",
        active: true,
        sortOrder: 5,
      });
      expect(account.createdAt).toEqual(expect.any(String));

      const publicAfterCreate = await test.app.inject({ method: "GET", url: "/v1/pricing/active" });
      const publicAccounts = publicAfterCreate.json<PublicActive>().bankAccounts;
      expect(publicAccounts).toHaveLength(3);
      expect(publicAccounts[0]?.id).toBe(account.id);
      expect(publicAccounts[0]?.createdAt).toBeUndefined();

      const patched = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/payment/bank-accounts/${account.id}`,
        headers: jsonHeaders(admin.cookie),
        payload: { accountName: "Luma Test Account Updated", active: false },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json<BankAccount>()).toMatchObject({
        accountName: "Luma Test Account Updated",
        active: false,
      });

      const publicAfterDisable = await test.app.inject({
        method: "GET",
        url: "/v1/pricing/active",
      });
      expect(
        publicAfterDisable.json<PublicActive>().bankAccounts.map((entry) => entry.id),
      ).not.toContain(account.id);

      const emptyPatch = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/payment/bank-accounts/${account.id}`,
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(emptyPatch.statusCode).toBe(400);

      const missingPatch = await test.app.inject({
        method: "PATCH",
        url: "/v1/admin/payment/bank-accounts/01890000-0000-7000-8000-000000000001",
        headers: jsonHeaders(admin.cookie),
        payload: { active: true },
      });
      expect(missingPatch.statusCode).toBe(404);

      const removed = await test.app.inject({
        method: "DELETE",
        url: `/v1/admin/payment/bank-accounts/${account.id}`,
        headers: { cookie: admin.cookie },
      });
      expect(removed.statusCode).toBe(200);
      expect(removed.json()).toEqual({ deleted: true });
      const removedAgain = await test.app.inject({
        method: "DELETE",
        url: `/v1/admin/payment/bank-accounts/${account.id}`,
        headers: { cookie: admin.cookie },
      });
      expect(removedAgain.json()).toEqual({ deleted: false });

      const overview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      expect(overview.json<Overview>().audit.map((entry) => entry.action)).toEqual(
        expect.arrayContaining([
          "payment.bank_account.create",
          "payment.bank_account.update",
          "payment.bank_account.delete",
        ]),
      );
    } finally {
      await test.close();
    }
  });
});

describe("pricing permissions and security", () => {
  it("redacts pricing from ungranted designers and grants read-only visibility to granted designers", async () => {
    const test = await createTestApp();
    try {
      const admin = await adminCookie(test);
      const designer = await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
        email: "designer@luma.test",
      });
      await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
        email: "second-designer@luma.test",
      });
      const customer = await signInUser(test.database, {
        role: "customer",
        email: "customer@luma.test",
      });

      const customerOverview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: customer.cookie },
      });
      expect(customerOverview.statusCode).toBe(403);

      const redacted = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: designer.cookie },
      });
      expect(redacted.statusCode).toBe(200);
      expect(redacted.json<Overview>()).toMatchObject({
        access: { role: "designer", canViewPrices: false, canEdit: false },
        active: null,
        draft: null,
        activeDocument: null,
        draftDocument: null,
        validation: { active: [], draft: [] },
        versions: [],
        designers: [],
        bankAccounts: [],
        grants: [],
        audit: [],
      });
      expect(redacted.json<Overview>().sizes.length).toBeGreaterThan(0);

      for (const [method, url] of [
        ["GET", "/v1/admin/pricing/draft"],
        ["GET", "/v1/admin/pricing/versions"],
        ["GET", "/v1/admin/pricing/export.csv"],
        ["GET", "/v1/admin/pricing/grants"],
        ["GET", "/v1/admin/payment/bank-accounts"],
      ] as const) {
        const response = await test.app.inject({
          method,
          url,
          headers: { cookie: designer.cookie },
        });
        expect(response.statusCode).toBe(403);
      }

      const deniedMutation = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(designer.cookie),
        payload: {},
      });
      expect(deniedMutation.statusCode).toBe(403);

      const grantsBefore = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing/grants",
        headers: { cookie: admin.cookie },
      });
      expect(grantsBefore.statusCode).toBe(200);
      expect(grantsBefore.json<{ items: Grant[] }>().items).toEqual([]);

      const notDesigner = await test.app.inject({
        method: "PUT",
        url: `/v1/admin/pricing/grants/${customer.userId}`,
        headers: jsonHeaders(admin.cookie),
        payload: { canViewPrices: true },
      });
      expect(notDesigner.statusCode).toBe(400);

      const missingUser = await test.app.inject({
        method: "PUT",
        url: "/v1/admin/pricing/grants/01890000-0000-7000-8000-000000000002",
        headers: jsonHeaders(admin.cookie),
        payload: { canViewPrices: true },
      });
      expect(missingUser.statusCode).toBe(404);

      const granted = await test.app.inject({
        method: "PUT",
        url: `/v1/admin/pricing/grants/${designer.userId}`,
        headers: jsonHeaders(admin.cookie),
        payload: { canViewPrices: true },
      });
      expect(granted.statusCode).toBe(200);
      expect(granted.json<Grant>()).toMatchObject({
        userId: designer.userId,
        email: "designer@luma.test",
        canViewPrices: true,
        grantedBy: admin.userId,
      });

      const viewed = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: designer.cookie },
      });
      expect(viewed.statusCode).toBe(200);
      const viewedBody = viewed.json<Overview>();
      expect(viewedBody.access).toEqual({
        role: "designer",
        canViewPrices: true,
        canEdit: false,
      });
      expect(viewedBody.active?.version).toBe(1);
      expect(viewedBody.activeDocument).not.toBeNull();
      expect(viewedBody.versions).toHaveLength(1);
      expect(viewedBody.validation.active.length).toBeGreaterThan(0);
      expect(viewedBody.designers).toEqual([]);
      expect(viewedBody.bankAccounts).toEqual([]);
      expect(viewedBody.grants).toEqual([]);
      expect(viewedBody.audit).toEqual([]);

      // Granted designers can read versions, draft, diff and CSV.
      const activeId = viewedBody.active!.id;
      for (const url of [
        "/v1/admin/pricing/draft",
        "/v1/admin/pricing/versions",
        `/v1/admin/pricing/versions/${activeId}`,
        `/v1/admin/pricing/diff?from=${activeId}&to=${activeId}`,
        "/v1/admin/pricing/export.csv",
      ]) {
        const response = await test.app.inject({
          method: "GET",
          url,
          headers: { cookie: designer.cookie },
        });
        expect(response.statusCode).toBe(200);
      }

      for (const url of ["/v1/admin/pricing/grants", "/v1/admin/payment/bank-accounts"]) {
        const response = await test.app.inject({
          method: "GET",
          url,
          headers: { cookie: designer.cookie },
        });
        expect(response.statusCode).toBe(403);
      }

      const designerSave = await test.app.inject({
        method: "PUT",
        url: "/v1/admin/pricing/draft",
        headers: jsonHeaders(designer.cookie),
        payload: {
          document: viewedBody.activeDocument,
        },
      });
      expect(designerSave.statusCode).toBe(403);
      const designerPublish = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(designer.cookie),
        payload: {},
      });
      expect(designerPublish.statusCode).toBe(403);
      const designerImport = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/import.csv",
        headers: jsonHeaders(designer.cookie),
        payload: { csv: "x" },
      });
      expect(designerImport.statusCode).toBe(403);
      const designerBank = await test.app.inject({
        method: "POST",
        url: "/v1/admin/payment/bank-accounts",
        headers: jsonHeaders(designer.cookie),
        payload: {
          bankName: "x",
          accountName: "x",
          accountNumber: "x",
        },
      });
      expect(designerBank.statusCode).toBe(403);

      const adminOverview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      expect(adminOverview.json<Overview>().designers.map((entry) => entry.email)).toEqual(
        expect.arrayContaining(["designer@luma.test", "second-designer@luma.test"]),
      );

      const revoked = await test.app.inject({
        method: "PUT",
        url: `/v1/admin/pricing/grants/${designer.userId}`,
        headers: jsonHeaders(admin.cookie),
        payload: { canViewPrices: false },
      });
      expect(revoked.statusCode).toBe(200);
      const redactedAgain = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: designer.cookie },
      });
      expect(redactedAgain.json<Overview>().access.canViewPrices).toBe(false);
      expect(redactedAgain.json<Overview>().activeDocument).toBeNull();

      const removed = await test.app.inject({
        method: "DELETE",
        url: `/v1/admin/pricing/grants/${designer.userId}`,
        headers: { cookie: admin.cookie },
      });
      expect(removed.statusCode).toBe(200);
      expect(removed.json()).toEqual({ removed: true });
      const removedAgain = await test.app.inject({
        method: "DELETE",
        url: `/v1/admin/pricing/grants/${designer.userId}`,
        headers: { cookie: admin.cookie },
      });
      expect(removedAgain.json()).toEqual({ removed: false });

      const finalOverview = await test.app.inject({
        method: "GET",
        url: "/v1/admin/pricing",
        headers: { cookie: admin.cookie },
      });
      expect(finalOverview.json<Overview>().audit.map((entry) => entry.action)).toEqual(
        expect.arrayContaining(["pricing.grant.update", "pricing.grant.delete"]),
      );
    } finally {
      await test.close();
    }
  });

  it("enforces 2FA step-up and same-origin on pricing and payment mutations", async () => {
    const test = await createTestApp();
    try {
      const noTwoFactor = await signInUser(test.database, {
        role: "admin",
        twoFactorEnabled: false,
      });
      const staleStepUp = await signInUser(test.database, {
        role: "admin",
        twoFactorEnabled: true,
        twoFactorVerifiedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });
      const admin = await adminCookie(test);

      const noTwoFactorResponse = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(noTwoFactor.cookie),
        payload: {},
      });
      expect(noTwoFactorResponse.statusCode).toBe(403);

      const staleResponse = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: jsonHeaders(staleStepUp.cookie),
        payload: {},
      });
      expect(staleResponse.statusCode).toBe(403);

      const crossSite = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: {
          cookie: admin.cookie,
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        payload: {},
      });
      expect(crossSite.statusCode).toBe(403);

      const crossSitePublish = await test.app.inject({
        method: "POST",
        url: "/v1/admin/pricing/publish",
        headers: {
          cookie: admin.cookie,
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        payload: {},
      });
      expect(crossSitePublish.statusCode).toBe(403);

      const publicQuote = await test.app.inject({
        method: "POST",
        url: "/v1/quotes",
        payload: {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
        },
      });
      expect(publicQuote.statusCode).toBe(422);
    } finally {
      await test.close();
    }
  });
});
