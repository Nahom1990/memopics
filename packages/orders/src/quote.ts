import type { QuoteResult } from "@photobook/pricing";

export interface OrderQuote extends Omit<QuoteResult, "depositMinor" | "balanceMinor"> {
  copies: number;
  depositPercent: number;
  balancePercent: number;
  depositMinor: number;
  balanceMinor: number;
}

/** Expand a single-book quote to the ordered copies and recompute the deposit split on the order total. */
export function expandQuoteForCopies(
  quote: QuoteResult,
  copies: number,
  depositPercent: number,
): OrderQuote {
  if (!Number.isInteger(copies) || copies < 1 || copies > 20) {
    throw new Error("Copies must be a whole number between 1 and 20.");
  }
  if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100) {
    throw new Error("Deposit percentage must be between 0 and 100.");
  }
  const subtotalMinor = quote.subtotalMinor * copies;
  const roundingMinor = quote.roundingMinor * copies;
  const totalMinor = quote.totalMinor * copies;
  if (![subtotalMinor, roundingMinor, totalMinor].every(Number.isSafeInteger)) {
    throw new Error("Order total exceeds the supported amount range.");
  }
  const depositMinor = Math.floor((totalMinor * depositPercent) / 100);
  return {
    ...quote,
    copies,
    subtotalMinor,
    roundingMinor,
    totalMinor,
    depositPercent,
    balancePercent: 100 - depositPercent,
    depositMinor,
    balanceMinor: totalMinor - depositMinor,
    lines: quote.lines.map((line) => ({
      ...line,
      quantity: line.quantity * copies,
      amountMinor: line.amountMinor * copies,
    })),
  };
}
