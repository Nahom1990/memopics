import { Button, Card } from "@photobook/ui";
import { getDatabase } from "@photobook/db";
import { PRINT_SETTINGS_KEY } from "@photobook/db/print-settings";
import { printSettingsSchema, resolvePrintSettings } from "@photobook/projects";
import { siteSettings } from "@photobook/db/schema";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { requireAdminShell } from "@/lib/admin-session";

async function savePrintSettingsAction(formData: FormData) {
  "use server";
  await requireAdminShell();
  const parsed = printSettingsSchema.safeParse({
    bindings: {
      hardcover: Number(formData.get("hardcover")),
      layflat: Number(formData.get("layflat")),
      wireo: 0,
    },
    minSpineTextWidthMm: Number(formData.get("minSpineTextWidthMm")),
  });
  if (!parsed.success) {
    redirect(
      "/admin/settings/print?error=Spine%20widths%20must%20be%20between%200%20and%20100%20mm.",
    );
  }
  const settings = resolvePrintSettings(parsed.data);
  const db = getDatabase().db;
  await db
    .insert(siteSettings)
    .values({
      key: PRINT_SETTINGS_KEY,
      value: settings,
      description: "Cover spine widths and minimum spine-text width in millimetres.",
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: settings,
        description: "Cover spine widths and minimum spine-text width in millimetres.",
        updatedAt: new Date(),
      },
    });
  revalidatePath("/admin/settings/print");
  revalidatePath("/api/print-settings");
  redirect("/admin/settings/print?message=Print%20settings%20saved.");
}

export default async function AdminPrintSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  await requireAdminShell();
  const query = await searchParams;
  const rows = await getDatabase()
    .db.select({ key: siteSettings.key, value: siteSettings.value })
    .from(siteSettings);
  const settings = resolvePrintSettings(rows.find((row) => row.key === PRINT_SETTINGS_KEY)?.value);

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Print settings"
        title="Cover spine constants"
        description="The editor, cover wrap geometry, pre-flight and renderers must all derive spine width from these values. Changes apply to newly created covers; existing documents keep their stored geometry."
      />
      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}
      {query.message ? <AdminNotice tone="success">{query.message}</AdminNotice> : null}
      <div className="flex flex-wrap gap-3">
        <a
          className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface-raised px-4 text-sm font-semibold text-ink-900 hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          href="/admin/settings/print/sizes"
        >
          Sizes and printability matrix
        </a>
        <a
          className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface-raised px-4 text-sm font-semibold text-ink-900 hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          href="/admin/settings/print/equipment"
        >
          Equipment registry
        </a>
      </div>
      <Card className="max-w-2xl p-5">
        <form action={savePrintSettingsAction} className="grid gap-4">
          <label className="grid gap-1 text-xs font-semibold text-ink-700">
            Hardcover spine width (mm)
            <input
              name="hardcover"
              type="number"
              min={0}
              max={100}
              step={0.1}
              required
              defaultValue={settings.bindings.hardcover}
              className="min-h-11 rounded-md border border-line bg-white px-3 text-sm font-normal"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-ink-700">
            Perfect-bound / lay-flat spine width (mm)
            <input
              name="layflat"
              type="number"
              min={0}
              max={100}
              step={0.1}
              required
              defaultValue={settings.bindings.layflat}
              className="min-h-11 rounded-md border border-line bg-white px-3 text-sm font-normal"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-ink-700">
            Wire-O spine width (mm)
            <input
              type="number"
              value={0}
              disabled
              className="min-h-11 rounded-md border border-line bg-surface-muted px-3 text-sm font-normal"
            />
            <span className="font-normal text-ink-500">Wire-O has no printable spine.</span>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-ink-700">
            Minimum spine-text width (mm)
            <input
              name="minSpineTextWidthMm"
              type="number"
              min={0}
              max={100}
              step={0.1}
              required
              defaultValue={settings.minSpineTextWidthMm}
              className="min-h-11 rounded-md border border-line bg-white px-3 text-sm font-normal"
            />
            <span className="font-normal text-ink-500">
              Pre-flight warns below this width. Defaults to 6 mm.
            </span>
          </label>
          <div>
            <Button type="submit">Save print settings</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
