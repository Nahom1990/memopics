import { Button, Card } from "@photobook/ui";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { SanitiseSvgForm, type SanitiseSvgState } from "@/components/admin/sanitise-svg-form";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type { TemplateAsset } from "@/lib/admin-template-api";

interface AssetsResponse {
  items: TemplateAsset[];
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", { dateStyle: "medium" }).format(new Date(value));
}

async function createAssetAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const name = String(formData.get("name") ?? "").trim();
  const kind = String(formData.get("kind") ?? "sample_photo");
  const url = String(formData.get("url") ?? "").trim();
  const licence = String(formData.get("licence") ?? "").trim();
  const licenceUrl = String(formData.get("licenceUrl") ?? "").trim();
  const attribution = String(formData.get("attribution") ?? "").trim();
  const mimeType = String(formData.get("mimeType") ?? "image/webp").trim();
  const sizeBytes = Math.max(0, Math.round(Number(formData.get("sizeBytes") ?? 0)));
  const width = Number(formData.get("widthPx") ?? 0);
  const height = Number(formData.get("heightPx") ?? 0);
  const publicUse = formData.get("publicUse") === "on";
  const tags = String(formData.get("tags") ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 20);

  if (!name || !url || !licence) {
    redirect("/admin/assets?error=Name%2C%20URL%20and%20licence%20are%20required.");
  }

  const result = await adminApi<TemplateAsset>("/v1/admin/assets", {
    method: "POST",
    body: {
      name,
      kind,
      url,
      mimeType,
      sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
      ...(Number.isFinite(width) && width > 0 ? { widthPx: Math.round(width) } : {}),
      ...(Number.isFinite(height) && height > 0 ? { heightPx: Math.round(height) } : {}),
      licence,
      publicUse,
      ...(licenceUrl ? { licenceUrl } : {}),
      ...(attribution ? { attribution } : {}),
      tags,
    },
  });
  if (!result.ok) {
    redirect(`/admin/assets?error=${encodeURIComponent(result.detail ?? "Could not add asset.")}`);
  }
  revalidatePath("/admin/assets");
  redirect("/admin/assets?message=Asset%20registered.");
}

async function toggleAssetAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const id = String(formData.get("id") ?? "");
  const active = String(formData.get("active") ?? "") === "true";
  if (!id) redirect("/admin/assets?error=Missing%20asset.");
  const result = await adminApi<TemplateAsset>(`/v1/admin/assets/${id}`, {
    method: "PATCH",
    body: { isActive: active },
  });
  if (!result.ok) {
    redirect(
      `/admin/assets?error=${encodeURIComponent(result.detail ?? "Could not update asset.")}`,
    );
  }
  revalidatePath("/admin/assets");
  redirect("/admin/assets?message=Asset%20updated.");
}

async function sanitiseSvgAction(
  _state: SanitiseSvgState,
  formData: FormData,
): Promise<SanitiseSvgState> {
  "use server";
  await requireStaffShell();
  const svg = String(formData.get("svg") ?? "").trim();
  if (!svg) return { error: "Paste an SVG first." };
  const result = await adminApi<{ svg: string; removed: string[] }>(
    "/v1/admin/assets/sanitise-svg",
    { method: "POST", body: { svg } },
  );
  if (!result.ok || !result.data) {
    return { error: result.detail ?? "Could not sanitise this SVG." };
  }
  return { svg: result.data.svg, removed: result.data.removed };
}

export default async function AdminAssetsPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; error?: string; message?: string }>;
}) {
  await requireStaffShell();
  const query = await searchParams;
  const suffix = query.kind ? `?kind=${encodeURIComponent(query.kind)}` : "";
  const result = await adminApi<AssetsResponse>(`/v1/admin/assets${suffix}`);

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Catalog"
        title="Asset library"
        description="Every reusable photo, background, sticker, logo or font must carry a licence. Mark public use only when the asset may appear in customer books. Publishing blocks unlicensed, inactive or non-public linked assets."
      />

      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}
      {query.message ? <AdminNotice tone="success">{query.message}</AdminNotice> : null}

      <details className="rounded-xl border border-line bg-surface-raised p-4" open>
        <summary className="cursor-pointer text-sm font-semibold text-ink-950">
          Register an asset
        </summary>
        <form action={createAssetAction} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-ink-800">
            Name
            <input
              name="name"
              required
              maxLength={160}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Kind
            <select
              name="kind"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            >
              <option value="sample_photo">Sample photo</option>
              <option value="background">Background</option>
              <option value="sticker">Sticker</option>
              <option value="logo">Logo</option>
              <option value="font">Font</option>
            </select>
          </label>
          <label className="text-sm font-medium text-ink-800 sm:col-span-2">
            Public CDN URL
            <input
              name="url"
              required
              type="url"
              placeholder="https://cdn.example.com/asset.webp"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Licence
            <input
              name="licence"
              required
              maxLength={160}
              placeholder="CC BY 4.0 / studio-owned"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Licence URL
            <input
              name="licenceUrl"
              type="url"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Attribution
            <input
              name="attribution"
              maxLength={300}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            MIME type
            <input
              name="mimeType"
              defaultValue="image/webp"
              maxLength={120}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Size (bytes)
            <input
              name="sizeBytes"
              type="number"
              min={0}
              defaultValue={0}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium text-ink-800">
              Width (px)
              <input
                name="widthPx"
                type="number"
                min={1}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Height (px)
              <input
                name="heightPx"
                type="number"
                min={1}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
          </div>
          <label className="text-sm font-medium text-ink-800 sm:col-span-2">
            Tags (comma separated)
            <input
              name="tags"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="flex items-start gap-2 text-sm font-medium text-ink-800 sm:col-span-2">
            <input type="checkbox" name="publicUse" defaultChecked className="mt-1 h-4 w-4" />
            Cleared for public/customer use. Uncheck for internal-only reference art.
          </label>
          <div className="sm:col-span-2">
            <Button type="submit">Register asset</Button>
          </div>
        </form>
      </details>

      <details className="rounded-xl border border-line bg-surface-raised p-4">
        <summary className="cursor-pointer text-sm font-semibold text-ink-950">
          Sanitise an SVG before registering it
        </summary>
        <SanitiseSvgForm action={sanitiseSvgAction} />
      </details>

      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium text-ink-800">
          Filter by kind
          <select
            name="kind"
            defaultValue={query.kind ?? ""}
            className="mt-1 min-h-11 rounded-md border border-line bg-white px-3 text-sm"
          >
            <option value="">All assets</option>
            <option value="sample_photo">Sample photos</option>
            <option value="background">Backgrounds</option>
            <option value="sticker">Stickers</option>
            <option value="logo">Logos</option>
            <option value="font">Fonts</option>
          </select>
        </label>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>

      {!result.ok || !result.data ? (
        <AdminNotice tone="error">{result.detail}</AdminNotice>
      ) : result.data.items.length === 0 ? (
        <Card className="p-6">
          <p className="text-sm text-ink-700">No assets registered yet.</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface-raised">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Template assets and licences</caption>
            <thead className="border-b border-line bg-surface-muted text-xs uppercase tracking-[0.08em] text-ink-600">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Asset
                </th>
                <th scope="col" className="px-4 py-3">
                  Licence
                </th>
                <th scope="col" className="px-4 py-3">
                  Usage
                </th>
                <th scope="col" className="px-4 py-3">
                  Added
                </th>
                <th scope="col" className="px-4 py-3">
                  State
                </th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.data.items.map((asset) => (
                <tr key={asset.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink-950">{asset.name}</p>
                    <p className="text-xs text-ink-600">
                      {asset.kind} · {asset.mimeType}
                    </p>
                    <a
                      href={asset.url}
                      className="text-xs text-brand-800 underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open asset
                    </a>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-ink-900">{asset.licence}</p>
                    {asset.attribution ? (
                      <p className="text-xs text-ink-600">{asset.attribution}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-600">
                    {asset.usageCount} template{asset.usageCount === 1 ? "" : "s"}
                    <span className="mt-1 block">
                      {asset.publicUse ? "Public use" : "Internal only"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-600">{formatDate(asset.createdAt)}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold uppercase text-ink-700">
                      {asset.isActive ? "active" : "archived"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Link
                        href={`/admin/assets/${asset.id}`}
                        className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-xs font-medium text-ink-900 hover:bg-surface-muted"
                      >
                        Edit
                      </Link>
                      {asset.isActive ? (
                        <form action={toggleAssetAction}>
                          <input type="hidden" name="id" value={asset.id} />
                          <input type="hidden" name="active" value="false" />
                          <ConfirmSubmitButton
                            size="sm"
                            message={`Archive ${asset.name}? It disappears from asset pickers but keeps its licence record.`}
                          >
                            Archive
                          </ConfirmSubmitButton>
                        </form>
                      ) : (
                        <form action={toggleAssetAction}>
                          <input type="hidden" name="id" value={asset.id} />
                          <input type="hidden" name="active" value="true" />
                          <Button type="submit" size="sm" variant="secondary">
                            Restore
                          </Button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
