import {
  basePageFingerprints,
  documentSchema,
  ensureTemplateOriginIds,
  templateVariantsSchema,
  validateTemplateSizeVariant,
} from "@photobook/document";
import { getProductRules } from "@photobook/projects";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { seedDatabase } from "./seed";
import {
  catalogGroups,
  priceListVersions,
  priceLists,
  pricingBankAccounts,
  series,
  templates,
  templateGroups,
  templateVersions,
  themes,
  siteSettings,
} from "./schema";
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

describe("seedDatabase", () => {
  it("loads the full catalog and site content idempotently", async () => {
    const { db } = await database();

    const first = await seedDatabase(db);
    const second = await seedDatabase(db);

    expect(first).toEqual({ groups: 18, series: 14, templates: 34, settings: 10 });
    expect(second).toEqual(first);

    expect(await db.select().from(catalogGroups)).toHaveLength(18);
    expect(await db.select().from(series)).toHaveLength(14);
    expect(await db.select().from(templates)).toHaveLength(34);
    expect(await db.select().from(siteSettings)).toHaveLength(11);
    expect(await db.select().from(templateGroups)).not.toHaveLength(0);
    expect(await db.select().from(themes)).toHaveLength(3);
    const templateRows = await db.select().from(templates);
    expect(await db.select().from(templateVersions)).toHaveLength(
      templateRows.filter((entry) => !entry.isCustom).length,
    );

    const priceListsRows = await db.select().from(priceLists);
    expect(priceListsRows).toHaveLength(1);
    expect(priceListsRows[0]?.key).toBe("default");
    expect(priceListsRows[0]?.activeVersionId).toBeTruthy();
    const pricingVersions = await db.select().from(priceListVersions);
    expect(pricingVersions).toHaveLength(1);
    expect(pricingVersions[0]).toMatchObject({
      version: 1,
      status: "published",
      priceListId: priceListsRows[0]!.id,
    });
    expect(pricingVersions[0]?.id).toBe(priceListsRows[0]?.activeVersionId);
    expect(pricingVersions[0]?.document.settings.pricesReviewed).toBe(false);
    expect(pricingVersions[0]?.document.papers).toHaveLength(4);
    const bankAccounts = await db.select().from(pricingBankAccounts);
    expect(bankAccounts).toHaveLength(2);
    expect(bankAccounts.every((account) => account.accountName.includes("EXAMPLE, replace"))).toBe(
      true,
    );
  }, 120_000);

  it("seeds complete starter size variants with reviewed landscape and square sizes, auto-adapted sizes off", async () => {
    const { db } = await database();
    await seedDatabase(db);

    const templateRows = await db.select().from(templates);
    expect(templateRows.every((row) => row.offerAutoAdaptedSizes === false)).toBe(true);

    const starters = templateRows.filter((row) => {
      const kind = (row.metadata as Record<string, unknown> | null)?.starterKind;
      return (
        row.status === "published" && (kind === "travel" || kind === "baby" || kind === "wedding")
      );
    });
    expect(starters.length).toBeGreaterThanOrEqual(3);

    const rules = getProductRules();
    for (const starter of starters) {
      const [version] = await db
        .select()
        .from(templateVersions)
        .where(
          and(
            eq(templateVersions.templateId, starter.id),
            eq(templateVersions.status, "published"),
          ),
        );
      if (!version) throw new Error(`Missing published version for ${starter.slug}.`);
      const baseDocument = ensureTemplateOriginIds(documentSchema.parse(version.document));
      const variants = templateVariantsSchema.parse(version.variants);
      expect(version.baseSizeId).toBe(baseDocument.product.size);
      expect(baseDocument.projectId).toBe(`template:${starter.id}`);

      const applicable = rules.sizes.filter(
        (size) =>
          size.enabled &&
          size.allowedBindings.includes(baseDocument.product.binding) &&
          size.key !== baseDocument.product.size,
      );
      expect(Object.keys(variants).sort()).toEqual(applicable.map((size) => size.key).sort());

      const baseFingerprints = basePageFingerprints(baseDocument);
      const reviewedSizes = new Set<string>([baseDocument.product.size]);
      for (const [sizeKey, variant] of Object.entries(variants)) {
        expect(variant.sizeKey).toBe(sizeKey);
        expect(["auto", "reviewed", "custom", "unavailable"]).toContain(variant.status);
        expect(variant.document.product.size).toBe(sizeKey);
        expect(variant.document.projectId).toBe(`template:${starter.id}`);
        expect(
          validateTemplateSizeVariant(variant, starter.id).filter(
            (issue) =>
              issue.code === "variant-template-mismatch" || issue.code === "variant-size-mismatch",
          ),
        ).toHaveLength(0);
        expect(Object.keys(variant.pages).sort()).toEqual([...baseFingerprints.keys()].sort());
        for (const [pageKey, meta] of Object.entries(variant.pages)) {
          expect(meta.sourcePageKey).toBe(pageKey);
          expect(["auto", "locked"]).toContain(meta.adaptation);
          expect(meta.issueCount).toBeGreaterThanOrEqual(0);
          expect(meta.baseFingerprint).toBe(baseFingerprints.get(pageKey));
        }
        if (variant.status === "reviewed") reviewedSizes.add(sizeKey);
      }

      expect(reviewedSizes.size).toBeGreaterThanOrEqual(4);
      const reviewedOrientations = new Set(
        [...reviewedSizes].map(
          (sizeKey) => rules.sizes.find((size) => size.key === sizeKey)?.orientation,
        ),
      );
      expect(reviewedOrientations.has("landscape")).toBe(true);
      expect(reviewedOrientations.has("square")).toBe(true);
    }
  }, 120_000);

  it("keeps country filters data-driven", async () => {
    const { db } = await database();
    await seedDatabase(db);

    const groups = await db.select().from(catalogGroups);
    const countries = groups.filter((group) => group.parentId !== null);
    expect(countries.map((group) => group.slug)).toEqual(
      expect.arrayContaining(["travel-italy", "travel-france", "travel-spain"]),
    );

    const travelSeries = await db.select().from(series);
    expect(travelSeries.find((entry) => entry.slug === "travel-by-country")?.name).toBe(
      "Travel by Country",
    );
  });

  it("keeps every series at two or more templates and every price in ETB minor units", async () => {
    const { db } = await database();
    await seedDatabase(db);

    const rows = await db.select().from(templates);
    const bySeries = new Map<string, number>();
    for (const row of rows) {
      bySeries.set(row.seriesId, (bySeries.get(row.seriesId) ?? 0) + 1);
      expect(row.currency.trim()).toBe("ETB");
      expect(Number.isSafeInteger(row.priceFromMinor)).toBe(true);
      expect(row.priceFromMinor).toBeGreaterThan(0);
    }
    expect([...bySeries.values()].every((count) => count >= 2)).toBe(true);
  });
});
