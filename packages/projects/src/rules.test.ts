import { beforeEach, describe, expect, it } from "vitest";

import { seedProductRules } from "./seed-catalog";
import {
  coverWrapMm,
  defaultProductConfig,
  getBinding,
  getProductRules,
  productConfigSchema,
  resetProductRules as resetActiveRules,
  validateProductConfig,
} from "./rules";

describe("product rules catalog", () => {
  beforeEach(() => resetActiveRules());

  it("resolves template hints into a valid default", () => {
    const config = defaultProductConfig(
      {
        sizes: ["20 × 20 cm", "A4 portrait"],
        bindings: ["Lay-flat", "Hardcover"],
      },
      seedProductRules,
    );
    expect(config).toMatchObject({ size: "20x20", binding: "layflat", cover: "softcover" });
    expect(validateProductConfig(config, seedProductRules)).toEqual([]);
  });

  it("preserves existing size ids and includes all requested sizes", () => {
    const keys = seedProductRules.sizes.map((size) => size.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "20x20",
        "8x10",
        "a5",
        "a4",
        "15x25",
        "20x28",
        "27x27",
        "28x20",
        "25x15",
        "a5-landscape",
        "a4-landscape",
        "a3-landscape",
        "a3",
        "40x40",
      ]),
    );
    expect(seedProductRules.sizes.find((size) => size.key === "8x10")).toMatchObject({
      trimWidthMm: 203.2,
      trimHeightMm: 254,
      label: "8 × 10 in",
    });
  });

  it("rejects a size the binding does not offer", () => {
    const issues = validateProductConfig(
      { size: "a4", binding: "wireo", cover: "softcover", pageCount: 24 },
      seedProductRules,
    );
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "size", code: "size_not_available" }),
      ]),
    );
  });

  it("rejects an incompatible cover and explains it", () => {
    const issues = validateProductConfig(
      { size: "a4", binding: "layflat", cover: "linen", pageCount: 24 },
      seedProductRules,
    );
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "cover", code: "cover_not_available" }),
      ]),
    );
  });

  it("enforces enabled, size-specific min/max pages and page steps", () => {
    const disabledRules = structuredClone(seedProductRules);
    disabledRules.sizes.find((size) => size.key === "a5")!.enabled = false;
    expect(
      validateProductConfig(
        { size: "a5", binding: "hardcover", cover: "photo-wrap", pageCount: 20 },
        disabledRules,
      ).some((issue) => issue.code === "size_disabled"),
    ).toBe(true);

    const tooFew = validateProductConfig(
      { size: "a5", binding: "hardcover", cover: "photo-wrap", pageCount: 20 },
      seedProductRules,
    );
    expect(tooFew.some((issue) => issue.code === "below_min_pages")).toBe(true);

    const odd = validateProductConfig(
      { size: "a5", binding: "hardcover", cover: "photo-wrap", pageCount: 25 },
      seedProductRules,
    );
    expect(odd.some((issue) => issue.code === "page_step")).toBe(true);
  });

  it("uses one configured spine width per binding and removes the wire-o spine", () => {
    expect(
      coverWrapMm({ size: "a5", binding: "hardcover", pageCount: 24 }, seedProductRules),
    ).toMatchObject({ spineMm: 10, turnInMm: 18 });
    expect(
      coverWrapMm({ size: "a5", binding: "layflat", pageCount: 80 }, seedProductRules).spineMm,
    ).toBe(10);
    expect(
      coverWrapMm({ size: "a5", binding: "wireo", pageCount: 80 }, seedProductRules).spineMm,
    ).toBe(0);
    expect(getBinding("wireo", seedProductRules).spineWidthMm).toBe(0);
    const wrap = coverWrapMm(
      { size: "20x20", binding: "hardcover", pageCount: 24 },
      seedProductRules,
    );
    expect(wrap.widthMm).toBe(452);
    expect(wrap.heightMm).toBe(242);
  });

  it("rejects malformed configs at the schema boundary", () => {
    expect(productConfigSchema.safeParse({ size: "a3", binding: "layflat" }).success).toBe(false);
    expect(
      productConfigSchema.safeParse({
        size: "",
        binding: "layflat",
        cover: "softcover",
        pageCount: 24,
      }).success,
    ).toBe(false);
  });
});

describe("runtime print settings", () => {
  beforeEach(() => resetActiveRules());

  it("applies configured spine widths and restores defaults", async () => {
    const { applyPrintSettings, resetPrintSettings } = await import("./print-settings");
    try {
      expect(
        applyPrintSettings({
          bindings: { hardcover: 14, layflat: 12, wireo: 9 },
          minSpineTextWidthMm: 8,
        }),
      ).toEqual({
        bindings: { hardcover: 14, layflat: 12, wireo: 0 },
        minSpineTextWidthMm: 8,
      });
      expect(coverWrapMm({ size: "a5", binding: "hardcover", pageCount: 24 }).spineMm).toBe(14);
      expect(coverWrapMm({ size: "a5", binding: "layflat", pageCount: 80 }).spineMm).toBe(12);
      expect(coverWrapMm({ size: "a5", binding: "wireo", pageCount: 80 }).spineMm).toBe(0);
    } finally {
      resetPrintSettings();
    }
    expect(coverWrapMm({ size: "a5", binding: "hardcover", pageCount: 24 }).spineMm).toBe(10);
    expect(getProductRules().sizes.length).toBeGreaterThan(0);
  });

  it("exposes a catalog loader seeded for tests", () => {
    resetActiveRules();
    expect(getProductRules().sizes.length).toBe(seedProductRules.sizes.length);
  });
});
