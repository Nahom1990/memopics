import { describe, expect, it } from "vitest";

import { diffPriceLists } from "./diff";
import { placeholderPriceList } from "./seed";

describe("diffPriceLists", () => {
  it("returns no entries for identical documents", () => {
    const list = placeholderPriceList();
    expect(diffPriceLists(list, structuredClone(list))).toEqual([]);
  });

  it("diffs changed, added and removed keyed entries and scalar settings", () => {
    const before = placeholderPriceList(["a4"]);
    const after = structuredClone(before);
    after.papers[0]!.prices.a4!.sheetMinor += 100;
    after.papers.push({
      key: "cotton",
      name: "Cotton rag",
      gsm: 300,
      active: true,
      sortOrder: 99,
      prices: { a4: { sheetMinor: 5000, spreadMinor: null } },
    });
    after.bindings = after.bindings.filter((entry) => entry.key !== "wire-o");
    after.settings.pricesReviewed = true;
    after.extras[0]!.name = "New ribbon name";
    after.extras[0]!.description = "new description";

    const entries = diffPriceLists(before, after);
    expect(entries).toEqual(
      expect.arrayContaining([
        {
          path: "papers.matte.prices.a4.sheetMinor",
          kind: "changed",
          before: 1800,
          after: 1900,
        },
        {
          path: "papers.cotton",
          kind: "added",
          after: expect.objectContaining({ key: "cotton" }),
        },
        {
          path: "bindings.wire-o",
          kind: "removed",
          before: expect.objectContaining({ key: "wire-o" }),
        },
        { path: "settings.pricesReviewed", kind: "changed", before: false, after: true },
      ]),
    );
    expect(entries.some((entry) => entry.path === "extras.ribbon.name")).toBe(true);
    expect(entries.some((entry) => entry.path === "extras.ribbon.description")).toBe(true);
  });

  it("treats arrays without string keys as replaced arrays and non-keyed arrays deeply", () => {
    const before = placeholderPriceList(["a4"]);
    const after = structuredClone(before);
    const original = before.bindings[0]!;
    const modified = { ...original, extra: "new" } as unknown as (typeof after.bindings)[number];
    after.bindings = [modified];

    const added = diffPriceLists(before, after);
    expect(added).toEqual(
      expect.arrayContaining([
        { path: "bindings.wire-o", kind: "removed", before: expect.any(Object) },
        { path: "bindings.layflat-standard", kind: "removed", before: expect.any(Object) },
      ]),
    );

    const recordBefore = { items: [1, 2], meta: { a: 1 } } as unknown as typeof before;
    const recordAfter = { items: [1, 3], meta: { a: 1 } } as unknown as typeof before;
    const scalar = diffPriceLists(recordBefore, recordAfter);
    expect(scalar).toEqual([{ path: "items", kind: "changed", before: [1, 2], after: [1, 3] }]);
  });

  it("reports root replacements and differing array records", () => {
    const before = placeholderPriceList(["a4"]);
    const after = structuredClone(before);
    const changed = diffPriceLists(before, after as unknown as { foo: number } as never);
    expect(changed).toEqual([]);

    const removed = diffPriceLists(
      { settings: { currency: "ETB" } } as unknown as typeof before,
      { settings: { locale: "en-ET" } } as unknown as typeof before,
    );
    expect(removed).toEqual([
      { path: "settings.currency", kind: "removed", before: "ETB" },
      { path: "settings.locale", kind: "added", after: "en-ET" },
    ]);

    const rootScalar = diffPriceLists(
      "before" as unknown as typeof before,
      "after" as unknown as typeof before,
    );
    expect(rootScalar).toEqual([{ path: "$", kind: "changed", before: "before", after: "after" }]);
    const addedRoot = diffPriceLists(
      undefined as unknown as typeof before,
      null as unknown as typeof before,
    );
    expect(addedRoot).toEqual([{ path: "$", kind: "added", after: null }]);
    const removedRoot = diffPriceLists(
      null as unknown as typeof before,
      undefined as unknown as typeof before,
    );
    expect(removedRoot).toEqual([{ path: "$", kind: "removed", before: null }]);
  });
});
