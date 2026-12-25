import { describe, expect, it } from "vitest";

import { priceListSchema } from "./model";
import { placeholderPriceList } from "./seed";
import { hasValidationErrors, validatePriceList } from "./validation";

function codes(issues: Array<{ code: string; severity: string }>) {
  return issues.map((issue) => `${issue.severity}:${issue.code}`);
}

describe("validatePriceList", () => {
  it("warns about unreviewed placeholder prices but has no errors", () => {
    const issues = validatePriceList(placeholderPriceList());
    expect(codes(issues)).toContain("warning:prices_unreviewed");
    expect(hasValidationErrors(issues)).toBe(false);
  });

  it("accepts a complete known-size grid without missing-size warnings", () => {
    const issues = validatePriceList(placeholderPriceList(["a4"]), { sizeKeys: ["a4"] });
    expect(codes(issues)).not.toContain("warning:paper_missing_size");
  });

  it("reports unknown and missing sizes when known size keys are supplied", () => {
    const list = placeholderPriceList(["a4"]);
    list.papers[0]!.prices = {
      a4: { sheetMinor: 1800, spreadMinor: null },
      unknown: { sheetMinor: 100, spreadMinor: null },
    };
    const issues = validatePriceList(list, { sizeKeys: ["a4", "a5"] });
    expect(codes(issues)).toContain("warning:paper_unknown_size");
    expect(codes(issues)).toContain("warning:paper_missing_size");

    const withInactive = placeholderPriceList(["a4"]);
    withInactive.papers.push({
      key: "retired",
      name: "Retired",
      gsm: 170,
      active: false,
      sortOrder: 99,
      prices: { a4: { sheetMinor: 100, spreadMinor: null } },
    });
    const inactiveIssues = validatePriceList(withInactive, { sizeKeys: ["a4", "a5"] });
    expect(inactiveIssues.some((issue) => issue.path.startsWith("papers.retired.prices.a5"))).toBe(
      false,
    );
  });

  it("reports structural errors, duplicate keys and invalid values", () => {
    const list = placeholderPriceList(["a4"]);
    const raw = structuredClone(list);
    (raw as unknown as Record<string, unknown>).papers = [];
    (raw as unknown as Record<string, unknown>).bindings = [];
    (raw as unknown as Record<string, unknown>).covers = [];
    expect(codes(validatePriceList(raw as typeof list))).toEqual(
      expect.arrayContaining([
        "error:papers_empty",
        "error:bindings_empty",
        "error:covers_empty",
        "error:binding_missing",
        "error:cover_missing",
      ]),
    );

    const broken = placeholderPriceList(["a4"]);
    broken.papers.push(
      {
        ...broken.papers[0]!,
        name: "  ",
        gsm: 10,
        active: true,
        prices: { a4: { sheetMinor: -1, spreadMinor: 1.5 } },
      },
      {
        ...broken.papers[0]!,
        key: "inactive",
        name: "",
        active: false,
        prices: {},
      },
      {
        ...broken.papers[0]!,
        key: "empty-active",
        name: "Empty active paper",
        active: true,
        prices: {},
      },
    );
    broken.bindings.push(
      {
        ...broken.bindings[0]!,
        key: "bad-binding",
        baseFeeMinor: -1,
        minPages: 200,
        maxPages: 10,
        pageStep: 0,
        isDefault: true,
      },
      {
        ...broken.bindings[0]!,
        key: "second-default",
        isDefault: true,
      },
    );
    broken.covers.push(
      {
        ...broken.covers[0]!,
        key: "bad-cover",
        feeMinor: 1.2,
        isDefault: true,
      },
      {
        ...broken.covers[0]!,
        key: "second-cover-default",
        isDefault: true,
      },
    );
    broken.extras.push({
      ...broken.extras[0]!,
      key: "ribbon",
      name: " ",
      priceMinor: -5,
      basis: "per_page",
    });
    broken.extras[0]!.basis = "bad" as never;
    broken.premiumBoard.basis = "bad" as never;
    broken.premiumBoard.rateMinor = -1;
    broken.premiumBoard.enabled = true;
    broken.settings.rounding = "bad" as never;
    broken.settings.depositPercent = 101;
    broken.settings.currency = "etb";
    broken.settings.locale = "";
    broken.settings.balancePercent = 0;

    const issues = validatePriceList(broken);
    const found = codes(issues);
    for (const expected of [
      "error:duplicate_key",
      "error:paper_name_required",
      "error:paper_gsm_invalid",
      "error:invalid_amount",
      "warning:paper_no_prices",
      "error:binding_page_range_invalid",
      "error:binding_page_step_invalid",
      "error:binding_multiple_defaults",
      "error:cover_multiple_defaults",
      "error:premium_board_basis_invalid",
      "error:extra_basis_invalid",
      "error:extra_name_required",
      "error:rounding_invalid",
      "error:deposit_percent_invalid",
      "error:currency_invalid",
      "error:locale_invalid",
      "warning:prices_unreviewed",
    ]) {
      expect(found).toContain(expected);
    }
  });

  it("warns about free premium board and missing defaults", () => {
    const list = placeholderPriceList(["a4"]);
    list.premiumBoard = {
      enabled: true,
      name: "Premium board",
      rateMinor: 0,
      basis: "per_page",
    };
    for (const binding of list.bindings) binding.isDefault = false;
    for (const cover of list.covers) cover.isDefault = false;
    list.settings.pricesReviewed = true;
    const issues = validatePriceList(list);
    expect(codes(issues)).toEqual(
      expect.arrayContaining([
        "warning:premium_board_free",
        "warning:binding_no_default",
        "warning:cover_no_default",
      ]),
    );
    expect(hasValidationErrors(issues)).toBe(false);
    expect(codes(issues)).not.toContain("warning:prices_unreviewed");
  });

  it("reports deposit/balance mismatch separately from invalid percentages", () => {
    const list = placeholderPriceList(["a4"]);
    list.settings.depositPercent = 60;
    list.settings.balancePercent = 25;
    expect(codes(validatePriceList(list))).toContain("error:deposit_balance_mismatch");

    list.settings.depositPercent = 60.5;
    list.settings.balancePercent = 39.5;
    expect(codes(validatePriceList(list))).toContain("error:deposit_percent_invalid");
  });

  it("accepts documents parsed through the schema", () => {
    const parsed = priceListSchema.parse(placeholderPriceList());
    expect(validatePriceList(parsed).every((issue) => issue.severity === "warning")).toBe(true);
  });
});
