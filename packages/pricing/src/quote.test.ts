import { describe, expect, it } from "vitest";

import {
  basisQuantity,
  listOptions,
  quote,
  resolveBinding,
  resolveCover,
  roundMoneyTotal,
  sheetsForPages,
} from "./quote";
import { priceListSchema, type PriceList } from "./model";
import { placeholderPriceList } from "./seed";

function fixture(overrides: Partial<PriceList> = {}): PriceList {
  const base = priceListSchema.parse({
    papers: [
      {
        key: "glossy",
        name: "Glossy 170 gsm",
        gsm: 170,
        active: true,
        sortOrder: 20,
        prices: { a4: { sheetMinor: 2000, spreadMinor: 4000 } },
      },
      {
        key: "matte",
        name: "Matte 170 gsm",
        gsm: 170,
        active: true,
        sortOrder: 10,
        prices: { a4: { sheetMinor: 1500, spreadMinor: null } },
      },
      {
        key: "inactive-paper",
        name: "Retired paper",
        gsm: 200,
        active: false,
        sortOrder: 1,
        prices: { a4: { sheetMinor: 100, spreadMinor: null } },
      },
    ],
    bindings: [
      {
        key: "perfect-bound",
        name: "Perfect-bound",
        projectBinding: "hardcover",
        baseFeeMinor: 25000,
        usesSpreadPricing: false,
        minPages: 24,
        maxPages: 200,
        pageStep: 2,
        active: true,
        isDefault: true,
        sortOrder: 10,
      },
      {
        key: "lay-flat",
        name: "Lay-flat",
        projectBinding: "layflat",
        baseFeeMinor: 40000,
        usesSpreadPricing: true,
        minPages: 20,
        maxPages: 120,
        pageStep: 2,
        active: true,
        isDefault: true,
        sortOrder: 10,
      },
      {
        key: "wire-o",
        name: "Wire-O",
        projectBinding: "wireo",
        baseFeeMinor: 18000,
        usesSpreadPricing: false,
        minPages: 20,
        maxPages: 120,
        pageStep: 1,
        active: true,
        isDefault: false,
        sortOrder: 10,
      },
      {
        key: "wire-o-retired",
        name: "Retired Wire-O",
        projectBinding: "wireo",
        baseFeeMinor: 100,
        usesSpreadPricing: false,
        minPages: 20,
        maxPages: 120,
        pageStep: 1,
        active: false,
        isDefault: true,
        sortOrder: 1,
      },
    ],
    covers: [
      {
        key: "softcover",
        name: "Soft cover",
        projectCover: "softcover",
        feeMinor: 12000,
        active: true,
        isDefault: true,
        sortOrder: 10,
      },
      {
        key: "photo-wrap",
        name: "Photo-wrap hard cover",
        projectCover: "photo-wrap",
        feeMinor: 45000,
        active: true,
        isDefault: true,
        sortOrder: 10,
      },
      {
        key: "linen",
        name: "Linen",
        projectCover: "linen",
        feeMinor: 65000,
        active: true,
        isDefault: false,
        sortOrder: 20,
      },
      {
        key: "linen-retired",
        name: "Retired linen",
        projectCover: "linen",
        feeMinor: 1,
        active: false,
        isDefault: true,
        sortOrder: 1,
      },
    ],
    premiumBoard: {
      enabled: true,
      name: "Premium board",
      rateMinor: 1200,
      basis: "per_page",
    },
    extras: [
      {
        key: "ribbon",
        name: "Ribbon",
        description: "Ribbon bookmark",
        priceMinor: 5000,
        basis: "per_book",
        active: true,
        sortOrder: 20,
      },
      {
        key: "embossing",
        name: "Embossing",
        description: "Foil emboss",
        priceMinor: 1200,
        basis: "per_page",
        active: true,
        sortOrder: 10,
      },
      {
        key: "gift-box",
        name: "Gift box",
        description: "Presentation box",
        priceMinor: 15000,
        basis: "per_book",
        active: true,
        sortOrder: 30,
      },
      {
        key: "retired-extra",
        name: "Retired extra",
        description: "",
        priceMinor: 100,
        basis: "per_book",
        active: false,
        sortOrder: 1,
      },
    ],
    settings: {
      currency: "ETB",
      locale: "en-ET",
      depositPercent: 75,
      balancePercent: 25,
      rounding: "none",
      pricesReviewed: false,
    },
  });
  return { ...base, ...overrides };
}

describe("quote worked examples", () => {
  it("perfect-bound hardcover on A4 glossy, 30 pages: 1,000 ETB", () => {
    const result = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
      },
      fixture(),
    );
    expect(result.sheets).toBe(15);
    expect(
      result.lines.map((line) => [line.code, line.quantity, line.unitMinor, line.amountMinor]),
    ).toEqual([
      ["paper", 15, 2000, 30000],
      ["binding", 1, 25000, 25000],
      ["cover", 1, 45000, 45000],
    ]);
    expect(result.subtotalMinor).toBe(100_000);
    expect(result.roundingMinor).toBe(0);
    expect(result.totalMinor).toBe(100_000);
    expect(result.depositMinor).toBe(75_000);
    expect(result.balanceMinor).toBe(25_000);
    expect(result.currency).toBe("ETB");
    expect(result.locale).toBe("en-ET");
    expect(result.warnings).toEqual([
      {
        code: "prices_unreviewed",
        message: "These prices are placeholders and have not been reviewed by the owner.",
      },
    ]);
  });

  it("lay-flat with spread override: 300 + 400 + 450 + 300 = 1,450 ETB", () => {
    const result = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "layflat",
        cover: "photo-wrap",
        paperKey: "glossy",
      },
      fixture(),
    );
    expect(result.lines[0]).toMatchObject({
      code: "paper",
      key: "glossy",
      quantity: 15,
      unitMinor: 4000,
      amountMinor: 60_000,
      basis: "per_spread",
    });
    expect(result.totalMinor).toBe(145_000);
  });

  it("adds premium board at 12 ETB per page: 1,810 ETB", () => {
    const result = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "layflat",
        cover: "photo-wrap",
        paperKey: "glossy",
        premiumBoard: true,
      },
      fixture(),
    );
    expect(result.lines.at(-1)).toMatchObject({
      code: "premium_board",
      quantity: 30,
      unitMinor: 1200,
      amountMinor: 36_000,
      basis: "per_page",
    });
    expect(result.totalMinor).toBe(181_000);
  });

  it("supports per-spread and per-book premium board and extra bases", () => {
    const list = fixture({
      premiumBoard: {
        enabled: true,
        name: "Premium board",
        rateMinor: 1200,
        basis: "per_spread",
      },
    });
    const board = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
        premiumBoard: true,
      },
      list,
    );
    expect(board.lines.find((line) => line.code === "premium_board")).toMatchObject({
      quantity: 15,
      unitMinor: 1200,
      amountMinor: 18_000,
      basis: "per_spread",
    });
    expect(board.totalMinor).toBe(118_000);

    const perBookList = fixture({
      premiumBoard: {
        enabled: true,
        name: "Premium board",
        rateMinor: 9000,
        basis: "per_book",
      },
    });
    const perBook = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
        premiumBoard: true,
      },
      perBookList,
    );
    expect(perBook.lines.find((line) => line.code === "premium_board")?.quantity).toBe(1);
    expect(perBook.totalMinor).toBe(109_000);

    const extras = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
        extras: ["ribbon", "embossing"],
      },
      fixture(),
    );
    expect(extras.lines.slice(3)).toMatchObject([
      { code: "extra", key: "embossing", quantity: 30, amountMinor: 36_000, basis: "per_page" },
      { code: "extra", key: "ribbon", quantity: 1, amountMinor: 5000, basis: "per_book" },
    ]);
    expect(extras.selections.extras).toEqual(["embossing", "ribbon"]);
    expect(extras.totalMinor).toBe(141_000);
  });
});

describe("quote pricing rules", () => {
  it("derives sheets and basis quantities from one integer page count", () => {
    expect(sheetsForPages(4)).toBe(2);
    expect(sheetsForPages(5)).toBe(3);
    expect(sheetsForPages(30)).toBe(15);
    expect(basisQuantity("per_page", 30)).toBe(30);
    expect(basisQuantity("per_spread", 30)).toBe(15);
    expect(basisQuantity("per_book", 30)).toBe(1);
  });

  it("falls back to sheet price when a spread-priced binding has no override", () => {
    const result = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "layflat",
        cover: "photo-wrap",
        paperKey: "matte",
      },
      fixture(),
    );
    expect(result.lines[0]).toMatchObject({
      unitMinor: 1500,
      amountMinor: 22_500,
      basis: "per_sheet",
    });
    expect(result.totalMinor).toBe(107_500);
  });

  it("ignores spread override for sheet-priced bindings and selects cheapest paper by default", () => {
    const result = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
      },
      fixture(),
    );
    expect(result.selections.paperKey).toBe("matte");
    expect(result.lines[0]).toMatchObject({ unitMinor: 1500, basis: "per_sheet" });

    const explicit = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
      },
      fixture(),
    );
    expect(explicit.lines[0]?.unitMinor).toBe(2000);
  });

  it("selects binding/cover variants explicitly or by default and sorts ties", () => {
    const list = fixture();
    expect(resolveBinding(list, "hardcover").key).toBe("perfect-bound");
    expect(resolveBinding(list, "wireo").key).toBe("wire-o");
    expect(resolveBinding(list, "wireo", "wire-o").key).toBe("wire-o");
    expect(resolveCover(list, "linen").key).toBe("linen");
    expect(resolveCover(list, "photo-wrap", "photo-wrap").key).toBe("photo-wrap");
    expect(resolveCover(list, "softcover").key).toBe("softcover");
    expect(resolveCover(list, "softcover", "softcover").key).toBe("softcover");
    const tieCovers = fixture({
      covers: [
        ...list.covers.filter((entry) => entry.projectCover !== "softcover"),
        {
          key: "softcover-b",
          name: "Soft B",
          projectCover: "softcover",
          feeMinor: 100,
          active: true,
          isDefault: false,
          sortOrder: 10,
        },
        {
          key: "softcover-a",
          name: "Soft A",
          projectCover: "softcover",
          feeMinor: 100,
          active: true,
          isDefault: false,
          sortOrder: 10,
        },
      ],
    });
    expect(resolveCover(tieCovers, "softcover").key).toBe("softcover-a");

    const sorted = fixture({
      bindings: [
        ...list.bindings,
        {
          key: "classic-z",
          name: "Z binding",
          projectBinding: "wireo",
          baseFeeMinor: 1,
          usesSpreadPricing: false,
          minPages: 20,
          maxPages: 120,
          pageStep: 1,
          active: true,
          isDefault: false,
          sortOrder: 10,
        },
      ],
    });
    expect(resolveBinding(sorted, "wireo").key).toBe("classic-z");
  });

  it("breaks default paper, extra, binding, cover and list ties deterministically", () => {
    const list = fixture();
    const tiedPapers = fixture({
      papers: [
        {
          key: "paper-b",
          name: "Paper B",
          gsm: 170,
          active: true,
          sortOrder: 10,
          prices: { a4: { sheetMinor: 1500, spreadMinor: null } },
        },
        {
          key: "paper-a",
          name: "Paper A",
          gsm: 170,
          active: true,
          sortOrder: 10,
          prices: { a4: { sheetMinor: 1500, spreadMinor: null } },
        },
      ],
    });
    expect(
      quote({ pageCount: 30, size: "a4", binding: "hardcover", cover: "photo-wrap" }, tiedPapers)
        .selections.paperKey,
    ).toBe("paper-a");

    const spreadDefault = fixture({
      papers: list.papers.filter((paper) => paper.key === "glossy"),
    });
    expect(
      quote({ pageCount: 30, size: "a4", binding: "layflat", cover: "photo-wrap" }, spreadDefault)
        .lines[0],
    ).toMatchObject({ basis: "per_spread", unitMinor: 4000 });

    const spreadNull = quote(
      { pageCount: 30, size: "a4", binding: "layflat", cover: "photo-wrap" },
      fixture(),
    );
    expect(spreadNull.selections.paperKey).toBe("matte");
    expect(spreadNull.lines[0]).toMatchObject({ basis: "per_sheet", unitMinor: 1500 });

    const tiedExtras = fixture({
      extras: [
        ...list.extras,
        {
          key: "aaa-extra",
          name: "A extra",
          description: "",
          priceMinor: 100,
          basis: "per_book",
          active: true,
          sortOrder: 10,
        },
      ],
    });
    expect(
      quote(
        {
          pageCount: 30,
          size: "a4",
          binding: "hardcover",
          cover: "photo-wrap",
          extras: ["embossing", "aaa-extra"],
        },
        tiedExtras,
      ).selections.extras,
    ).toEqual(["aaa-extra", "embossing"]);

    const tiedList = fixture({
      papers: [
        ...list.papers,
        {
          key: "tie-b",
          name: "Tie B",
          gsm: 170,
          active: true,
          sortOrder: 10,
          prices: { a4: { sheetMinor: 1500, spreadMinor: null } },
        },
        {
          key: "tie-a",
          name: "Tie A",
          gsm: 170,
          active: true,
          sortOrder: 10,
          prices: { a4: { sheetMinor: 1500, spreadMinor: null } },
        },
      ],
      bindings: [
        ...list.bindings,
        {
          key: "hardcover-b",
          name: "Hardcover B",
          projectBinding: "hardcover",
          baseFeeMinor: 1,
          usesSpreadPricing: false,
          minPages: 24,
          maxPages: 200,
          pageStep: 2,
          active: false,
          isDefault: false,
          sortOrder: 10,
        },
        {
          key: "hardcover-a",
          name: "Hardcover A",
          projectBinding: "hardcover",
          baseFeeMinor: 1,
          usesSpreadPricing: false,
          minPages: 24,
          maxPages: 200,
          pageStep: 2,
          active: false,
          isDefault: false,
          sortOrder: 10,
        },
      ],
      covers: [
        ...list.covers,
        {
          key: "wrap-b",
          name: "Wrap B",
          projectCover: "photo-wrap",
          feeMinor: 1,
          active: false,
          isDefault: false,
          sortOrder: 10,
        },
        {
          key: "wrap-a",
          name: "Wrap A",
          projectCover: "photo-wrap",
          feeMinor: 1,
          active: false,
          isDefault: false,
          sortOrder: 10,
        },
      ],
      extras: [
        ...list.extras,
        {
          key: "extra-b",
          name: "Extra B",
          description: "",
          priceMinor: 100,
          basis: "per_book",
          active: true,
          sortOrder: 30,
        },
        {
          key: "extra-a",
          name: "Extra A",
          description: "",
          priceMinor: 100,
          basis: "per_book",
          active: true,
          sortOrder: 30,
        },
      ],
    });
    const options = listOptions(
      { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 30 },
      tiedList,
    );
    expect(options.defaultPaperKey).toBe("matte");
    expect(options.papers.find((paper) => paper.key === "tie-a")?.selected).toBe(false);
    expect(options.bindings.map((entry) => entry.key)).toEqual([
      "perfect-bound",
      "hardcover-a",
      "hardcover-b",
    ]);
    expect(options.covers.map((entry) => entry.key)).toEqual(["photo-wrap", "wrap-a", "wrap-b"]);
    expect(options.extras.map((entry) => entry.key)).toContain("extra-a");
    expect(options.extras.findIndex((entry) => entry.key === "extra-a")).toBeLessThan(
      options.extras.findIndex((entry) => entry.key === "extra-b"),
    );
  });

  it("rounds totals to the configured increment", () => {
    expect(roundMoneyTotal(123_450, "none")).toBe(123_450);
    expect(roundMoneyTotal(123_450, "nearest_100")).toBe(123_500);
    expect(roundMoneyTotal(123_450, "nearest_1000")).toBe(123_000);
    expect(roundMoneyTotal(123_500, "nearest_1000")).toBe(124_000);

    const rounded = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
      },
      fixture({
        settings: {
          currency: "ETB",
          locale: "en-ET",
          depositPercent: 33,
          balancePercent: 67,
          rounding: "nearest_1000",
          pricesReviewed: true,
        },
      }),
    );
    expect(rounded.subtotalMinor).toBe(100_000);
    expect(rounded.roundingMinor).toBe(0);
    expect(rounded.warnings).toEqual([]);

    const uneven = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
        extras: ["ribbon"],
      },
      fixture({
        settings: {
          currency: "ETB",
          locale: "en-ET",
          depositPercent: 33,
          balancePercent: 67,
          rounding: "nearest_1000",
          pricesReviewed: true,
        },
      }),
    );
    expect(uneven.subtotalMinor).toBe(105_000);
    expect(uneven.totalMinor).toBe(105_000);
    expect(uneven.depositMinor).toBe(34_650);
    expect(uneven.balanceMinor).toBe(70_350);
  });

  it("uses explicit settings override and floor deposit", () => {
    const result = quote(
      { pageCount: 30, size: "a4", binding: "hardcover", cover: "softcover" },
      fixture(),
      {
        currency: "ETB",
        locale: "en-ET",
        depositPercent: 50,
        balancePercent: 50,
        rounding: "none",
        pricesReviewed: true,
      },
    );
    expect(result.totalMinor).toBe(22_500 + 25_000 + 12_000);
    expect(result.depositMinor).toBe(29_750);
    expect(result.balanceMinor).toBe(29_750);
  });

  it("rejects invalid page counts, settings and amounts", () => {
    const list = fixture();
    const input = {
      pageCount: 30,
      size: "a4",
      binding: "hardcover" as const,
      cover: "photo-wrap" as const,
    };

    expect(() => quote({ ...input, pageCount: 3 }, list)).toThrowError(
      expect.objectContaining({ code: "page_count_invalid" }),
    );
    expect(() => quote({ ...input, pageCount: 31 }, list)).toThrowError(
      expect.objectContaining({ code: "page_step" }),
    );
    expect(() => quote({ ...input, pageCount: 22 }, list)).toThrowError(
      expect.objectContaining({ code: "below_min_pages" }),
    );
    expect(() => quote({ ...input, pageCount: 202 }, list)).toThrowError(
      expect.objectContaining({ code: "above_max_pages" }),
    );
    expect(() =>
      quote(
        input,
        fixture({
          bindings: list.bindings.map((entry) =>
            entry.key === "perfect-bound" ? { ...entry, maxPages: 10 } : entry,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_binding" }));
    expect(() =>
      quote(
        input,
        fixture({
          bindings: list.bindings.map((entry) =>
            entry.key === "perfect-bound" ? { ...entry, pageStep: 0 } : entry,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "page_step" }));

    expect(() =>
      quote(input, list, {
        currency: "ETB",
        locale: "en-ET",
        depositPercent: 70,
        balancePercent: 20,
        rounding: "none",
        pricesReviewed: true,
      }),
    ).toThrowError(expect.objectContaining({ code: "invalid_settings" }));
    expect(() =>
      quote(input, list, {
        currency: "ETB",
        locale: "en-ET",
        depositPercent: 70.5,
        balancePercent: 29.5,
        rounding: "none",
        pricesReviewed: true,
      }),
    ).toThrowError(expect.objectContaining({ code: "invalid_settings" }));
    expect(() =>
      quote(input, list, {
        currency: "etb",
        locale: "en-ET",
        depositPercent: 75,
        balancePercent: 25,
        rounding: "none",
        pricesReviewed: true,
      }),
    ).toThrowError(expect.objectContaining({ code: "invalid_settings" }));
    expect(() =>
      quote(input, list, {
        currency: "ETB",
        locale: "en-ET",
        depositPercent: 75,
        balancePercent: 25,
        rounding: "bad" as never,
        pricesReviewed: true,
      }),
    ).toThrowError(expect.objectContaining({ code: "invalid_settings" }));
    expect(() =>
      quote(input, fixture({ settings: { ...list.settings, depositPercent: 101 } })),
    ).toThrowError(expect.objectContaining({ code: "invalid_settings" }));

    expect(() => roundMoneyTotal(-1, "none")).toThrowError(
      expect.objectContaining({ code: "invalid_amount" }),
    );
    expect(() => roundMoneyTotal(1.5, "none")).toThrowError(
      expect.objectContaining({ code: "invalid_amount" }),
    );
  });

  it("rejects unavailable papers, bindings, covers, board and extras", () => {
    const list = fixture();
    const input = {
      pageCount: 30,
      size: "a4",
      binding: "hardcover" as const,
      cover: "photo-wrap" as const,
    };
    expect(() => quote({ ...input, paperKey: "missing" }, list)).toThrowError(
      expect.objectContaining({ code: "paper_unavailable" }),
    );
    expect(() => quote({ ...input, paperKey: "inactive-paper" }, list)).toThrowError(
      expect.objectContaining({ code: "paper_unavailable" }),
    );
    expect(() => quote({ ...input, paperKey: "glossy", size: "a5" }, list)).toThrowError(
      expect.objectContaining({ code: "paper_size_unavailable" }),
    );
    const noPaperForSize = fixture({
      papers: list.papers.map((paper) => ({ ...paper, prices: {} })),
    });
    expect(() => quote({ ...input, paperKey: null }, noPaperForSize)).toThrowError(
      expect.objectContaining({ code: "paper_unavailable" }),
    );
    const noPaperAtAll = fixture({
      papers: list.papers.map((paper) => ({ ...paper, active: false })),
    });
    expect(() => quote(input, noPaperAtAll)).toThrowError(
      expect.objectContaining({ code: "paper_unavailable" }),
    );

    expect(() => quote({ ...input, bindingVariantKey: "missing" }, list)).toThrowError(
      expect.objectContaining({ code: "binding_variant_unavailable" }),
    );
    expect(() => quote({ ...input, bindingVariantKey: "wire-o-retired" }, list)).toThrowError(
      expect.objectContaining({ code: "binding_unavailable" }),
    );
    expect(() => quote({ ...input, bindingVariantKey: "wire-o" }, list)).toThrowError(
      expect.objectContaining({ code: "binding_variant_mismatch" }),
    );
    const noHardcover = fixture({
      bindings: list.bindings.map((entry) =>
        entry.projectBinding === "hardcover" ? { ...entry, active: false } : entry,
      ),
    });
    expect(() => quote(input, noHardcover)).toThrowError(
      expect.objectContaining({ code: "binding_unavailable" }),
    );

    expect(() => quote({ ...input, coverVariantKey: "missing" }, list)).toThrowError(
      expect.objectContaining({ code: "cover_variant_unavailable" }),
    );
    expect(() => quote({ ...input, coverVariantKey: "linen-retired" }, list)).toThrowError(
      expect.objectContaining({ code: "cover_unavailable" }),
    );
    expect(() => quote({ ...input, coverVariantKey: "linen" }, list)).toThrowError(
      expect.objectContaining({ code: "cover_variant_mismatch" }),
    );
    const noPhotoWrap = fixture({
      covers: list.covers.map((entry) =>
        entry.projectCover === "photo-wrap" ? { ...entry, active: false } : entry,
      ),
    });
    expect(() => quote(input, noPhotoWrap)).toThrowError(
      expect.objectContaining({ code: "cover_unavailable" }),
    );

    expect(() =>
      quote(
        { ...input, premiumBoard: true },
        fixture({
          premiumBoard: { ...list.premiumBoard, enabled: false },
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "premium_board_unavailable" }));
    expect(() => quote({ ...input, extras: ["retired-extra"] }, list)).toThrowError(
      expect.objectContaining({ code: "extra_unavailable" }),
    );
    expect(() => quote({ ...input, extras: ["unknown"] }, list)).toThrowError(
      expect.objectContaining({ code: "extra_unavailable" }),
    );
    expect(() => quote({ ...input, extras: ["ribbon", "ribbon"] }, list)).toThrowError(
      expect.objectContaining({ code: "extra_duplicate" }),
    );
  });

  it("guards integer overflow and invalid stored amounts", () => {
    const list = fixture();
    const input = {
      pageCount: 30,
      size: "a4",
      binding: "hardcover" as const,
      cover: "photo-wrap" as const,
    };
    const hugePaper = fixture({
      papers: list.papers.map((paper) =>
        paper.key === "matte"
          ? {
              ...paper,
              prices: { a4: { sheetMinor: Number.MAX_SAFE_INTEGER, spreadMinor: null } },
            }
          : paper,
      ),
    });
    expect(() => quote({ ...input, paperKey: "matte" }, hugePaper)).toThrowError(
      expect.objectContaining({ code: "amount_overflow" }),
    );

    expect(() =>
      quote(
        { ...input, paperKey: "matte" },
        fixture({
          papers: list.papers.map((paper) =>
            paper.key === "matte"
              ? {
                  ...paper,
                  prices: { a4: { sheetMinor: 2_500_000_000_000, spreadMinor: null } },
                }
              : paper,
          ),
          bindings: list.bindings.map((entry) =>
            entry.key === "perfect-bound"
              ? { ...entry, baseFeeMinor: Number.MAX_SAFE_INTEGER }
              : entry,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "amount_overflow" }));

    // Summing two large lines overflows when the subtotal add is unsafe.
    expect(() =>
      quote(
        { ...input, paperKey: "matte" },
        fixture({
          papers: list.papers.map((paper) =>
            paper.key === "matte"
              ? {
                  ...paper,
                  prices: { a4: { sheetMinor: 200_000_000_000_000, spreadMinor: null } },
                }
              : paper,
          ),
          bindings: list.bindings.map((entry) =>
            entry.key === "perfect-bound" ? { ...entry, baseFeeMinor: 200_000_000_000_000 } : entry,
          ),
          covers: list.covers.map((entry) =>
            entry.projectCover === "photo-wrap"
              ? { ...entry, feeMinor: Number.MAX_SAFE_INTEGER }
              : entry,
          ),
          settings: { ...list.settings, rounding: "none", depositPercent: 100, balancePercent: 0 },
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "amount_overflow" }));

    expect(() =>
      quote(
        { ...input, paperKey: "matte" },
        fixture({
          papers: list.papers.map((paper) =>
            paper.key === "matte"
              ? { ...paper, prices: { a4: { sheetMinor: -1, spreadMinor: null } } }
              : paper,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_amount" }));
    expect(() =>
      quote(
        { ...input, paperKey: "glossy", bindingVariantKey: "lay-flat", binding: "layflat" },
        fixture({
          papers: list.papers.map((paper) =>
            paper.key === "glossy"
              ? { ...paper, prices: { a4: { sheetMinor: 1, spreadMinor: -1 } } }
              : paper,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_amount" }));

    expect(() =>
      quote(
        { ...input, paperKey: "matte" },
        fixture({
          bindings: list.bindings.map((entry) =>
            entry.key === "perfect-bound" ? { ...entry, baseFeeMinor: -1 } : entry,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_amount" }));
    expect(() =>
      quote(
        { ...input, paperKey: "matte" },
        fixture({
          covers: list.covers.map((entry) =>
            entry.projectCover === "photo-wrap" ? { ...entry, feeMinor: -1 } : entry,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_amount" }));
    expect(() =>
      quote(
        { ...input, paperKey: "matte", extras: ["ribbon"] },
        fixture({
          extras: list.extras.map((entry) =>
            entry.key === "ribbon" ? { ...entry, priceMinor: -1 } : entry,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_amount" }));
    expect(() =>
      quote(
        { ...input, paperKey: "matte", extras: ["ribbon"] },
        fixture({
          extras: list.extras.map((entry) =>
            entry.key === "ribbon" ? { ...entry, priceMinor: Number.MAX_SAFE_INTEGER } : entry,
          ),
          settings: { ...list.settings, depositPercent: 100, balancePercent: 0 },
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "amount_overflow" }));

    const hugeDeposit = quote(
      { ...input, paperKey: "matte" },
      fixture({
        papers: list.papers.map((paper) =>
          paper.key === "matte"
            ? { ...paper, prices: { a4: { sheetMinor: 5_000_000_000_000, spreadMinor: null } } }
            : paper,
        ),
        bindings: list.bindings.map((entry) =>
          entry.key === "perfect-bound" ? { ...entry, baseFeeMinor: 0 } : entry,
        ),
        covers: list.covers.map((entry) =>
          entry.projectCover === "photo-wrap" ? { ...entry, feeMinor: 0 } : entry,
        ),
        settings: { ...list.settings, rounding: "none", depositPercent: 100, balancePercent: 0 },
      }),
    );
    expect(hugeDeposit.totalMinor).toBe(75_000_000_000_000);
    expect(hugeDeposit.depositMinor).toBe(75_000_000_000_000);

    expect(() =>
      quote(
        { ...input, paperKey: "matte", premiumBoard: true },
        fixture({
          papers: list.papers.map((paper) =>
            paper.key === "matte"
              ? { ...paper, prices: { a4: { sheetMinor: 1, spreadMinor: null } } }
              : paper,
          ),
          premiumBoard: {
            enabled: true,
            name: "Premium board",
            rateMinor: Number.MAX_SAFE_INTEGER,
            basis: "per_page",
          },
          settings: { ...list.settings, depositPercent: 100, balancePercent: 0 },
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "amount_overflow" }));
    expect(() =>
      quote(
        { ...input, paperKey: "matte", premiumBoard: true },
        fixture({
          premiumBoard: {
            enabled: true,
            name: "Premium board",
            rateMinor: -1,
            basis: "per_page",
          },
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_amount" }));
    expect(() =>
      quote(
        { ...input, paperKey: "matte", extras: ["ribbon"] },
        fixture({
          extras: list.extras.map((entry) =>
            entry.key === "ribbon" ? { ...entry, priceMinor: -1 } : entry,
          ),
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_amount" }));

    expect(() => roundMoneyTotal(Number.MAX_SAFE_INTEGER, "nearest_1000")).toThrowError(
      expect.objectContaining({ code: "amount_overflow" }),
    );
    expect(() =>
      quote(input, list, {
        currency: "ETB",
        locale: "en-ET",
        depositPercent: 100,
        balancePercent: 0,
        rounding: "none",
        pricesReviewed: true,
      }),
    ).not.toThrow();
  });
});

describe("listOptions", () => {
  it("lists options, defaults and the cheapest from estimate", () => {
    const result = listOptions(
      { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 30 },
      fixture(),
    );
    expect(result).toMatchObject({
      currency: "ETB",
      locale: "en-ET",
      size: "a4",
      binding: "hardcover",
      cover: "photo-wrap",
      pageCount: 30,
      defaultPaperKey: "matte",
      fromMinor: 92_500,
    });
    expect(result.papers.find((paper) => paper.key === "matte")).toMatchObject({
      selected: true,
      available: true,
      sheetMinor: 1500,
      spreadMinor: null,
      unitMinor: 1500,
    });
    expect(result.papers.find((paper) => paper.key === "inactive-paper")).toBeUndefined();
    expect(result.bindings.find((binding) => binding.key === "perfect-bound")).toMatchObject({
      selected: true,
      available: true,
    });
    expect(result.bindings).toHaveLength(1);
    expect(result.covers.find((cover) => cover.key === "photo-wrap")).toMatchObject({
      selected: true,
      available: true,
    });
    expect(result.covers).toHaveLength(1);
    expect(result.premiumBoard).toMatchObject({
      available: true,
      chargeMinor: 36_000,
      selected: false,
    });
    expect(result.extras.find((extra) => extra.key === "embossing")).toMatchObject({
      key: "embossing",
      chargeMinor: 36_000,
      available: true,
    });
    expect(result.extras.find((extra) => extra.key === "retired-extra")).toMatchObject({
      available: false,
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.unavailableReason).toBeUndefined();
  });

  it("uses spread pricing from default binding for paper unit/from estimate", () => {
    const result = listOptions(
      { size: "a4", binding: "layflat", cover: "photo-wrap", pageCount: 30 },
      fixture(),
    );
    expect(result.papers.find((paper) => paper.key === "glossy")).toMatchObject({
      sheetMinor: 2000,
      spreadMinor: 4000,
      unitMinor: 4000,
    });
    // matte has no spread override, so it falls back to its 1500 sheet price.
    expect(result.defaultPaperKey).toBe("matte");
    expect(result.fromMinor).toBe(107_500);
  });

  it("prices from estimate with rounded settings and discloses unavailable reasons", () => {
    const rounded = listOptions(
      { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 30 },
      fixture({
        settings: {
          currency: "ETB",
          locale: "en-ET",
          depositPercent: 75,
          balancePercent: 25,
          rounding: "nearest_1000",
          pricesReviewed: true,
        },
      }),
    );
    expect(rounded.fromMinor).toBe(93_000);
    expect(rounded.warnings).toEqual([]);

    const outOfRange = listOptions(
      { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 22 },
      fixture(),
    );
    expect(outOfRange.fromMinor).toBeNull();
    expect(outOfRange.bindings.find((entry) => entry.key === "perfect-bound")?.available).toBe(
      false,
    );
    expect(outOfRange.unavailableReason).toContain("at least 24 pages");

    const noBinding = listOptions(
      { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 30 },
      fixture({
        bindings: fixture().bindings.filter((entry) => entry.projectBinding !== "hardcover"),
      }),
    );
    expect(noBinding.fromMinor).toBeNull();
    expect(noBinding.unavailableReason).toBe(
      "No complete price is available for this configuration.",
    );

    const noCover = listOptions(
      { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 30 },
      fixture({
        covers: fixture().covers.filter((entry) => entry.projectCover !== "photo-wrap"),
      }),
    );
    expect(noCover.fromMinor).toBeNull();
  });

  it("handles inactive options, missing prices, bad page steps and non-pricing failures", () => {
    const list = fixture();
    const result = listOptions(
      { size: "a5", binding: "wireo", cover: "linen", pageCount: 21 },
      fixture({
        bindings: [
          ...list.bindings.map((entry) =>
            entry.projectBinding === "wireo" ? { ...entry, pageStep: 2 } : entry,
          ),
          {
            key: "wire-o-first",
            name: "First",
            projectBinding: "wireo",
            baseFeeMinor: 1,
            usesSpreadPricing: false,
            minPages: 20,
            maxPages: 120,
            pageStep: 1,
            active: false,
            isDefault: false,
            sortOrder: 1,
          },
        ],
        covers: [
          ...list.covers.map((entry) =>
            entry.projectCover === "linen" ? { ...entry, active: false } : entry,
          ),
          {
            key: "linen-inactive-default",
            name: "Retired linen 2",
            projectCover: "linen",
            feeMinor: 100,
            active: false,
            isDefault: false,
            sortOrder: 0,
          },
        ],
      }),
    );
    expect(result.bindings.find((entry) => entry.key === "wire-o")?.available).toBe(false);
    expect(result.bindings.find((entry) => entry.key === "wire-o-retired")?.available).toBe(false);
    expect(result.covers.every((entry) => !entry.available)).toBe(true);
    expect(result.fromMinor).toBeNull();

    const badStep = listOptions(
      { size: "a4", binding: "wireo", cover: "photo-wrap", pageCount: 30 },
      fixture({
        bindings: list.bindings.map((entry) =>
          entry.key === "wire-o" ? { ...entry, pageStep: 0 } : entry,
        ),
      }),
    );
    expect(badStep.bindings.find((entry) => entry.key === "wire-o")?.available).toBe(false);

    const missingPrice = listOptions(
      { size: "a5", binding: "wireo", cover: "photo-wrap", pageCount: 30 },
      fixture(),
    );
    expect(missingPrice.papers.find((paper) => paper.key === "matte")?.available).toBe(false);
    expect(missingPrice.defaultPaperKey).toBeNull();
    expect(missingPrice.fromMinor).toBeNull();

    const papersWithoutPrice = listOptions(
      { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 30 },
      fixture({
        papers: list.papers.map((paper) => ({ ...paper, prices: {} })),
      }),
    );
    expect(papersWithoutPrice.defaultPaperKey).toBeNull();
    expect(papersWithoutPrice.papers.every((paper) => !paper.available)).toBe(true);

    let bindingReads = 0;
    const throwingList = new Proxy(list, {
      get(target, property, receiver) {
        if (property === "bindings") {
          bindingReads += 1;
          if (bindingReads > 1) throw new Error("unexpected failure");
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    expect(() =>
      listOptions(
        { size: "a4", binding: "hardcover", cover: "photo-wrap", pageCount: 30 },
        throwingList,
      ),
    ).toThrow("unexpected failure");
  });
});

describe("seed placeholder price list", () => {
  it("reproduces the worked example and is marked unreviewed", () => {
    const list = placeholderPriceList();
    expect(list.settings.pricesReviewed).toBe(false);
    const perfect = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
      },
      list,
    );
    expect(perfect.totalMinor).toBe(100_000);
    const layflat = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "layflat",
        cover: "photo-wrap",
        paperKey: "glossy",
      },
      list,
    );
    expect(layflat.totalMinor).toBe(145_000);
    const premium = quote(
      {
        pageCount: 30,
        size: "a4",
        binding: "layflat",
        cover: "photo-wrap",
        paperKey: "glossy",
        premiumBoard: true,
      },
      list,
    );
    expect(premium.totalMinor).toBe(181_000);
    expect(placeholderPriceList(["a4", "custom"]).papers[0]?.prices.custom?.sheetMinor).toBe(1800);
    expect(placeholderPriceList(["a4"]).papers).toHaveLength(4);
    expect(placeholderPriceList([]).papers[0]?.prices).toHaveProperty("a4");
    expect(placeholderPriceList().papers[0]?.prices).toHaveProperty("40x30");
  });
});
