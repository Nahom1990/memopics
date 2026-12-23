export * from "./money";
export * from "./payments";

/** Placeholder for the pure quote engine (Phase 8). */
export const PRICING_PACKAGE = "@photobook/pricing" as const;

/**
 * The editor shows a price meter before the quote engine exists. Keep the
 * placeholder in the pricing package so Phase 8 can replace one seam.
 */
export function editorPricePlaceholder(input: {
  pageCount: number;
  binding: string;
  size?: string;
}) {
  return {
    status: "placeholder" as const,
    currency: "ETB" as const,
    amountSantim: null,
    label: "Quote at checkout",
    detail: `${input.pageCount} pages · ${input.binding}${input.size ? ` · ${input.size}` : ""}`,
  };
}
