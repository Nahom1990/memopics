import {
  type BindingPrice,
  type CoverPrice,
  type ExtraPrice,
  type ListOptionsResult,
  type PaperPrice,
  type PricingBasis,
  type PricingIssue,
  type PricingProject,
  type PricingSettings,
  type PriceList,
  type QuoteInput,
  type QuoteLine,
  type QuoteResult,
  type QuoteWarning,
} from "./model";

export class PricingError extends Error {
  readonly code: string;
  readonly issues: PricingIssue[];

  constructor(code: string, message: string, issues: PricingIssue[] = []) {
    super(message);
    this.name = "PricingError";
    this.code = code;
    this.issues = issues;
  }
}

export function sheetsForPages(pageCount: number): number {
  return Math.ceil(pageCount / 2);
}

export function basisQuantity(basis: PricingBasis, pageCount: number): number {
  switch (basis) {
    case "per_page":
      return pageCount;
    case "per_spread":
      return sheetsForPages(pageCount);
    case "per_book":
      return 1;
  }
}

function assertSafeInteger(value: number, context: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new PricingError("amount_overflow", `${context} is not a safe integer amount.`);
  }
  return value;
}

function safeAdd(left: number, right: number, context: string): number {
  return assertSafeInteger(left + right, context);
}

function safeMultiply(left: number, right: number, context: string): number {
  const product = left * right;
  if (!Number.isSafeInteger(product)) {
    throw new PricingError("amount_overflow", `${context} exceeds the supported amount range.`);
  }
  return product;
}

function assertMinor(value: number, context: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new PricingError(
      "invalid_amount",
      `${context} must be a non-negative integer in minor units.`,
    );
  }
  return value;
}

export function roundMoneyTotal(totalMinor: number, rounding: PricingSettings["rounding"]): number {
  assertMinor(totalMinor, "Quote total");
  if (rounding === "none") return totalMinor;
  const unit = rounding === "nearest_100" ? 100 : 1000;
  const rounded = Math.floor((totalMinor + unit / 2) / unit) * unit;
  return assertSafeInteger(rounded, "Rounded quote total");
}

function assertSettings(settings: PricingSettings): void {
  if (!/^[A-Z]{3}$/.test(settings.currency)) {
    throw new PricingError("invalid_settings", "Currency must be a three-letter ISO code.");
  }
  if (settings.depositPercent + settings.balancePercent !== 100) {
    throw new PricingError(
      "invalid_settings",
      "Deposit and balance percentages must add up to 100.",
    );
  }
  if (
    !Number.isInteger(settings.depositPercent) ||
    !Number.isInteger(settings.balancePercent) ||
    settings.depositPercent < 0 ||
    settings.depositPercent > 100 ||
    settings.balancePercent < 0 ||
    settings.balancePercent > 100
  ) {
    throw new PricingError(
      "invalid_settings",
      "Deposit and balance percentages must be whole numbers between 0 and 100.",
    );
  }
  if (!["none", "nearest_100", "nearest_1000"].includes(settings.rounding)) {
    throw new PricingError("invalid_settings", "Rounding mode is not supported.");
  }
}

function validatePageCount(binding: BindingPrice, pageCount: number): void {
  if (binding.maxPages < binding.minPages) {
    throw new PricingError("invalid_binding", `Binding ${binding.name} has an invalid page range.`);
  }
  if (pageCount < binding.minPages) {
    throw new PricingError(
      "below_min_pages",
      `${binding.name} needs at least ${binding.minPages} pages.`,
    );
  }
  if (pageCount > binding.maxPages) {
    throw new PricingError(
      "above_max_pages",
      `${binding.name} supports at most ${binding.maxPages} pages.`,
    );
  }
  if (binding.pageStep < 1 || pageCount % binding.pageStep !== 0) {
    throw new PricingError(
      "page_step",
      `${binding.name} pages must come in steps of ${binding.pageStep}.`,
    );
  }
}

export function resolveBinding(
  priceList: PriceList,
  binding: QuoteInput["binding"],
  variantKey?: string | null,
): BindingPrice {
  if (variantKey) {
    const variant = priceList.bindings.find((entry) => entry.key === variantKey);
    if (!variant) {
      throw new PricingError("binding_variant_unavailable", "That binding option is not offered.");
    }
    if (!variant.active) {
      throw new PricingError(
        "binding_unavailable",
        "That binding option is not currently offered.",
      );
    }
    if (variant.projectBinding !== binding) {
      throw new PricingError(
        "binding_variant_mismatch",
        "That binding option does not match the book's binding.",
      );
    }
    return variant;
  }
  const candidates = priceList.bindings
    .filter((entry) => entry.active && entry.projectBinding === binding)
    .sort(
      (left, right) =>
        Number(right.isDefault) - Number(left.isDefault) ||
        left.sortOrder - right.sortOrder ||
        left.key.localeCompare(right.key),
    );
  const selected = candidates[0];
  if (!selected) {
    throw new PricingError("binding_unavailable", `No active price exists for ${binding} binding.`);
  }
  return selected;
}

export function resolveCover(
  priceList: PriceList,
  cover: QuoteInput["cover"],
  variantKey?: string | null,
): CoverPrice {
  if (variantKey) {
    const variant = priceList.covers.find((entry) => entry.key === variantKey);
    if (!variant) {
      throw new PricingError("cover_variant_unavailable", "That cover option is not offered.");
    }
    if (!variant.active) {
      throw new PricingError("cover_unavailable", "That cover option is not currently offered.");
    }
    if (variant.projectCover !== cover) {
      throw new PricingError(
        "cover_variant_mismatch",
        "That cover option does not match the book's cover type.",
      );
    }
    return variant;
  }
  const candidates = priceList.covers
    .filter((entry) => entry.active && entry.projectCover === cover)
    .sort(
      (left, right) =>
        Number(right.isDefault) - Number(left.isDefault) ||
        left.sortOrder - right.sortOrder ||
        left.key.localeCompare(right.key),
    );
  const selected = candidates[0];
  if (!selected) {
    throw new PricingError("cover_unavailable", `No active price exists for ${cover} cover.`);
  }
  return selected;
}

interface ResolvedPaper {
  paper: PaperPrice;
  sheetMinor: number | null;
  spreadMinor: number | null;
  unitMinor: number;
  usesSpreadOverride: boolean;
}

function effectivePaperUnit(
  paper: PaperPrice,
  size: string,
  usesSpreadPricing: boolean,
): { sheetMinor: number | null; spreadMinor: number | null; unitMinor: number | null } {
  const price = paper.prices[size];
  if (!price) return { sheetMinor: null, spreadMinor: null, unitMinor: null };
  const sheetMinor = assertMinor(price.sheetMinor, `Paper ${paper.key} ${size} sheet price`);
  const spreadMinor =
    price.spreadMinor === null
      ? null
      : assertMinor(price.spreadMinor, `Paper ${paper.key} ${size} spread price`);
  const unitMinor = usesSpreadPricing && spreadMinor !== null ? spreadMinor : sheetMinor;
  return { sheetMinor, spreadMinor, unitMinor };
}

function resolvePaper(
  priceList: PriceList,
  input: { size: string; paperKey?: string | null | undefined; usesSpreadPricing: boolean },
): ResolvedPaper {
  if (input.paperKey) {
    const paper = priceList.papers.find((entry) => entry.key === input.paperKey);
    if (!paper || !paper.active) {
      throw new PricingError("paper_unavailable", "That paper is not currently offered.");
    }
    const price = effectivePaperUnit(paper, input.size, input.usesSpreadPricing);
    if (price.unitMinor === null) {
      throw new PricingError(
        "paper_size_unavailable",
        `${paper.name} is not priced for that book size.`,
      );
    }
    return {
      paper,
      sheetMinor: price.sheetMinor,
      spreadMinor: price.spreadMinor,
      unitMinor: price.unitMinor,
      usesSpreadOverride: input.usesSpreadPricing && price.spreadMinor !== null,
    };
  }

  const candidates = priceList.papers
    .filter((entry) => entry.active && entry.prices[input.size] !== undefined)
    .map((paper) => ({
      paper,
      ...effectivePaperUnit(paper, input.size, input.usesSpreadPricing),
    }))
    .filter((entry): entry is typeof entry & { unitMinor: number } => entry.unitMinor !== null)
    .sort(
      (left, right) =>
        left.unitMinor - right.unitMinor ||
        left.paper.sortOrder - right.paper.sortOrder ||
        left.paper.key.localeCompare(right.paper.key),
    );
  const selected = candidates[0];
  if (!selected) {
    throw new PricingError("paper_unavailable", "No active paper price exists for that book size.");
  }
  return {
    paper: selected.paper,
    sheetMinor: selected.sheetMinor,
    spreadMinor: selected.spreadMinor,
    unitMinor: selected.unitMinor,
    usesSpreadOverride: input.usesSpreadPricing && selected.spreadMinor !== null,
  };
}

function quoteWarnings(settings: PricingSettings): QuoteWarning[] {
  return settings.pricesReviewed
    ? []
    : [
        {
          code: "prices_unreviewed",
          message: "These prices are placeholders and have not been reviewed by the owner.",
        },
      ];
}

export function quote(
  input: QuoteInput,
  priceList: PriceList,
  settings: PricingSettings = priceList.settings,
): QuoteResult {
  assertSettings(settings);
  if (!Number.isInteger(input.pageCount) || input.pageCount < 4) {
    throw new PricingError(
      "page_count_invalid",
      "Page count must be a whole number of at least 4.",
    );
  }
  const binding = resolveBinding(priceList, input.binding, input.bindingVariantKey);
  validatePageCount(binding, input.pageCount);
  const cover = resolveCover(priceList, input.cover, input.coverVariantKey);
  const paper = resolvePaper(priceList, {
    size: input.size,
    paperKey: input.paperKey,
    usesSpreadPricing: binding.usesSpreadPricing,
  });

  assertMinor(binding.baseFeeMinor, "Binding fee");
  assertMinor(cover.feeMinor, "Cover fee");
  const sheets = sheetsForPages(input.pageCount);
  const lines: QuoteLine[] = [];

  const paperAmount = safeMultiply(sheets, paper.unitMinor, "Paper line");
  lines.push({
    code: "paper",
    key: paper.paper.key,
    label: paper.paper.name,
    quantity: sheets,
    unitMinor: paper.unitMinor,
    amountMinor: paperAmount,
    basis: paper.usesSpreadOverride ? "per_spread" : "per_sheet",
  });

  lines.push({
    code: "binding",
    key: binding.key,
    label: binding.name,
    quantity: 1,
    unitMinor: binding.baseFeeMinor,
    amountMinor: assertMinor(binding.baseFeeMinor, "Binding line"),
    basis: "flat",
  });

  lines.push({
    code: "cover",
    key: cover.key,
    label: cover.name,
    quantity: 1,
    unitMinor: cover.feeMinor,
    amountMinor: assertMinor(cover.feeMinor, "Cover line"),
    basis: "flat",
  });

  const premiumBoard = Boolean(input.premiumBoard);
  if (premiumBoard) {
    if (!priceList.premiumBoard.enabled) {
      throw new PricingError(
        "premium_board_unavailable",
        "Premium board is not currently offered.",
      );
    }
    const rate = assertMinor(priceList.premiumBoard.rateMinor, "Premium board rate");
    const quantity = basisQuantity(priceList.premiumBoard.basis, input.pageCount);
    lines.push({
      code: "premium_board",
      key: "premium_board",
      label: priceList.premiumBoard.name,
      quantity,
      unitMinor: rate,
      amountMinor: safeMultiply(quantity, rate, "Premium board line"),
      basis: priceList.premiumBoard.basis,
    });
  }

  const extraKeys = input.extras ?? [];
  if (new Set(extraKeys).size !== extraKeys.length) {
    throw new PricingError("extra_duplicate", "Each extra can only be selected once.");
  }
  const selectedExtras = new Set(extraKeys);
  const catalogExtras = [...priceList.extras].sort(
    (left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key),
  );
  for (const key of selectedExtras) {
    const extra = priceList.extras.find((entry) => entry.key === key);
    if (!extra || !extra.active) {
      throw new PricingError("extra_unavailable", `Extra ${key} is not currently offered.`);
    }
  }
  const orderedExtras: ExtraPrice[] = catalogExtras.filter((entry) =>
    selectedExtras.has(entry.key),
  );
  for (const extra of orderedExtras) {
    const rate = assertMinor(extra.priceMinor, `Extra ${extra.key} price`);
    const quantity = basisQuantity(extra.basis, input.pageCount);
    lines.push({
      code: "extra",
      key: extra.key,
      label: extra.name,
      quantity,
      unitMinor: rate,
      amountMinor: safeMultiply(quantity, rate, `Extra ${extra.key} line`),
      basis: extra.basis,
    });
  }

  const subtotalMinor = lines.reduce(
    (sum, line) => safeAdd(sum, line.amountMinor, "Quote subtotal"),
    0,
  );
  const totalMinor = roundMoneyTotal(subtotalMinor, settings.rounding);
  const roundingMinor = totalMinor - subtotalMinor;
  const depositMinor = Math.floor(
    safeMultiply(totalMinor, settings.depositPercent, "Deposit split") / 100,
  );
  const balanceMinor = totalMinor - depositMinor;

  return {
    currency: settings.currency,
    locale: settings.locale,
    pageCount: input.pageCount,
    sheets,
    lines,
    subtotalMinor,
    roundingMinor,
    totalMinor,
    depositMinor,
    balanceMinor,
    selections: {
      paperKey: paper.paper.key,
      bindingVariantKey: binding.key,
      coverVariantKey: cover.key,
      premiumBoard,
      extras: orderedExtras.map((entry) => entry.key),
    },
    warnings: quoteWarnings(settings),
  };
}

export function listOptions(project: PricingProject, priceList: PriceList): ListOptionsResult {
  const settings = priceList.settings;
  assertSettings(settings);
  const warnings = quoteWarnings(settings);

  const bindingOptions = priceList.bindings
    .filter((entry) => entry.projectBinding === project.binding)
    .sort(
      (left, right) =>
        Number(right.isDefault) - Number(left.isDefault) ||
        left.sortOrder - right.sortOrder ||
        left.key.localeCompare(right.key),
    );
  const defaultBinding =
    bindingOptions.find((entry) => entry.active && entry.isDefault) ??
    bindingOptions.find((entry) => entry.active) ??
    null;
  const bindingAvailable = (entry: BindingPrice): boolean => {
    if (!entry.active) return false;
    return (
      entry.minPages <= project.pageCount &&
      entry.maxPages >= project.pageCount &&
      entry.pageStep > 0 &&
      project.pageCount % entry.pageStep === 0
    );
  };
  const bindings = bindingOptions.map((entry) => ({
    key: entry.key,
    label: entry.name,
    projectBinding: entry.projectBinding,
    baseFeeMinor: entry.baseFeeMinor,
    usesSpreadPricing: entry.usesSpreadPricing,
    available: bindingAvailable(entry),
    selected: entry.key === defaultBinding?.key,
  }));

  const coverOptions = priceList.covers
    .filter((entry) => entry.projectCover === project.cover)
    .sort(
      (left, right) =>
        Number(right.isDefault) - Number(left.isDefault) ||
        left.sortOrder - right.sortOrder ||
        left.key.localeCompare(right.key),
    );
  const defaultCover =
    coverOptions.find((entry) => entry.active && entry.isDefault) ??
    coverOptions.find((entry) => entry.active) ??
    null;
  const covers = coverOptions.map((entry) => ({
    key: entry.key,
    label: entry.name,
    projectCover: entry.projectCover,
    feeMinor: entry.feeMinor,
    available: entry.active,
    selected: entry.key === defaultCover?.key,
  }));

  const usesSpreadPricing = defaultBinding?.usesSpreadPricing ?? false;
  const paperCandidates = priceList.papers
    .filter((entry) => entry.active)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key))
    .map((paper) => {
      const price = effectivePaperUnit(paper, project.size, usesSpreadPricing);
      return { paper, ...price };
    });
  const availablePapers = paperCandidates
    .filter((entry): entry is typeof entry & { unitMinor: number } => entry.unitMinor !== null)
    .sort(
      (left, right) =>
        left.unitMinor - right.unitMinor ||
        left.paper.sortOrder - right.paper.sortOrder ||
        left.paper.key.localeCompare(right.paper.key),
    );
  const defaultPaperKey = availablePapers[0]?.paper.key ?? null;

  const papers = paperCandidates.map((entry) => ({
    key: entry.paper.key,
    label: entry.paper.name,
    gsm: entry.paper.gsm,
    available: entry.unitMinor !== null,
    selected: entry.paper.key === defaultPaperKey,
    sheetMinor: entry.sheetMinor,
    spreadMinor: entry.spreadMinor,
    unitMinor: entry.unitMinor,
  }));

  const extras = [...priceList.extras]
    .sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key))
    .map((entry) => {
      const chargeMinor = safeMultiply(
        basisQuantity(entry.basis, project.pageCount),
        entry.priceMinor,
        `Extra ${entry.key} charge`,
      );
      return {
        key: entry.key,
        label: entry.name,
        description: entry.description,
        basis: entry.basis,
        priceMinor: entry.priceMinor,
        chargeMinor,
        available: entry.active,
        selected: false,
      };
    });

  const boardAvailable = priceList.premiumBoard.enabled;
  const boardCharge = safeMultiply(
    basisQuantity(priceList.premiumBoard.basis, project.pageCount),
    priceList.premiumBoard.rateMinor,
    "Premium board charge",
  );

  let fromMinor: number | null = null;
  let unavailableReason: string | undefined;
  if (defaultPaperKey && defaultBinding && defaultCover) {
    try {
      fromMinor = quote(
        {
          pageCount: project.pageCount,
          size: project.size,
          binding: project.binding,
          cover: project.cover,
          paperKey: defaultPaperKey,
          bindingVariantKey: defaultBinding.key,
          coverVariantKey: defaultCover.key,
          premiumBoard: false,
          extras: [],
        },
        priceList,
        settings,
      ).totalMinor;
    } catch (error) {
      if (error instanceof PricingError) unavailableReason = error.message;
      else throw error;
    }
  } else {
    unavailableReason = "No complete price is available for this configuration.";
  }

  return {
    currency: settings.currency,
    locale: settings.locale,
    size: project.size,
    binding: project.binding,
    cover: project.cover,
    pageCount: project.pageCount,
    defaultPaperKey,
    papers,
    bindings,
    covers,
    premiumBoard: {
      name: priceList.premiumBoard.name,
      available: boardAvailable,
      basis: priceList.premiumBoard.basis,
      rateMinor: priceList.premiumBoard.rateMinor,
      chargeMinor: boardCharge,
      selected: false,
    },
    extras,
    fromMinor,
    ...(unavailableReason ? { unavailableReason } : {}),
    warnings,
  };
}
