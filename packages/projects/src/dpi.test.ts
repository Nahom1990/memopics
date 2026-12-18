import { describe, expect, it } from "vitest";

import { dpiForAllSizes, dpiForSize, dpiStatus, effectiveDpi } from "./dpi";
import { getProductRules } from "./rules";

describe("DPI", () => {
  it("calculates pixels per printed inch", () => {
    expect(effectiveDpi(1200, 152.4)).toBeCloseTo(200, 6);
  });

  it("classifies good, caution and low", () => {
    expect(dpiStatus(200)).toBe("good");
    expect(dpiStatus(199)).toBe("caution");
    expect(dpiStatus(150)).toBe("caution");
    expect(dpiStatus(149)).toBe("low");
  });

  it("uses the limiting dimension for a product size", () => {
    const result = dpiForSize(2000, 2000, "20x20");
    expect(result).toEqual({ dpi: 254, status: "good" });
  });

  it("computes every supported size", () => {
    const result = dpiForAllSizes(600, 400);
    expect(Object.keys(result)).toEqual(getProductRules().sizes.map((size) => size.key));
    expect(result["20x20"]?.status).toBe("low");
  });
});
