import { Button, Card } from "@photobook/ui";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type { TemplateAsset } from "@/lib/admin-template-api";

interface AssetsResponse {
  items: TemplateAsset[];
}

function tags(value: FormDataEntryValue | null): string[] {
  return String(value ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function numberOrNull(value: FormDataEntryValue | null): number | null {
  const number = Number(value ?? "");
  return Number.isFinite(number) && number > 0 ? Math.round(number) : null;
}

async function updateAssetAction(id: string, formData: FormData) {
  "use server";
  await requireStaffShell();
  const name = String(formData.get("name") ?? "").trim();
  const licence = String(formData.get("licence") ?? "").trim();
  const url = String(formData.get("url") ?? "").trim();
  const mimeType = String(formData.get("mimeType") ?? "").trim();
  const licenceUrl = String(formData.get("licenceUrl") ?? "").trim();
  const attribution = String(formData.get("attribution") ?? "").trim();
  const sizeBytes = Math.max(0, Math.round(Number(formData.get("sizeBytes") ?? 0)));
  if (!name || !licence || !url || !mimeType) {
    redirect(
      `/admin/assets/${id}?error=Name%2C%20URL%2C%20MIME%20type%20and%20licence%20are%20required.`,
    );
  }
  const result = await adminApi<TemplateAsset>(`/v1/admin/assets/${id}`, {
    method: "PATCH",
    body: {
      name,
      licence,
      url,
      mimeType,
      sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
      widthPx: numberOrNull(formData.get("widthPx")),
      heightPx: numberOrNull(formData.get("heightPx")),
      ...(licenceUrl ? { licenceUrl } : { licenceUrl: null }),
      ...(attribution ? { attribution } : { attribution: null }),
      tags: tags(formData.get("tags")),
      publicUse: formData.get("publicUse") === "on",
      isActive: formData.get("isActive") === "on",
    },
  });
  revalidatePath("/admin/assets");
  revalidatePath(`/admin/assets/${id}`);
  if (!result.ok) {
    redirect(
      `/admin/assets/${id}?error=${encodeURIComponent(result.detail ?? "Could not update the asset.")}`,
    );
  }
  redirect(`/admin/assets/${id}?message=Asset%20updated.`);
}

async function deleteAssetAction(id: string) {
  "use server";
  const session = await requireStaffShell();
  if (session.role !== "admin")
    redirect(`/admin/assets/${id}?error=Only%20admins%20can%20delete%20assets.`);
  const result = await adminApi<{ archived: boolean; usageCount: number }>(
    `/v1/admin/assets/${id}`,
    { method: "DELETE" },
  );
  revalidatePath("/admin/assets");
  if (!result.ok) {
    redirect(
      `/admin/assets/${id}?error=${encodeURIComponent(result.detail ?? "Could not delete the asset.")}`,
    );
  }
  redirect(
    result.data?.archived
      ? "/admin/assets?message=Asset%20is%20still%20used%20by%20a%20template%2C%20so%20it%20was%20archived."
      : "/admin/assets?message=Asset%20deleted.",
  );
}

export default async function AdminAssetDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const session = await requireStaffShell();
  const { id } = await params;
  const query = await searchParams;
  const list = await adminApi<AssetsResponse>("/v1/admin/assets");
  const asset = list.data?.items.find((entry) => entry.id === id);
  if (!asset) notFound();

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow={`Asset · ${asset.kind}`}
        title={asset.name}
        description="Licence and public-use changes are audited. Publishing is blocked when a linked asset is unlicensed, inactive or not cleared for customer books."
        actions={
          <Link
            href="/admin/assets"
            className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
          >
            Back to assets
          </Link>
        }
      />
      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}
      {query.message ? <AdminNotice tone="success">{query.message}</AdminNotice> : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="p-5">
          <form
            action={updateAssetAction.bind(null, asset.id)}
            className="grid gap-4 sm:grid-cols-2"
          >
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Name
              <input
                name="name"
                required
                maxLength={160}
                defaultValue={asset.name}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Public URL
              <input
                name="url"
                required
                type="url"
                defaultValue={asset.url}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence
              <input
                name="licence"
                required
                maxLength={160}
                defaultValue={asset.licence}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence URL
              <input
                name="licenceUrl"
                type="url"
                defaultValue={asset.licenceUrl ?? ""}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Attribution
              <input
                name="attribution"
                maxLength={300}
                defaultValue={asset.attribution ?? ""}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              MIME type
              <input
                name="mimeType"
                required
                maxLength={120}
                defaultValue={asset.mimeType}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Size (bytes)
              <input
                name="sizeBytes"
                type="number"
                min={0}
                defaultValue={asset.sizeBytes}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Width (px)
              <input
                name="widthPx"
                type="number"
                min={1}
                defaultValue={asset.widthPx ?? ""}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Height (px)
              <input
                name="heightPx"
                type="number"
                min={1}
                defaultValue={asset.heightPx ?? ""}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Tags (comma separated)
              <input
                name="tags"
                defaultValue={asset.tags.map(String).join(", ")}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="flex items-start gap-2 text-sm font-medium text-ink-800">
              <input
                type="checkbox"
                name="publicUse"
                defaultChecked={asset.publicUse}
                className="mt-1 h-4 w-4"
              />
              Cleared for public/customer use
            </label>
            <label className="flex items-start gap-2 text-sm font-medium text-ink-800">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked={asset.isActive}
                className="mt-1 h-4 w-4"
              />
              Active in pickers and publishing
            </label>
            <div className="sm:col-span-2">
              <Button type="submit">Save asset</Button>
            </div>
          </form>
        </Card>

        <aside className="space-y-5">
          <Card className="p-5">
            {asset.mimeType.includes("svg") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={asset.url}
                alt={asset.name}
                className="aspect-square w-full rounded-lg border border-line bg-surface-muted object-contain p-4"
              />
            ) : (
              <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-surface-muted">
                <Image
                  src={asset.url}
                  alt={asset.name}
                  fill
                  sizes="22rem"
                  className="object-contain p-4"
                />
              </div>
            )}
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Usage</dt>
                <dd className="font-medium text-ink-900">{asset.usageCount} templates</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Public use</dt>
                <dd className="font-medium text-ink-900">{asset.publicUse ? "Yes" : "No"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Sanitised</dt>
                <dd className="font-medium text-ink-900">
                  {asset.sanitised ? "Yes" : "Not needed"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">State</dt>
                <dd className="font-medium text-ink-900">
                  {asset.isActive ? "Active" : "Archived"}
                </dd>
              </div>
            </dl>
            {session.role === "admin" ? (
              <form
                action={deleteAssetAction.bind(null, asset.id)}
                className="mt-5 border-t border-line pt-4"
              >
                <ConfirmSubmitButton
                  variant="danger"
                  message={`Delete ${asset.name}? If any template still uses it, the asset will be archived instead of deleted.`}
                >
                  Delete asset
                </ConfirmSubmitButton>
              </form>
            ) : null}
          </Card>
        </aside>
      </div>
    </div>
  );
}
