import { Button, Card } from "@photobook/ui";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { TemplatePackageTools } from "@/components/admin/template-package-tools";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type { AdminTemplateSummary } from "@/lib/admin-template-api";

interface TemplatesResponse {
  items: AdminTemplateSummary[];
  total: number;
  nextCursor: string | null;
}

interface TaxonomyResponse {
  groups: Array<{ id: string; name: string; kind: "group" | "subgroup" }>;
  series: Array<{
    id: string;
    key: string;
    slug: string;
    name: string;
    isActive: boolean;
  }>;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

async function createTemplateAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const seriesId = String(formData.get("seriesId") ?? "").trim();
  const rawPrice = Number(formData.get("priceFromMinor") ?? 0);
  const priceFromMinor = Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.round(rawPrice) : 0;
  if (!name) redirect("/admin/templates?error=Give%20the%20template%20a%20name.");

  const result = await adminApi<{ id: string }>("/v1/admin/templates", {
    method: "POST",
    body: {
      name,
      ...(slug ? { slug } : {}),
      ...(description ? { description } : {}),
      ...(seriesId ? { seriesId } : {}),
      priceFromMinor,
    },
  });
  if (!result.ok || !result.data) {
    redirect(
      `/admin/templates?error=${encodeURIComponent(result.detail ?? "Could not create the template.")}`,
    );
  }
  revalidatePath("/admin/templates");
  redirect(`/admin/templates/${result.data.id}/editor`);
}

async function templateAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const id = String(formData.get("id") ?? "");
  const action = String(formData.get("action") ?? "");
  if (!id || !action) redirect("/admin/templates?error=Missing%20template%20action.");

  const path =
    action === "delete" ? `/v1/admin/templates/${id}` : `/v1/admin/templates/${id}/${action}`;
  const result = await adminApi(path, {
    method: action === "delete" ? "DELETE" : "POST",
    ...(action === "unpublish" ? { body: { reason: "Hidden from the storefront" } } : {}),
  });
  revalidatePath("/admin/templates");
  revalidatePath("/templates");
  if (!result.ok) {
    redirect(
      `/admin/templates?error=${encodeURIComponent(result.detail ?? "Template action failed.")}`,
    );
  }
  redirect(`/admin/templates?message=${encodeURIComponent(`Template ${action} complete.`)}`);
}

async function bulkTemplateAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const ids = formData.getAll("ids").map(String).filter(Boolean);
  const action = String(formData.get("action") ?? "");
  if (ids.length === 0 || !["archive", "unpublish", "restore"].includes(action)) {
    redirect("/admin/templates?error=Select%20templates%20and%20a%20bulk%20action.");
  }
  const result = await adminApi("/v1/admin/templates/bulk", {
    method: "POST",
    body: { ids, action },
  });
  revalidatePath("/admin/templates");
  revalidatePath("/templates");
  if (!result.ok) {
    redirect(
      `/admin/templates?error=${encodeURIComponent(result.detail ?? "Bulk action failed.")}`,
    );
  }
  redirect(`/admin/templates?message=${encodeURIComponent(`${ids.length} templates updated.`)}`);
}

export default async function AdminTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    seriesId?: string;
    groupId?: string;
    featured?: string;
    sort?: string;
    cursor?: string;
    error?: string;
    message?: string;
  }>;
}) {
  await requireStaffShell();
  const query = await searchParams;
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.seriesId) params.set("seriesId", query.seriesId);
  if (query.groupId) params.set("groupId", query.groupId);
  if (query.featured) params.set("featured", query.featured);
  if (query.sort) params.set("sort", query.sort);
  if (query.cursor) params.set("cursor", query.cursor);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  const [result, taxonomy] = await Promise.all([
    adminApi<TemplatesResponse>(`/v1/admin/templates${suffix}`),
    adminApi<TaxonomyResponse>("/v1/admin/catalog/taxonomy"),
  ]);
  const nextParams = new URLSearchParams(params);
  if (result.data?.nextCursor) nextParams.set("cursor", result.data.nextCursor);
  const series = taxonomy.data?.series ?? [];
  const defaultSeriesId = (
    series.find((entry) => entry.slug === "custom" && entry.isActive) ??
    series.find((entry) => entry.slug === "custom") ??
    series.find((entry) => entry.isActive) ??
    series[0]
  )?.id;

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Catalog"
        title="Templates"
        description="Author slot-based templates, preview at 12–100 test photos and publish immutable versions. Designers draft and submit; admins publish, unpublish, archive and roll back."
      />

      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}
      {query.message ? <AdminNotice tone="success">{query.message}</AdminNotice> : null}

      <details className="rounded-xl border border-line bg-surface-raised p-4">
        <summary className="cursor-pointer text-sm font-semibold text-ink-950">
          Create a template draft
        </summary>
        <form action={createTemplateAction} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-ink-800">
            Name
            <input
              name="name"
              required
              maxLength={120}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Slug (optional)
            <input
              name="slug"
              maxLength={100}
              placeholder="my-template"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <div>
            <label className="text-sm font-medium text-ink-800">
              Series
              <select
                name="seriesId"
                required
                aria-describedby="template-series-help"
                defaultValue={defaultSeriesId ?? ""}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              >
                {series.length === 0 ? <option value="">No series available</option> : null}
                {series.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} ({entry.slug}){entry.isActive ? "" : " — inactive"}
                  </option>
                ))}
              </select>
            </label>
            <p id="template-series-help" className="mt-1 text-xs text-ink-600">
              Choose an existing catalog series. Create a new series under Catalog groups first.
            </p>
          </div>
          <label className="text-sm font-medium text-ink-800">
            Price from (ETB minor units)
            <input
              name="priceFromMinor"
              type="number"
              min={0}
              step={1}
              defaultValue={0}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800 sm:col-span-2">
            Description
            <textarea
              name="description"
              rows={3}
              maxLength={2000}
              className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm"
            />
          </label>
          <div className="sm:col-span-2">
            <Button type="submit">Create draft and open editor</Button>
          </div>
        </form>
      </details>

      <form
        method="get"
        className="grid gap-3 rounded-xl border border-line bg-surface-raised p-4 sm:grid-cols-2 lg:grid-cols-6"
        role="search"
      >
        <label className="text-sm font-medium text-ink-800 lg:col-span-2">
          Search
          <input
            name="q"
            defaultValue={query.q ?? ""}
            placeholder="Name, slug or description"
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
          />
        </label>
        <label className="text-sm font-medium text-ink-800">
          Status
          <select
            name="status"
            defaultValue={query.status ?? ""}
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
          >
            <option value="">All</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="unpublished">Unpublished</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <label className="text-sm font-medium text-ink-800">
          Series
          <select
            name="seriesId"
            defaultValue={query.seriesId ?? ""}
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
          >
            <option value="">All series</option>
            {taxonomy.data?.series.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-ink-800">
          Group
          <select
            name="groupId"
            defaultValue={query.groupId ?? ""}
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
          >
            <option value="">All groups</option>
            {taxonomy.data?.groups.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.kind === "subgroup" ? "↳ " : ""}
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-ink-800">
          Sort
          <select
            name="sort"
            defaultValue={query.sort ?? "sort"}
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
          >
            <option value="sort">Catalog order</option>
            <option value="name">Name</option>
            <option value="updated">Recently updated</option>
            <option value="usage">Most used</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
          <input
            type="checkbox"
            name="featured"
            value="true"
            defaultChecked={query.featured === "true"}
          />
          Featured only
        </label>
        <div className="flex items-end gap-2 lg:col-span-2">
          <Button type="submit" variant="secondary">
            Apply filters
          </Button>
          <Link
            href="/admin/templates"
            className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-ink-700 hover:bg-surface-muted"
          >
            Reset
          </Link>
        </div>
      </form>

      <form
        id="bulk-templates"
        action={bulkTemplateAction}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface-raised p-4"
      >
        <p className="text-sm font-semibold text-ink-950">Bulk actions</p>
        <label className="text-xs font-medium text-ink-700">
          <span className="sr-only">Bulk action</span>
          <select
            name="action"
            className="min-h-10 rounded-md border border-line bg-white px-3 text-sm"
            defaultValue="unpublish"
          >
            <option value="unpublish">Unpublish</option>
            <option value="archive">Archive</option>
            <option value="restore">Restore to draft</option>
          </select>
        </label>
        <ConfirmSubmitButton
          variant="secondary"
          message="Apply this bulk action to the selected templates? Archive and unpublish immediately affect the storefront."
        >
          Apply to selected
        </ConfirmSubmitButton>
        <p className="text-xs text-ink-500">Select templates with the checkboxes below.</p>
      </form>

      {!result.ok || !result.data ? (
        <AdminNotice tone="error">{result.detail}</AdminNotice>
      ) : result.data.items.length === 0 ? (
        <Card className="p-6">
          <p className="text-sm text-ink-700">No templates match this view.</p>
        </Card>
      ) : (
        <>
          <p className="text-xs text-ink-500">
            Showing {result.data.items.length} of {result.data.total} templates
          </p>
          <div className="grid gap-3">
            {result.data.items.map((template) => (
              <Card key={template.id} className="p-4">
                <div className="flex flex-wrap items-start gap-4">
                  <label className="flex min-h-11 items-center">
                    <input
                      type="checkbox"
                      name="ids"
                      value={template.id}
                      form="bulk-templates"
                      aria-label={`Select ${template.name}`}
                      className="h-4 w-4"
                    />
                  </label>
                  <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-line bg-surface-muted">
                    <Image
                      src={template.coverImageUrl}
                      alt=""
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-serif text-xl font-semibold text-ink-950">
                        {template.name}
                      </h2>
                      <span className="rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-700">
                        {template.status}
                      </span>
                      {template.featured ? (
                        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                          Featured
                        </span>
                      ) : null}
                      {typeof template.metadata.reviewStatus === "string" ? (
                        <span className="bg-amber-50 text-amber-900 rounded-full px-2 py-0.5 text-[11px] font-semibold">
                          {template.metadata.reviewStatus}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-ink-600">
                      /{template.slug} · {template.series.name} · {template.currency}{" "}
                      {(template.priceFromMinor / 100).toFixed(2)} · {template.minPages}–
                      {template.maxPages} pages
                    </p>
                    <p className="mt-1 text-xs text-ink-500">
                      Published v{template.publishedVersion?.version ?? "—"} · Draft v
                      {template.draftVersion?.version ?? "—"} · {template.versionCount} version
                      {template.versionCount === 1 ? "" : "s"} · {template.usageCount} project
                      {template.usageCount === 1 ? "" : "s"} · edited by{" "}
                      {template.lastEditedBy ?? "—"} · updated {formatDate(template.updatedAt)}
                    </p>
                    {template.tags.length > 0 ? (
                      <p className="mt-1 text-[11px] text-ink-500">
                        {template.tags.map((tag) => `#${tag}`).join(" ")}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/admin/templates/${template.id}/editor`}
                      className="inline-flex min-h-11 items-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                    >
                      Open editor
                    </Link>
                    <Link
                      href={`/admin/templates/${template.id}`}
                      className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                    >
                      Catalog details
                    </Link>
                    {template.status === "published" ? (
                      <>
                        <Link
                          href={`/templates/${template.slug}`}
                          className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
                        >
                          Storefront
                        </Link>
                        <form action={templateAction}>
                          <input type="hidden" name="id" value={template.id} />
                          <ConfirmSubmitButton
                            name="action"
                            value="unpublish"
                            className="border-amber-300 text-amber-900 hover:bg-amber-50"
                            message={`Unpublish ${template.name}? The storefront page and new project starts will stop immediately. The published version and customer projects stay intact.`}
                          >
                            Unpublish
                          </ConfirmSubmitButton>
                        </form>
                      </>
                    ) : null}
                    {template.status === "unpublished" || template.status === "archived" ? (
                      <form action={templateAction}>
                        <input type="hidden" name="id" value={template.id} />
                        <button
                          type="submit"
                          name="action"
                          value="restore"
                          className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
                        >
                          Restore
                        </button>
                      </form>
                    ) : null}
                    {template.status !== "archived" ? (
                      <form action={templateAction}>
                        <input type="hidden" name="id" value={template.id} />
                        <button
                          type="submit"
                          name="action"
                          value="archive"
                          className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-700 hover:bg-surface-muted"
                        >
                          Archive
                        </button>
                      </form>
                    ) : null}
                  </div>
                </div>
              </Card>
            ))}
          </div>
          {result.data.nextCursor ? (
            <div className="flex justify-end">
              <Link
                href={`/admin/templates?${nextParams.toString()}`}
                className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
              >
                Next page
              </Link>
            </div>
          ) : null}
        </>
      )}

      <TemplatePackageTools />
    </div>
  );
}
