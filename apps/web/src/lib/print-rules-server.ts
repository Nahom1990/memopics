import "server-only";

import { loadProductRules, readPrintCatalog } from "@photobook/db/print-catalog";
import { computePrintabilityMatrix, matrixKey } from "@photobook/document";
import {
  configureProductRules,
  getProductRules,
  publicProductRules,
  type ProductRules,
} from "@photobook/projects";
import { getDatabase } from "@photobook/db";

export interface ServerCatalogState {
  rules: ProductRules;
  publicRules: Record<string, unknown>;
  availability: Record<string, boolean>;
}

export async function loadPrintCatalogState(): Promise<ServerCatalogState> {
  let rules: ProductRules;
  let combinations: Awaited<ReturnType<typeof readPrintCatalog>>["combinations"] = [];
  try {
    const db = getDatabase().db;
    rules = await loadProductRules(db);
    configureProductRules(rules);
    combinations = (await readPrintCatalog(db)).combinations;
  } catch {
    rules = getProductRules();
  }
  const matrix = computePrintabilityMatrix(rules);
  const enabled = new Set(
    combinations
      .filter((entry) => entry.enabled)
      .map((entry) => matrixKey(entry.sizeKey, entry.bindingKey, entry.coverKey)),
  );
  const availability = Object.fromEntries(
    Object.entries(matrix)
      .filter(([, result]) => result.applicable)
      .map(([key, result]) => [key, result.printable && enabled.has(key)]),
  );
  return {
    rules,
    publicRules: publicProductRules(rules) as unknown as Record<string, unknown>,
    availability,
  };
}
