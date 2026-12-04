import { describe, expect, it } from "vitest";

import {
  coverWrapFits,
  coverWrapMm,
  defaultProductConfig,
  defaultProductRules,
  productConfigSchema,
  validateProductConfig,
} from "./rules";

describe("product rules", () => {
  it("resolves template hints into a valid default", () => {
    const config = defaultProductConfig({
      sizes: ["20 × 20 cm", "A4 portrait"],
      bindings: ["Lay-flat", "Hardcover"],
    });
    expect(config).toMatchObject({ size: "20x20", binding: "layflat", cover: "softcover" });
    expect(validateProductConfig(config)).toEqual([]);
  });

  it("rejects a size the binding does not offer", () => {
    const issues = validateProductConfig({
      size: "a4",
      binding: "wireo",
      cover: "softcover",
      pageCount: 24,
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "size", code: "size_not_available" }),
      ]),
    );
  });

  it("rejects an incompatible cover and explains it", () => {
    const issues = validateProductConfig({
      size: "a4",
      binding: "layflat",
      cover: "linen",
      pageCount: 24,
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "cover", code: "cover_not_available" }),
      ]),
    );
  });

  it("enforces min/max pages and page steps", () => {
    const tooFew = validateProductConfig({
      size: "a5",
      binding: "hardcover",
      cover: "photo-wrap",
      pageCount: 20,
    });
    expect(tooFew.some((issue) => issue.code === "below_min_pages")).toBe(true);

    const odd = validateProductConfig({
      size: "a5",
      binding: "hardcover",
      cover: "photo-wrap",
      pageCount: 25,
    });
    expect(odd.some((issue) => issue.code === "page_step")).toBe(true);
  });

  it("validates the cover wrap against the configurable printer sheet", () => {
    const config = { size: "a4" as const, binding: "hardcover" as const, pageCount: 24 };
    const wrap = coverWrapMm(config);
    expect(wrap.widthMm).toBeGreaterThan(wrap.heightMm);
    expect(coverWrapFits(config)).toBe(true);

    const tinyPrinter = {
      ...defaultProductRules,
      printer: { ...defaultProductRules.printer, maxPaperWidthMm: 300, maxPaperHeightMm: 300 },
    };
    expect(coverWrapFits(config, tinyPrinter)).toBe(false);
    expect(validateProductConfig({ ...config, cover: "photo-wrap" }, tinyPrinter)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "cover_wrap_too_large" })]),
    );
  });

  it("rejects malformed configs at the schema boundary", () => {
    expect(productConfigSchema.safeParse({ size: "a3", binding: "layflat" }).success).toBe(false);
  });
});
