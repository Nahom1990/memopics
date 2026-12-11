import { Button, Card } from "@photobook/ui";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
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
      licence,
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
        description="Every reusable photo, background, sticker, logo or font must carry a licence. Archived assets stay recorded but disappear from the picker."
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
            Public URL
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
          <label className="text-sm font-medium text-ink-800 sm:col-span-2">
            Tags (comma separated)
            <input
              name="tags"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <div className="sm:col-span-2">
            <Button type="submit">Register asset</Button>
          </div>
        </form>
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
                  <td className="px-4 py-3 text-xs text-ink-600">{formatDate(asset.createdAt)}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold uppercase text-ink-700">
                      {asset.isActive ? "active" : "archived"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <form action={toggleAssetAction}>
                      <input type="hidden" name="id" value={asset.id} />
                      <input type="hidden" name="active" value={String(!asset.isActive)} />
                      <Button type="submit" size="sm" variant="secondary">
                        {asset.isActive ? "Archive" : "Restore"}
                      </Button>
                    </form>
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
