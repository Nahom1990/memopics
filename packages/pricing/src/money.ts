export interface CurrencyConfig {
  /** ISO 4217 code, for example ETB. */
  currency: string;
  /** BCP 47 locale used for Intl formatting, for example en-ET. */
  locale: string;
}

export const DEFAULT_CURRENCY: CurrencyConfig = {
  currency: "ETB",
  locale: "en-ET",
};

export const ETB: CurrencyConfig = DEFAULT_CURRENCY;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

function assertSafeMinorUnits(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new MoneyError("Money amounts must be safe integers in minor units.");
  }
}

function fractionDigitsFor(currency: string, locale: string): number {
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  });
  return formatter.resolvedOptions().maximumFractionDigits ?? 2;
}

/** Format integer minor units (santim for ETB) using Intl. */
export function formatMoney(
  amountMinor: number,
  config: CurrencyConfig = DEFAULT_CURRENCY,
): string {
  assertSafeMinorUnits(amountMinor);
  const digits = fractionDigitsFor(config.currency, config.locale);
  const factor = 10 ** digits;

  return new Intl.NumberFormat(config.locale, {
    style: "currency",
    currency: config.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / factor);
}

/**
 * Parse a human-entered decimal amount into integer minor units.
 * Accepts a plain decimal such as "1899.50"; does not guess locale separators.
 */
export function parseMoneyToMinor(
  value: string,
  config: CurrencyConfig = DEFAULT_CURRENCY,
): number {
  const trimmed = value.trim();
  const digits = fractionDigitsFor(config.currency, config.locale);

  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new MoneyError("Amount must be a positive decimal number.");
  }

  const [whole, fraction = ""] = trimmed.split(".");
  if (fraction.length > digits) {
    throw new MoneyError(`Amount must have at most ${digits} decimal places.`);
  }

  const factor = 10 ** digits;
  const wholeMinor = Number(whole) * factor;
  const fractionMinor = Number(fraction.padEnd(digits, "0"));
  const amountMinor = wholeMinor + fractionMinor;

  assertSafeMinorUnits(amountMinor);
  return amountMinor;
}

export interface DepositBalance {
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
}

/**
 * 75% deposit / 25% balance with integer minor units.
 * The balance absorbs any rounding remainder so the two parts always sum to total.
 */
export function splitDepositAndBalance(totalMinor: number): DepositBalance {
  assertSafeMinorUnits(totalMinor);
  if (totalMinor < 0) {
    throw new MoneyError("Order total cannot be negative.");
  }

  const depositMinor = Math.floor((totalMinor * 75) / 100);
  return {
    totalMinor,
    depositMinor,
    balanceMinor: totalMinor - depositMinor,
  };
}
