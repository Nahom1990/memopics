import { series, templateAssets, templates, templateVersions } from "@photobook/db/schema";
import { afterEach, describe, expect, it } from "vitest";

import { templatePreviewPhotoRefs } from "./lib/template-preview";
import { createTestApp, type TestApp } from "./test-helpers";

const apps: TestApp[] = [];

async function testApp() {
  const app = await createTestApp();
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("catalog API", () => {
  it("returns five parent groups with the eight gift recipients and five travel countries", async () => {
    const { app } = await testApp();
    const response = await app.inject({ method: "GET", url: "/v1/catalog/groups" });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.items).toHaveLength(5);
    expect(body.items.map((item: { slug: string }) => item.slug)).toEqual(
      expect.arrayContaining(["travel", "romance", "gifts", "family", "life-moments"]),
    );
    const gifts = body.items.find((item: { slug: string }) => item.slug === "gifts");
    expect(gifts.children).toHaveLength(8);
    expect(gifts.children.map((item: { slug: string }) => item.slug)).toEqual(
      expect.arrayContaining(["gifts-for-baby", "gifts-for-her", "gifts-for-bro"]),
    );
    const travel = body.items.find((item: { slug: string }) => item.slug === "travel");
    expect(travel.children).toHaveLength(5);
  });

  it("lists all 14 series including Custom with template counts", async () => {
    const { app } = await testApp();
    const response = await app.inject({ method: "GET", url: "/v1/catalog/series" });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.items).toHaveLength(14);
    const custom = body.items.find((item: { slug: string }) => item.slug === "custom");
    expect(custom).toMatchObject({ name: "Custom", templateCount: 2 });
  });

  it("paginates all 34 templates with a stable cursor", async () => {
    const { app } = await testApp();
    const first = await app.inject({ method: "GET", url: "/v1/catalog/templates" });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json();
    expect(firstBody.items).toHaveLength(24);
    expect(firstBody.total).toBe(34);
    expect(firstBody.nextCursor).toEqual(expect.any(String));

    const second = await app.inject({
      method: "GET",
      url: `/v1/catalog/templates?cursor=${encodeURIComponent(firstBody.nextCursor)}`,
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json();
    expect(secondBody.items).toHaveLength(10);
    expect(secondBody.nextCursor).toBeNull();

    const ids = new Set([
      ...firstBody.items.map((item: { id: string }) => item.id),
      ...secondBody.items.map((item: { id: string }) => item.id),
    ]);
    expect(ids.size).toBe(34);
  });

  it("filters by group, subgroup, series and search text", async () => {
    const { app } = await testApp();
    const travel = await app.inject({ method: "GET", url: "/v1/catalog/templates?group=travel" });
    expect(travel.json().total).toBe(14);

    const baby = await app.inject({
      method: "GET",
      url: "/v1/catalog/templates?group=gifts-for-baby",
    });
    expect(baby.json().total).toBe(2);
    expect(
      baby
        .json()
        .items.every((item: { groups: Array<{ slug: string }> }) =>
          item.groups.some((group) => group.slug === "gifts-for-baby"),
        ),
    ).toBe(true);

    const country = await app.inject({
      method: "GET",
      url: "/v1/catalog/templates?series=travel-by-country",
    });
    expect(country.json().total).toBe(6);

    const search = await app.inject({ method: "GET", url: "/v1/catalog/templates?q=italy" });
    expect(search.json().items).toHaveLength(1);
    expect(search.json().items[0]).toMatchObject({
      slug: "italy-in-pages",
      currency: "ETB",
      priceFromMinor: 249900,
    });
    expect(search.json().items[0].priceFormatted).toContain("ETB");
  });

  it("returns template detail, groups, and a problem-shaped 404", async () => {
    const { app } = await testApp();
    const detail = await app.inject({
      method: "GET",
      url: "/v1/catalog/templates/italy-in-pages",
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      slug: "italy-in-pages",
      series: { slug: "travel-by-country" },
      metadata: { country: "IT", countryName: "Italy" },
    });
    expect(detail.json().groups.map((group: { slug: string }) => group.slug)).toEqual(
      expect.arrayContaining(["travel", "travel-italy"]),
    );

    const missing = await app.inject({
      method: "GET",
      url: "/v1/catalog/templates/not-a-template",
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.headers["content-type"]).toContain("application/problem+json");
  });

  it("resolves preview photos only for assets placed in the published version", async () => {
    const { app, database } = await testApp();
    const [parent] = await database.db.select().from(series).limit(1);
    if (!parent) throw new Error("Missing series fixture.");
    const [sample] = await database.db
      .insert(templateAssets)
      .values({
        name: "Preview sample",
        kind: "sample_photo",
        url: "https://cdn.luma.test/sample.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 2048,
        licence: "Studio-owned",
      })
      .returning();
    const [detached] = await database.db
      .insert(templateAssets)
      .values({
        name: "Detached sample",
        kind: "sample_photo",
        url: "https://cdn.luma.test/detached.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 1024,
        licence: "Studio-owned",
      })
      .returning();
    if (!sample || !detached) throw new Error("Could not create asset fixtures.");
    const [template] = await database.db
      .insert(templates)
      .values({
        key: "preview-photos",
        slug: "preview-photos",
        seriesId: parent.id,
        name: "Preview photos",
        coverImageUrl: "/templates/custom-blank-classic.webp",
        priceFromMinor: 149900,
        status: "published",
      })
      .returning();
    if (!template) throw new Error("Could not create template fixture.");

    const document = {
      assets: {
        "placed-photo": { photoId: "placed-photo", templateAssetId: sample.id },
        "legacy-photo": { photoId: "legacy-photo", templateAssetId: sample.id },
        "detached-photo": { photoId: "detached-photo", templateAssetId: detached.id },
      },
      cover: {
        elements: [
          {
            id: "photo-1",
            type: "photo-frame",
            photoId: "placed-photo",
            templatePhotoSlot: { sampleAssetId: sample.id, samplePhotoId: null },
          },
          {
            id: "photo-2",
            type: "photo-frame",
            photoId: null,
            templatePhotoSlot: { sampleAssetId: sample.id, samplePhotoId: "legacy-photo" },
          },
        ],
      },
      spreads: [],
    };
    await database.db.insert(templateVersions).values({
      templateId: template.id,
      version: 1,
      status: "published",
      document,
      publishedAt: new Date("2026-12-11T10:00:00.000Z"),
    });

    expect(templatePreviewPhotoRefs(document)).toEqual([
      { photoId: "placed-photo", assetId: sample.id },
      { photoId: "legacy-photo", assetId: sample.id },
    ]);
    const response = await app.inject({
      method: "GET",
      url: "/v1/catalog/templates/preview-photos",
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().preview.photos).toEqual({
      "placed-photo": "https://cdn.luma.test/sample.jpg",
      "legacy-photo": "https://cdn.luma.test/sample.jpg",
    });
  });

  it("rejects malformed cursors and limits", async () => {
    const { app } = await testApp();
    const cursor = await app.inject({
      method: "GET",
      url: "/v1/catalog/templates?cursor=not-a-cursor",
    });
    expect(cursor.statusCode).toBe(400);

    const limit = await app.inject({ method: "GET", url: "/v1/catalog/templates?limit=100" });
    expect(limit.statusCode).toBe(400);
    expect(limit.json()).toMatchObject({ title: "Bad Request" });
  });
});
