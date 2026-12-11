import { afterEach, describe, expect, it } from "vitest";

import { seedDatabase } from "./seed";
import {
  catalogGroups,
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

    expect(first).toEqual({ groups: 18, series: 14, templates: 31, settings: 7 });
    expect(second).toEqual(first);

    expect(await db.select().from(catalogGroups)).toHaveLength(18);
    expect(await db.select().from(series)).toHaveLength(14);
    expect(await db.select().from(templates)).toHaveLength(31);
    expect(await db.select().from(siteSettings)).toHaveLength(7);
    expect(await db.select().from(templateGroups)).not.toHaveLength(0);
    expect(await db.select().from(themes)).toHaveLength(3);
    const templateRows = await db.select().from(templates);
    expect(await db.select().from(templateVersions)).toHaveLength(
      templateRows.filter((entry) => !entry.isCustom).length,
    );
  });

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
