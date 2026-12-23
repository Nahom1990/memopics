import { resolvePrintSettings, type PrintSettings } from "@photobook/projects";
import { eq } from "drizzle-orm";

import type { Database } from "./client";
import { siteSettings } from "./schema";

export const PRINT_SETTINGS_KEY = "print";

export async function readPrintSettings(db: Database): Promise<PrintSettings> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, PRINT_SETTINGS_KEY))
    .limit(1);
  return resolvePrintSettings(row?.value);
}
