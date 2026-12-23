import type { Database } from "@photobook/db";
import { loadProductRules } from "@photobook/db/print-catalog";
import { readPrintSettings } from "@photobook/db/print-settings";
import { applyPrintSettings, configureProductRules } from "@photobook/projects";

/** Refreshes shared cover geometry constants from persisted print settings. */
export async function syncPrintSettings(db: Database | null): Promise<void> {
  if (!db) return;
  try {
    configureProductRules(await loadProductRules(db));
    applyPrintSettings(await readPrintSettings(db));
  } catch {
    // Allow tests and early boot paths without the settings table to keep defaults.
  }
}
