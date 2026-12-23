import { Button, Card } from "@photobook/ui";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { TemplateMediaFields } from "@/components/admin/template-media-fields";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type {
  AdminTemplateDetail,
  AdminTemplateVersion,
  TemplateAsset,
} from "@/lib/admin-template-api";

interface TaxonomyResponse {
  groups: Array<{ id: string; name: string; slug: string; kind: "group" | "subgroup" }>;
  series: Array<{ id: string; name: string; slug: string }>;
}

interface AssetsResponse {
  items: TemplateAsset[];
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function lines(value: FormDataEntryValue | null): string[] {
  return String(value ?? "")
    .split(/\r?\n|,/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

async function updateTemplateAction(id: string, formData: FormData) {
  "use server";
  const session = await requireStaffShell();
  const body: Record<string, unknown> = {};
  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const coverAssetId = String(formData.get("coverAssetId") ?? "").trim();
  const coverAlt = String(formData.get("coverAlt") ?? "").trim();
  const coverFocusX = Math.round(Number(formData.get("coverFocusX") ?? 50));
  const coverFocusY = Math.round(Number(formData.get("coverFocusY") ?? 50));
  const galleryAssets = (() => {
    try {
      const value = JSON.parse(String(formData.get("galleryAssets") ?? "[]")) as unknown;
      if (!Array.isArray(value)) return [];
      return value
        .filter(
          (entry): entry is { assetId: string; alt: string; focusX: number; focusY: number } =>
            Boolean(entry) &&
            typeof entry === "object" &&
            typeof (entry as { assetId?: unknown }).assetId === "string" &&
            typeof (entry as { alt?: unknown }).alt === "string",
        )
        .map((entry) => ({
          assetId: entry.assetId,
          alt: entry.alt.trim(),
          focusX: Math.max(0, Math.min(100, Math.round(Number(entry.focusX ?? 50)))),
          focusY: Math.max(0, Math.min(100, Math.round(Number(entry.focusY ?? 50)))),
        }));
    } catch {
      return [];
    }
  })();
  const currency = String(formData.get("currency") ?? "ETB")
    .trim()
    .toUpperCase();
  const translationKey = String(formData.get("translationKey") ?? "").trim();
  const seriesId = String(formData.get("seriesId") ?? "").trim();
  const priceFromMinor = Math.round(Number(formData.get("priceFromMinor") ?? 0));
  const minPages = Math.round(Number(formData.get("minPages") ?? 4));
  const maxPages = Math.round(Number(formData.get("maxPages") ?? 400));
  if (!name || !slug) {
    redirect(`/admin/templates/${id}?error=Name%20and%20slug%20are%20required.`);
  }
  if (!Number.isFinite(priceFromMinor) || priceFromMinor < 0) {
    redirect(`/admin/templates/${id}?error=Price%20must%20be%20a%20non-negative%20amount.`);
  }
  if (
    !Number.isFinite(minPages) ||
    !Number.isFinite(maxPages) ||
    minPages < 4 ||
    maxPages < minPages
  ) {
    redirect(
      `/admin/templates/${id}?error=Page%20limits%20must%20satisfy%204%20%3C%3D%20min%20%3C%3D%20max.`,
    );
  }
  if (galleryAssets.some((entry) => !entry.alt)) {
    redirect(`/admin/templates/${id}?error=Every%20gallery%20image%20needs%20alt%20text.`);
  }
  if (coverAssetId && !coverAlt) {
    redirect(`/admin/templates/${id}?error=Add%20alt%20text%20for%20the%20cover%20image.`);
  }
  body.name = name;
  body.slug = slug;
  body.description = description || null;
  body.coverAssetId = coverAssetId || null;
  body.coverAlt = coverAlt || null;
  body.coverFocusX = Number.isFinite(coverFocusX) ? coverFocusX : 50;
  body.coverFocusY = Number.isFinite(coverFocusY) ? coverFocusY : 50;
  body.galleryAssets = galleryAssets;
  body.currency = currency;
  body.translationKey = translationKey || null;
  body.priceFromMinor = priceFromMinor;
  body.minPages = minPages;
  body.maxPages = maxPages;
  body.tags = lines(formData.get("tags"));
  body.availableSizes = lines(formData.get("availableSizes"));
  body.availableBindings = lines(formData.get("availableBindings"));
  body.groupIds = formData.getAll("groupIds").map(String).filter(Boolean);
  body.assetIds = formData.getAll("assetIds").map(String).filter(Boolean);
  if (seriesId) body.seriesId = seriesId;
  const featured = formData.get("featured") === "on";
  if (session.role === "admin") body.featured = featured;

  const result = await adminApi<AdminTemplateDetail>(`/v1/admin/templates/${id}`, {
    method: "PATCH",
    body,
  });
  if (!result.ok) {
    redirect(
      `/admin/templates/${id}?error=${encodeURIComponent(result.detail ?? "Could not save the template.")}`,
    );
  }
  revalidatePath(`/admin/templates/${id}`);
  revalidatePath("/admin/templates");
  revalidatePath(`/templates/${slug}`);
  redirect(`/admin/templates/${id}?message=Template%20details%20saved.`);
}

async function versionAction(id: string, formData: FormData) {
  "use server";
  await requireStaffShell();
  const action = String(formData.get("versionAction") ?? "");
  const version = Number(formData.get("version") ?? 0);
  const result = await adminApi(`/v1/admin/templates/${id}/${action}`, {
    method: "POST",
    body:
      action === "rollback"
        ? { version, changeSummary: `Restored version ${version}` }
        : action === "publish"
          ? { changeSummary: `Published version ${version}` }
          : {},
  });
  revalidatePath(`/admin/templates/${id}`);
  revalidatePath("/admin/templates");
  revalidatePath("/templates");
  if (!result.ok) {
    redirect(
      `/admin/templates/${id}?error=${encodeURIComponent(result.detail ?? "Version action failed.")}`,
    );
  }
  redirect(`/admin/templates/${id}?message=${encodeURIComponent(`Version ${action} complete.`)}`);
}

async function deleteTemplateAction(id: string) {
  "use server";
  const session = await requireStaffShell();
  if (session.role !== "admin")
    redirect(`/admin/templates/${id}?error=Only%20admins%20can%20delete%20templates.`);
  const result = await adminApi<{ deleted: boolean; archived: boolean }>(
    `/v1/admin/templates/${id}`,
    {
      method: "DELETE",
    },
  );
  revalidatePath("/admin/templates");
  revalidatePath("/templates");
  if (!result.ok) {
    redirect(
      `/admin/templates/${id}?error=${encodeURIComponent(result.detail ?? "Could not delete the template.")}`,
    );
  }
  redirect(
    result.data?.archived
      ? "/admin/templates?message=Template%20has%20projects%20or%20history%2C%20so%20it%20was%20archived."
      : "/admin/templates?message=Template%20deleted.",
  );
}

async function duplicateAction(id: string, formData: FormData) {
  "use server";
  await requireStaffShell();
  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim();
  const titleFrom = String(formData.get("titleFrom") ?? "").trim();
  const titleTo = String(formData.get("titleTo") ?? "").trim();
  const place = String(formData.get("place") ?? "").trim();
  const accentColor = String(formData.get("accentColor") ?? "").trim();
  const seriesId = String(formData.get("seriesId") ?? "").trim();
  if (!name) redirect(`/admin/templates/${id}?error=Give%20the%20variant%20a%20name.`);
  const result = await adminApi<AdminTemplateDetail>(`/v1/admin/templates/${id}/duplicate`, {
    method: "POST",
    body: {
      name,
      ...(slug ? { slug } : {}),
      ...(titleFrom ? { titleFrom } : {}),
      ...(titleTo ? { titleTo } : {}),
      ...(place ? { place } : {}),
      ...(accentColor ? { accentColor } : {}),
      ...(seriesId ? { seriesId } : {}),
    },
  });
  revalidatePath("/admin/templates");
  if (!result.ok || !result.data) {
    redirect(
      `/admin/templates/${id}?error=${encodeURIComponent(result.detail ?? "Could not duplicate the template.")}`,
    );
  }
  redirect(`/admin/templates/${result.data.id}?message=Variant%20created%20as%20a%20draft.`);
}

export default async function AdminTemplateDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const session = await requireStaffShell();
  const { id } = await params;
  const query = await searchParams;
  const [result, taxonomy, assets] = await Promise.all([
    adminApi<AdminTemplateDetail>(`/v1/admin/templates/${id}`),
    adminApi<TaxonomyResponse>("/v1/admin/catalog/taxonomy"),
    adminApi<AssetsResponse>("/v1/admin/assets"),
  ]);
  if (!result.ok || !result.data) notFound();
  const template = result.data;
  const selectedGroups = new Set(template.groups.map((group) => group.id));
  const selectedAssets = new Set(template.assetIds);
  const olderVersions = template.versions.filter(
    (version) => version.version !== template.draftVersion?.version,
  );

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow={`Template · ${template.status}`}
        title={template.name}
        description="Edit storefront metadata, assign catalog groups and licensed assets, inspect versions and create variants. Publishing, price, visibility and featured changes require an admin step-up check."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/admin/templates/${template.id}/editor`}
              className="inline-flex min-h-11 items-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Open editor
            </Link>
            <a
              href={`/admin/templates/export?templateId=${template.id}`}
              className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
            >
              Export package
            </a>
            <Link
              href="/admin/templates"
              className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
            >
              Back to templates
            </Link>
          </div>
        }
      />

      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}
      {query.message ? <AdminNotice tone="success">{query.message}</AdminNotice> : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="p-5">
          <form action={updateTemplateAction.bind(null, template.id)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-ink-800">
                Name
                <input
                  name="name"
                  required
                  maxLength={120}
                  defaultValue={template.name}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Slug
                <input
                  name="slug"
                  required
                  maxLength={100}
                  defaultValue={template.slug}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800 sm:col-span-2">
                Description
                <textarea
                  name="description"
                  rows={3}
                  maxLength={2000}
                  defaultValue={template.description ?? ""}
                  className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Price from (minor units)
                <input
                  name="priceFromMinor"
                  type="number"
                  min={0}
                  step={1}
                  defaultValue={template.priceFromMinor}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Currency
                <input
                  name="currency"
                  maxLength={3}
                  minLength={3}
                  defaultValue={template.currency}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm uppercase"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Series
                <select
                  name="seriesId"
                  defaultValue={template.series.id}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                >
                  {taxonomy.data?.series.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium text-ink-800">
                Translation key
                <input
                  name="translationKey"
                  maxLength={160}
                  defaultValue={template.translationKey ?? ""}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Minimum pages
                <input
                  name="minPages"
                  type="number"
                  min={4}
                  max={400}
                  defaultValue={template.minPages}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Maximum pages
                <input
                  name="maxPages"
                  type="number"
                  min={4}
                  max={400}
                  defaultValue={template.maxPages}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Available sizes (comma or line separated)
                <textarea
                  name="availableSizes"
                  rows={2}
                  defaultValue={template.availableSizes.join("\n")}
                  className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800">
                Available bindings
                <textarea
                  name="availableBindings"
                  rows={2}
                  defaultValue={template.availableBindings.join("\n")}
                  className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm font-medium text-ink-800 sm:col-span-2">
                Tags
                <input
                  name="tags"
                  defaultValue={template.tags.join(", ")}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
            </div>

            <TemplateMediaFields
              assets={assets.data?.items ?? []}
              initialCoverAssetId={template.coverAssetId}
              initialCoverAlt={template.coverAlt}
              initialCoverFocusX={template.coverFocusX}
              initialCoverFocusY={template.coverFocusY}
              initialGalleryAssets={template.galleryAssets}
              {...(template.coverAssetId ? {} : { legacyCoverUrl: template.coverImageUrl })}
            />

            <fieldset className="rounded-lg border border-line p-3">
              <legend className="px-1 text-sm font-semibold text-ink-900">Catalog groups</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {taxonomy.data?.groups.map((group) => (
                  <label key={group.id} className="flex items-center gap-2 text-sm text-ink-800">
                    <input
                      type="checkbox"
                      name="groupIds"
                      value={group.id}
                      defaultChecked={selectedGroups.has(group.id)}
                    />
                    {group.kind === "subgroup" ? "↳ " : ""}
                    {group.name}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="rounded-lg border border-line p-3">
              <legend className="px-1 text-sm font-semibold text-ink-900">
                Licensed assets used by this template
              </legend>
              {assets.data?.items.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {assets.data.items.map((asset) => (
                    <label key={asset.id} className="flex items-start gap-2 text-sm text-ink-800">
                      <input
                        type="checkbox"
                        name="assetIds"
                        value={asset.id}
                        defaultChecked={selectedAssets.has(asset.id)}
                        className="mt-1"
                      />
                      <span>
                        {asset.name}
                        <span className="block text-[11px] text-ink-500">
                          {asset.kind} · {asset.licence}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-ink-600">
                  No assets registered. <Link href="/admin/assets">Add licensed assets</Link>.
                </p>
              )}
            </fieldset>

            <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
              <input
                type="checkbox"
                name="featured"
                defaultChecked={template.featured}
                disabled={session.role !== "admin"}
              />
              Featured on the storefront {session.role !== "admin" ? "(admin only)" : ""}
            </label>

            <div className="flex flex-wrap gap-2">
              <Button type="submit">Save template details</Button>
              <Link
                href={`/templates/${template.slug}`}
                className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
              >
                View storefront card
              </Link>
            </div>
          </form>
        </Card>

        <aside className="space-y-5">
          <Card className="p-5">
            <div className="relative aspect-[4/5] overflow-hidden rounded-lg border border-line bg-surface-muted">
              <Image
                src={template.coverImageUrl}
                alt={template.coverAlt ?? `${template.name} cover`}
                fill
                sizes="(min-width: 1024px) 22rem, 100vw"
                className="object-cover"
                style={{ objectPosition: `${template.coverFocusX}% ${template.coverFocusY}%` }}
              />
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Status</dt>
                <dd className="font-semibold text-ink-950">{template.status}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Published</dt>
                <dd className="font-medium text-ink-900">
                  {template.publishedVersion ? `v${template.publishedVersion.version}` : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Draft</dt>
                <dd className="font-medium text-ink-900">
                  {template.draftVersion ? `v${template.draftVersion.version}` : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Used by</dt>
                <dd className="font-medium text-ink-900">{template.usageCount} projects</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Last editor</dt>
                <dd className="font-medium text-ink-900">{template.lastEditedBy ?? "—"}</dd>
              </div>
            </dl>
          </Card>

          <Card className="p-5">
            <h2 className="font-serif text-lg font-semibold text-ink-950">Create a variant</h2>
            <p className="mt-1 text-xs text-ink-600">
              Duplicate this template as an editable draft. Dynamic fields can be rewritten in one
              step.
            </p>
            <form action={duplicateAction.bind(null, template.id)} className="mt-3 space-y-3">
              <label className="block text-xs font-semibold text-ink-700">
                Variant name
                <input
                  name="name"
                  required
                  maxLength={120}
                  defaultValue={`${template.name} — Variant`}
                  className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-ink-700">
                Slug (optional)
                <input
                  name="slug"
                  maxLength={100}
                  className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-ink-700">
                Series
                <select
                  name="seriesId"
                  className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                >
                  <option value="">Same series</option>
                  {taxonomy.data?.series.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold text-ink-700">
                  Replace title
                  <input
                    name="titleFrom"
                    maxLength={80}
                    placeholder="Old"
                    className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold text-ink-700">
                  With
                  <input
                    name="titleTo"
                    maxLength={80}
                    placeholder="New"
                    className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                  />
                </label>
              </div>
              <label className="block text-xs font-semibold text-ink-700">
                Place
                <input
                  name="place"
                  maxLength={80}
                  className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-ink-700">
                Accent colour
                <input
                  name="accentColor"
                  type="color"
                  defaultValue="#b85c38"
                  className="mt-1 h-10 w-full rounded-md border border-line bg-white px-1"
                />
              </label>
              <Button type="submit" variant="secondary" className="w-full">
                Create variant draft
              </Button>
            </form>
            {session.role === "admin" ? (
              <form
                action={deleteTemplateAction.bind(null, template.id)}
                className="mt-5 border-t border-line pt-4"
              >
                <ConfirmSubmitButton
                  variant="danger"
                  className="w-full"
                  message={`Delete ${template.name}? If it has published history or customer projects, it will be archived instead of removed.`}
                >
                  Delete template
                </ConfirmSubmitButton>
              </form>
            ) : null}
          </Card>
        </aside>
      </div>

      <Card className="p-5">
        <h2 className="font-serif text-xl font-semibold text-ink-950">Versions</h2>
        <p className="mt-1 text-sm text-ink-600">
          Published versions are immutable. Rollback copies an old version into a fresh published
          version and keeps the audit trail.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Template versions</caption>
            <thead className="border-b border-line text-xs uppercase tracking-[0.08em] text-ink-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Version
                </th>
                <th scope="col" className="px-3 py-2">
                  Status
                </th>
                <th scope="col" className="px-3 py-2">
                  Summary
                </th>
                <th scope="col" className="px-3 py-2">
                  Created
                </th>
                <th scope="col" className="px-3 py-2">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {template.versions.map((version: AdminTemplateVersion) => (
                <tr key={version.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-3 font-mono text-xs">v{version.version}</td>
                  <td className="px-3 py-3">
                    <span className="rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]">
                      {version.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-ink-700">
                    <span>{version.changeSummary ?? "—"}</span>
                    {version.diff ? (
                      <span className="mt-1 block text-[11px] text-ink-500">
                        {version.diff.fromVersion
                          ? `vs v${version.diff.fromVersion}: `
                          : "initial: "}
                        {version.diff.spreadsAdded > 0
                          ? `+${version.diff.spreadsAdded} spreads `
                          : ""}
                        {version.diff.spreadsRemoved > 0
                          ? `−${version.diff.spreadsRemoved} spreads `
                          : ""}
                        {version.diff.elementsAdded > 0
                          ? `+${version.diff.elementsAdded} elements `
                          : ""}
                        {version.diff.elementsRemoved > 0
                          ? `−${version.diff.elementsRemoved} elements `
                          : ""}
                        {version.diff.elementsChanged > 0
                          ? `${version.diff.elementsChanged} changed `
                          : ""}
                        {version.diff.themeChanged ? "theme changed " : ""}
                        {version.diff.pageCountDelta !== 0
                          ? `${version.diff.pageCountDelta > 0 ? "+" : ""}${version.diff.pageCountDelta} pages`
                          : ""}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-ink-600">{formatDate(version.createdAt)}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-2">
                      {version.status === "draft" ? (
                        <Link
                          href={`/admin/templates/${template.id}/editor`}
                          className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-xs font-medium text-ink-900 hover:bg-surface-muted"
                        >
                          Edit draft
                        </Link>
                      ) : null}
                      {version.status === "published" ? (
                        <form action={versionAction.bind(null, template.id)}>
                          <input type="hidden" name="version" value={version.version} />
                          <button
                            type="submit"
                            name="versionAction"
                            value="rollback"
                            className="border-amber-300 text-amber-900 hover:bg-amber-50 inline-flex min-h-9 items-center rounded-md border px-3 text-xs font-medium"
                          >
                            Roll back to this
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {olderVersions.length === 0 ? (
          <p className="mt-3 text-xs text-ink-500">
            Only the current draft/published versions exist.
          </p>
        ) : null}
      </Card>
    </div>
  );
}
