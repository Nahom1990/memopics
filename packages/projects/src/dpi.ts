import { defaultProductRules, type ProductRules, type SizeKey } from "./rules";

export type DpiStatus = "good" | "caution" | "low";

export interface DpiResult {
  dpi: number;
  status: DpiStatus;
}

export function effectiveDpi(pixels: number, printedMm: number): number {
  if (pixels <= 0 || printedMm <= 0) return 0;
  return pixels / (printedMm / 25.4);
}

export function dpiStatus(dpi: number, rules: ProductRules = defaultProductRules): DpiStatus {
  if (dpi >= rules.dpi.good) return "good";
  if (dpi >= rules.dpi.caution) return "caution";
  return "low";
}

export function dpiForSize(
  widthPx: number,
  heightPx: number,
  size: SizeKey,
  rules: ProductRules = defaultProductRules,
): DpiResult {
  const rule = rules.sizes.find((entry) => entry.key === size);
  if (!rule) return { dpi: 0, status: "low" };
  const horizontal = effectiveDpi(widthPx, rule.trimWidthMm);
  const vertical = effectiveDpi(heightPx, rule.trimHeightMm);
  const dpi = Math.floor(Math.min(horizontal, vertical));
  return { dpi, status: dpiStatus(dpi, rules) };
}

export function dpiForAllSizes(
  widthPx: number,
  heightPx: number,
  rules: ProductRules = defaultProductRules,
): Record<SizeKey, DpiResult> {
  return Object.fromEntries(
    rules.sizes.map((size) => [size.key, dpiForSize(widthPx, heightPx, size.key, rules)]),
  ) as Record<SizeKey, DpiResult>;
}
