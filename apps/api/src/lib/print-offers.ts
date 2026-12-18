import { readPrintCatalog, loadProductRules } from "@photobook/db/print-catalog";
import { computePrintabilityMatrix, matrixKey } from "@photobook/document";
import {
  configureProductRules,
  getProductRules,
  getSize,
  validateProductConfig,
  type ProductConfig,
  type ProductRules,
} from "@photobook/projects";

import { HttpError } from "./http";

export interface PrintOfferState {
  rules: ProductRules;
  combinations: Array<{
    sizeKey: string;
    bindingKey: string;
    coverKey: string;
    enabled: boolean;
  }>;
}

export async function loadPrintOfferState(db: Parameters<typeof loadProductRules>[0]) {
  const rules = await loadProductRules(db);
  configureProductRules(rules);
  const catalog = await readPrintCatalog(db);
  return { rules, combinations: catalog.combinations } satisfies PrintOfferState;
}

export function combinationIsOfferable(
  config: Pick<ProductConfig, "size" | "binding" | "cover">,
  rules: ProductRules,
  combinations: Array<{ sizeKey: string; bindingKey: string; coverKey: string; enabled: boolean }>,
): {
  ok: boolean;
  reason: string;
  productionSnapshot?: Record<string, unknown>;
  sizeSnapshot?: Record<string, unknown>;
} {
  const configIssues = validateProductConfig({ ...config, pageCount: 24 }, rules).filter(
    (issue) =>
      issue.code !== "below_min_pages" &&
      issue.code !== "page_step" &&
      issue.code !== "above_max_pages",
  );
  if (configIssues.length > 0) {
    return { ok: false, reason: configIssues[0]!.message };
  }
  const matrix = computePrintabilityMatrix(rules);
  const result = matrix[matrixKey(config.size, config.binding, config.cover)];
  if (!result || !result.applicable) {
    return { ok: false, reason: "That size, binding and cover combination is not offered." };
  }
  const combination = combinations.find(
    (entry) =>
      entry.sizeKey === config.size &&
      entry.bindingKey === config.binding &&
      entry.coverKey === config.cover,
  );
  if (!combination?.enabled) {
    return { ok: false, reason: "That size, binding and cover is not currently offered." };
  }
  if (!result.printable) {
    return { ok: false, reason: "That combination cannot be printed with the current equipment." };
  }
  const size = getSize(config.size, rules);
  return {
    ok: true,
    reason: "",
    productionSnapshot: result.productionSnapshot as unknown as Record<string, unknown>,
    sizeSnapshot: structuredClone(size) as unknown as Record<string, unknown>,
  };
}

export function assertProductConfigOfferable(
  config: ProductConfig,
  rules: ProductRules,
  combinations: PrintOfferState["combinations"],
): { productionSnapshot: Record<string, unknown>; sizeSnapshot: Record<string, unknown> } {
  const validation = validateProductConfig(config, rules);
  if (validation.length > 0) {
    throw new HttpError(400, validation.map((issue) => issue.message).join(" "));
  }
  const offer = combinationIsOfferable(config, rules, combinations);
  if (!offer.ok) throw new HttpError(400, offer.reason);
  return {
    productionSnapshot: offer.productionSnapshot ?? {},
    sizeSnapshot: offer.sizeSnapshot ?? {},
  };
}

export function activeRules(): ProductRules {
  return getProductRules();
}
