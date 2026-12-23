import {
  projectBindingKeys,
  projectCoverKeys,
  pricingBasisValues,
  pricingRoundingModes,
  type PriceList,
  type PricingIssue,
} from "./model";

function push(
  issues: PricingIssue[],
  severity: PricingIssue["severity"],
  code: string,
  path: string,
  message: string,
): void {
  issues.push({ code, severity, path, message });
}

function checkMinor(issues: PricingIssue[], value: number, path: string, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    push(issues, "error", "invalid_amount", path, `${label} must be a whole number of santim.`);
  }
}

function duplicateKeys<T extends { key: string }>(
  issues: PricingIssue[],
  entries: T[],
  path: string,
  label: string,
): void {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.key)) {
      push(
        issues,
        "error",
        "duplicate_key",
        `${path}.${entry.key}`,
        `Duplicate ${label} key "${entry.key}".`,
      );
    }
    seen.add(entry.key);
  }
}

export interface ValidatePriceListOptions {
  /** Known book size keys from the print catalog. */
  sizeKeys?: string[];
}

export function validatePriceList(
  priceList: PriceList,
  options: ValidatePriceListOptions = {},
): PricingIssue[] {
  const issues: PricingIssue[] = [];
  const knownSizes = options.sizeKeys ? new Set(options.sizeKeys) : null;

  if (priceList.papers.length === 0) {
    push(issues, "error", "papers_empty", "papers", "At least one paper is required.");
  }
  if (priceList.bindings.length === 0) {
    push(issues, "error", "bindings_empty", "bindings", "At least one binding is required.");
  }
  if (priceList.covers.length === 0) {
    push(issues, "error", "covers_empty", "covers", "At least one cover is required.");
  }

  duplicateKeys(issues, priceList.papers, "papers", "paper");
  duplicateKeys(issues, priceList.bindings, "bindings", "binding");
  duplicateKeys(issues, priceList.covers, "covers", "cover");
  duplicateKeys(issues, priceList.extras, "extras", "extra");

  for (const paper of priceList.papers) {
    if (paper.name.trim().length === 0) {
      push(
        issues,
        "error",
        "paper_name_required",
        `papers.${paper.key}.name`,
        "Paper name is required.",
      );
    }
    if (!Number.isInteger(paper.gsm) || paper.gsm < 40 || paper.gsm > 1000) {
      push(
        issues,
        "error",
        "paper_gsm_invalid",
        `papers.${paper.key}.gsm`,
        "Paper weight must be 40–1000 gsm.",
      );
    }
    if (paper.active && Object.keys(paper.prices).length === 0) {
      push(
        issues,
        "warning",
        "paper_no_prices",
        `papers.${paper.key}.prices`,
        `${paper.name} has no size prices.`,
      );
    }
    if (knownSizes) {
      for (const sizeKey of Object.keys(paper.prices)) {
        if (!knownSizes.has(sizeKey)) {
          push(
            issues,
            "warning",
            "paper_unknown_size",
            `papers.${paper.key}.prices.${sizeKey}`,
            `Price references unknown size "${sizeKey}".`,
          );
        }
      }
      if (paper.active) {
        for (const sizeKey of knownSizes) {
          if (!paper.prices[sizeKey]) {
            push(
              issues,
              "warning",
              "paper_missing_size",
              `papers.${paper.key}.prices.${sizeKey}`,
              `${paper.name} has no price for ${sizeKey}.`,
            );
          }
        }
      }
    }
    for (const [sizeKey, price] of Object.entries(paper.prices)) {
      checkMinor(
        issues,
        price.sheetMinor,
        `papers.${paper.key}.prices.${sizeKey}.sheetMinor`,
        "Sheet price",
      );
      if (price.spreadMinor !== null) {
        checkMinor(
          issues,
          price.spreadMinor,
          `papers.${paper.key}.prices.${sizeKey}.spreadMinor`,
          "Spread override price",
        );
      }
    }
  }

  for (const bindingKey of projectBindingKeys) {
    const matching = priceList.bindings.filter(
      (entry) => entry.projectBinding === bindingKey && entry.active,
    );
    if (matching.length === 0) {
      push(
        issues,
        "error",
        "binding_missing",
        `bindings.${bindingKey}`,
        `At least one active price binding is required for ${bindingKey}.`,
      );
    }
    const defaults = matching.filter((entry) => entry.isDefault);
    if (defaults.length > 1) {
      push(
        issues,
        "error",
        "binding_multiple_defaults",
        `bindings.${bindingKey}`,
        `Only one default price binding is allowed for ${bindingKey}.`,
      );
    }
    if (matching.length > 0 && defaults.length === 0) {
      push(
        issues,
        "warning",
        "binding_no_default",
        `bindings.${bindingKey}`,
        `No default binding is marked for ${bindingKey}; the first active option is used.`,
      );
    }
  }
  for (const binding of priceList.bindings) {
    checkMinor(issues, binding.baseFeeMinor, `bindings.${binding.key}.baseFeeMinor`, "Binding fee");
    if (binding.minPages < 4 || binding.maxPages > 400 || binding.minPages > binding.maxPages) {
      push(
        issues,
        "error",
        "binding_page_range_invalid",
        `bindings.${binding.key}`,
        "Binding page range must fit within 4–400 and have a minimum no larger than the maximum.",
      );
    }
    if (!Number.isInteger(binding.pageStep) || binding.pageStep < 1 || binding.pageStep > 20) {
      push(
        issues,
        "error",
        "binding_page_step_invalid",
        `bindings.${binding.key}.pageStep`,
        "Binding page step must be a whole number from 1 to 20.",
      );
    }
  }

  for (const coverKey of projectCoverKeys) {
    const matching = priceList.covers.filter(
      (entry) => entry.projectCover === coverKey && entry.active,
    );
    if (matching.length === 0) {
      push(
        issues,
        "error",
        "cover_missing",
        `covers.${coverKey}`,
        `At least one active cover price is required for ${coverKey}.`,
      );
    }
    const defaults = matching.filter((entry) => entry.isDefault);
    if (defaults.length > 1) {
      push(
        issues,
        "error",
        "cover_multiple_defaults",
        `covers.${coverKey}`,
        `Only one default cover price is allowed for ${coverKey}.`,
      );
    }
    if (matching.length > 0 && defaults.length === 0) {
      push(
        issues,
        "warning",
        "cover_no_default",
        `covers.${coverKey}`,
        `No default cover is marked for ${coverKey}; the first active option is used.`,
      );
    }
  }
  for (const cover of priceList.covers) {
    checkMinor(issues, cover.feeMinor, `covers.${cover.key}.feeMinor`, "Cover fee");
  }

  if (!pricingBasisValues.includes(priceList.premiumBoard.basis)) {
    push(
      issues,
      "error",
      "premium_board_basis_invalid",
      "premiumBoard.basis",
      "Premium board basis is not supported.",
    );
  }
  checkMinor(
    issues,
    priceList.premiumBoard.rateMinor,
    "premiumBoard.rateMinor",
    "Premium board rate",
  );
  if (priceList.premiumBoard.enabled && priceList.premiumBoard.rateMinor === 0) {
    push(
      issues,
      "warning",
      "premium_board_free",
      "premiumBoard.rateMinor",
      "Premium board is enabled at no charge.",
    );
  }

  for (const extra of priceList.extras) {
    if (!pricingBasisValues.includes(extra.basis)) {
      push(
        issues,
        "error",
        "extra_basis_invalid",
        `extras.${extra.key}.basis`,
        "Extra pricing basis is not supported.",
      );
    }
    checkMinor(issues, extra.priceMinor, `extras.${extra.key}.priceMinor`, "Extra price");
    if (extra.name.trim().length === 0) {
      push(
        issues,
        "error",
        "extra_name_required",
        `extras.${extra.key}.name`,
        "Extra name is required.",
      );
    }
  }

  if (!pricingRoundingModes.includes(priceList.settings.rounding)) {
    push(
      issues,
      "error",
      "rounding_invalid",
      "settings.rounding",
      "Rounding mode is not supported.",
    );
  }
  __checkSettings(issues, priceList);
  if (!priceList.settings.pricesReviewed) {
    push(
      issues,
      "warning",
      "prices_unreviewed",
      "settings.pricesReviewed",
      "Prices are marked as unreviewed placeholders; the production launch gate will block until reviewed.",
    );
  }

  return issues;
}

function __checkSettings(issues: PricingIssue[], priceList: PriceList): void {
  const { settings } = priceList;
  if (
    !Number.isInteger(settings.depositPercent) ||
    !Number.isInteger(settings.balancePercent) ||
    settings.depositPercent < 0 ||
    settings.depositPercent > 100 ||
    settings.balancePercent < 0 ||
    settings.balancePercent > 100
  ) {
    push(
      issues,
      "error",
      "deposit_percent_invalid",
      "settings.depositPercent",
      "Deposit and balance percentages must be whole numbers from 0 to 100.",
    );
  } else if (settings.depositPercent + settings.balancePercent !== 100) {
    push(
      issues,
      "error",
      "deposit_balance_mismatch",
      "settings.depositPercent",
      "Deposit and balance percentages must add up to 100.",
    );
  }
  if (!/^[A-Z]{3}$/.test(settings.currency)) {
    push(
      issues,
      "error",
      "currency_invalid",
      "settings.currency",
      "Currency must be a three-letter uppercase ISO code.",
    );
  }
  if (settings.locale.trim().length < 2) {
    push(issues, "error", "locale_invalid", "settings.locale", "Locale is required.");
  }
}

export function hasValidationErrors(issues: PricingIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}
