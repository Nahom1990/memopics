import { getDatabase } from "@photobook/db";
import { readPrintSettings } from "@photobook/db/print-settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await readPrintSettings(getDatabase().db);
  return Response.json(settings, {
    headers: { "cache-control": "no-store" },
  });
}
