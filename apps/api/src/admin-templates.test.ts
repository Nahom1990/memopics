import { series, templates } from "@photobook/db/schema";
import { describe, expect, it } from "vitest";

import { createTestApp, signInUser } from "./test-helpers";

const origin = "http://localhost:3000";

function jsonHeaders(cookie: string) {
  return { cookie, origin, "content-type": "application/json" };
}

function documentText(document: Record<string, unknown>): string {
  const cover = document.cover as { elements?: Array<{ content?: string }> } | undefined;
  return (cover?.elements ?? []).map((element) => element.content ?? "").join(" ");
}

describe("admin template versions", () => {
  it("allows designer drafts but reserves publishing and rollback for admins", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const designer = await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
      });
      const customer = await signInUser(test.database, { role: "customer" });

      const forbidden = await test.app.inject({
        method: "GET",
        url: "/v1/admin/templates",
        headers: { cookie: customer.cookie },
      });
      expect(forbidden.statusCode).toBe(403);

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(designer.cookie),
        payload: {
          name: "Hillside stories",
          slug: "hillside-stories",
          seriesSlug: "custom",
          priceFromMinor: 149900,
          config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const detail = created.json<{
        id: string;
        draft: { version: number; document: Record<string, unknown> };
        published: null;
      }>();
      expect(detail.draft.version).toBe(1);
      expect(detail.published).toBeNull();

      const designerVisibility = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${detail.id}`,
        headers: jsonHeaders(designer.cookie),
        payload: { groupIds: [crypto.randomUUID()] },
      });
      expect(designerVisibility.statusCode).toBe(403);

      const prematureVisibility = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${detail.id}`,
        headers: jsonHeaders(admin.cookie),
        payload: { status: "published" },
      });
      expect(prematureVisibility.statusCode).toBe(409);

      const draft = structuredClone(detail.draft.document);
      const cover = draft.cover as { elements: Array<Record<string, unknown>> };
      const title = cover.elements.find(
        (element) => element.templateSlot === "text" && element.content === "{{title}}",
      );
      expect(title).toBeDefined();
      title!.content = "{{title}} — hills";

      const saved = await test.app.inject({
        method: "PUT",
        url: `/v1/admin/templates/${detail.id}/draft`,
        headers: jsonHeaders(designer.cookie),
        payload: { document: draft },
      });
      expect(saved.statusCode).toBe(200);

      const denied = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${detail.id}/publish`,
        headers: jsonHeaders(designer.cookie),
        payload: { acknowledgeWarnings: true },
      });
      expect(denied.statusCode).toBe(403);

      const published = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${detail.id}/publish`,
        headers: jsonHeaders(admin.cookie),
        payload: { acknowledgeWarnings: true, changeSummary: "First edition" },
      });
      expect(published.statusCode).toBe(200);
      const publishedBody = published.json<{
        published: { version: number; status: string };
        warnings: unknown[];
      }>();
      expect(publishedBody.published.version).toBe(1);
      expect(publishedBody.published.status).toBe("published");

      const catalog = await test.app.inject({
        method: "GET",
        url: "/v1/catalog/templates/hillside-stories",
      });
      expect(catalog.statusCode).toBe(200);
      expect(catalog.json().preview.version).toBe(1);
      expect(documentText(catalog.json().preview.document as Record<string, unknown>)).toContain(
        "{{title}} — hills",
      );

      const rollback = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${detail.id}/rollback`,
        headers: jsonHeaders(admin.cookie),
        payload: { version: 1, changeSummary: "Restore first edition" },
      });
      expect(rollback.statusCode).toBe(200);
      expect(rollback.json().published.version).toBe(2);

      const versions = await test.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${detail.id}`,
        headers: { cookie: designer.cookie },
      });
      expect(versions.statusCode).toBe(200);
      expect(versions.json().versions.map((entry: { version: number }) => entry.version)).toEqual([
        2, 1,
      ]);
      expect(versions.json().versions[0].diff.fromVersion).toBe(1);
      expect(versions.json().versions[1].diff.spreadsAdded).toBeGreaterThan(0);

      const designerUnpublish = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${detail.id}/unpublish`,
        headers: jsonHeaders(designer.cookie),
        payload: { reason: "Designer cannot hide this" },
      });
      expect(designerUnpublish.statusCode).toBe(403);

      const unpublish = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${detail.id}/unpublish`,
        headers: jsonHeaders(admin.cookie),
        payload: { reason: "Seasonal pause" },
      });
      expect(unpublish.statusCode).toBe(200);
      expect(unpublish.json().status).toBe("unpublished");
      const hidden = await test.app.inject({
        method: "GET",
        url: "/v1/catalog/templates/hillside-stories",
      });
      expect(hidden.statusCode).toBe(404);

      const archived = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${detail.id}/archive`,
        headers: jsonHeaders(admin.cookie),
        payload: { reason: "Retired" },
      });
      expect(archived.statusCode).toBe(200);
      expect(archived.json().status).toBe("archived");

      const restored = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${detail.id}/restore`,
        headers: jsonHeaders(admin.cookie),
        payload: {},
      });
      expect(restored.statusCode).toBe(200);
      expect(["unpublished", "published"]).toContain(restored.json().status);

      const paginated = await test.app.inject({
        method: "GET",
        url: "/v1/admin/templates?limit=1&cursor=0",
        headers: { cookie: admin.cookie },
      });
      expect(paginated.statusCode).toBe(200);
      expect(paginated.json().items).toHaveLength(1);
      expect(typeof paginated.json().nextCursor).toBe("string");
    } finally {
      await test.close();
    }
  });

  it("pages a 500-template catalog within the admin performance budget", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const [firstSeries] = await test.database.db.select().from(series).limit(1);
      expect(firstSeries).toBeDefined();
      await test.database.db.insert(templates).values(
        Array.from({ length: 500 }, (_, index) => ({
          key: `perf-${index}`,
          slug: `perf-template-${index}`,
          seriesId: firstSeries!.id,
          name: `Performance template ${index}`,
          coverImageUrl: "/templates/custom-blank-classic.webp",
          priceFromMinor: 149900,
          status: "published" as const,
          sortOrder: index,
        })),
      );

      const started = performance.now();
      const page = await test.app.inject({
        method: "GET",
        url: "/v1/admin/templates?limit=24&cursor=0&sort=name",
        headers: { cookie: admin.cookie },
      });
      const elapsed = performance.now() - started;
      expect(page.statusCode).toBe(200);
      expect(page.json().items).toHaveLength(24);
      expect(typeof page.json().nextCursor).toBe("string");
      expect(elapsed).toBeLessThan(2_000);
    } finally {
      await test.close();
    }
  });

  it("applies the published template version when a project starts", async () => {
    const test = await createTestApp();
    try {
      const customer = await signInUser(test.database, { role: "customer" });
      const response = await test.app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: { cookie: customer.cookie, "idempotency-key": crypto.randomUUID() },
        payload: {
          templateSlug: "a-year-in-my-life-everyday",
          title: "Our year",
          config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
        },
      });
      expect(response.statusCode).toBe(201);
      const projectId = response.json<{ id: string }>().id;

      const loaded = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${projectId}/document`,
        headers: { cookie: customer.cookie },
      });
      expect(loaded.statusCode).toBe(200);
      const body = loaded.json<{
        document: {
          projectId: string;
          template?: { name: string; version: number };
          cover: { elements: Array<{ content?: string }> };
        };
      }>();
      expect(body.document.projectId).toBe(projectId);
      expect(body.document.template?.version).toBe(1);
      expect(body.document.cover.elements.some((element) => element.content === "Our year")).toBe(
        true,
      );
    } finally {
      await test.close();
    }
  });

  it("requires licences for assets and audits staff project access", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const designer = await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
      });
      const customer = await signInUser(test.database, { role: "customer" });

      const unsafeUrl = await test.app.inject({
        method: "POST",
        url: "/v1/admin/assets",
        headers: jsonHeaders(designer.cookie),
        payload: {
          name: "Paper texture",
          kind: "background",
          url: "javascript:alert(1)",
          mimeType: "image/webp",
          licence: "Studio-owned",
        },
      });
      expect(unsafeUrl.statusCode).toBe(400);

      const missingLicence = await test.app.inject({
        method: "POST",
        url: "/v1/admin/assets",
        headers: jsonHeaders(designer.cookie),
        payload: {
          name: "Paper texture",
          kind: "background",
          url: "https://cdn.example.com/paper.webp",
          mimeType: "image/webp",
          licence: " ",
        },
      });
      expect(missingLicence.statusCode).toBe(400);

      const asset = await test.app.inject({
        method: "POST",
        url: "/v1/admin/assets",
        headers: jsonHeaders(designer.cookie),
        payload: {
          name: "Paper texture",
          kind: "background",
          url: "https://cdn.example.com/paper.webp",
          mimeType: "image/webp",
          licence: "Studio-owned",
          attribution: "Luma studio",
          tags: ["paper", "warm"],
        },
      });
      expect(asset.statusCode).toBe(201);
      expect(asset.json().licence).toBe("Studio-owned");
      const assetId = asset.json<{ id: string }>().id;

      const internalAsset = await test.app.inject({
        method: "POST",
        url: "/v1/admin/assets",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Internal reference",
          kind: "sample_photo",
          url: "https://cdn.example.com/internal.webp",
          mimeType: "image/webp",
          licence: "Studio-owned",
          publicUse: false,
        },
      });
      expect(internalAsset.statusCode).toBe(201);
      const internalAssetId = internalAsset.json<{ id: string }>().id;

      const project = await test.app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: { cookie: customer.cookie, "idempotency-key": crypto.randomUUID() },
        payload: {
          templateSlug: "custom-blank-classic",
          title: "Customer book",
          config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
        },
      });
      expect(project.statusCode).toBe(201);
      const projectId = project.json<{ id: string }>().id;

      const customerDenied = await test.app.inject({
        method: "GET",
        url: "/v1/admin/projects",
        headers: { cookie: customer.cookie },
      });
      expect(customerDenied.statusCode).toBe(403);

      const list = await test.app.inject({
        method: "GET",
        url: "/v1/admin/projects",
        headers: { cookie: designer.cookie },
      });
      expect(list.statusCode).toBe(200);
      expect(list.json().items.some((entry: { id: string }) => entry.id === projectId)).toBe(true);

      const access = await test.app.inject({
        method: "POST",
        url: `/v1/admin/projects/${projectId}/access`,
        headers: { cookie: designer.cookie, origin },
      });
      expect(access.statusCode).toBe(200);
      expect(access.json().editorUrl).toBe(`/projects/${projectId}/editor`);

      const audit = await test.app.inject({
        method: "GET",
        url: "/v1/admin/audit?action=project.staff_access",
        headers: { cookie: admin.cookie },
      });
      expect(audit.statusCode).toBe(200);
      expect(audit.json().items[0].entityId).toBe(projectId);

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Licence gate",
          slug: "licence-gate",
          seriesSlug: "custom",
          config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
          assetIds: [internalAssetId, assetId],
        },
      });
      expect(created.statusCode).toBe(201);
      const templateId = created.json<{ id: string }>().id;

      const blocked = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${templateId}/publish`,
        headers: jsonHeaders(admin.cookie),
        payload: { acknowledgeWarnings: true },
      });
      expect(blocked.statusCode).toBe(400);
      expect(blocked.json().detail).toContain("licence");

      const overrideWithoutReason = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${templateId}/publish`,
        headers: jsonHeaders(admin.cookie),
        payload: { acknowledgeWarnings: true, allowUnlicensed: true },
      });
      expect(overrideWithoutReason.statusCode).toBe(400);

      const overridden = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${templateId}/publish`,
        headers: jsonHeaders(admin.cookie),
        payload: {
          acknowledgeWarnings: true,
          allowUnlicensed: true,
          overrideReason: "Approved by legal for internal review.",
        },
      });
      expect(overridden.statusCode).toBe(200);

      const overrideAudit = await test.app.inject({
        method: "GET",
        url: "/v1/admin/audit?action=template.publish",
        headers: { cookie: admin.cookie },
      });
      expect(overrideAudit.statusCode).toBe(200);
      expect(
        overrideAudit
          .json()
          .items.some(
            (entry: { entityId: string; metadata?: { licenceOverride?: boolean } }) =>
              entry.entityId === templateId && entry.metadata?.licenceOverride === true,
          ),
      ).toBe(true);
    } finally {
      await test.close();
    }
  });
});
