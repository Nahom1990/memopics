import { describe, expect, it } from "vitest";

import { formatMoney } from "./price";

describe("formatMoney", () => {
  it("formats integer santim as ETB without cents", () => {
    expect(formatMoney(189_900, { currency: "ETB", locale: "en-ET" })).toBe("ETB 1,899");
  });

  it("falls back to a plain formatted amount when Intl rejects the currency", () => {
    const result = formatMoney(120_000, { currency: "NOT-A-CURRENCY", locale: "en-ET" });
    expect(result).toContain("1,200");
  });
});
