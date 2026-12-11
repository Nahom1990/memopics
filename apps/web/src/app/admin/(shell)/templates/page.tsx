import { Button, Card } from "@photobook/ui";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type { AdminTemplateSummary } from "@/lib/admin-template-api";

interface TemplatesResponse {
  items: AdminTemplateSummary[];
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
  const seriesSlug = String(formData.get("seriesSlug") ?? "custom").trim() || "custom";
  const rawPrice = Number(formData.get("priceFromMinor") ?? 0);
  const priceFromMinor = Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.round(rawPrice) : 0;
  if (!name) redirect("/admin/templates?error=Give%20the%20template%20a%20name.");

  const result = await adminApi<{ id: string }>("/v1/admin/templates", {
    method: "POST",
    body: {
      name,
      ...(slug ? { slug } : {}),
      ...(description ? { description } : {}),
      seriesSlug,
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

export default async function AdminTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; error?: string }>;
}) {
  await requireStaffShell();
  const query = await searchParams;
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  const result = await adminApi<TemplatesResponse>(`/v1/admin/templates${suffix}`);

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Catalog"
        title="Templates"
        description="Author slot-based templates, preview the published flip-through and publish immutable versions. Designers can draft and submit; admins publish and roll back."
      />

      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}

      <details className="rounded-xl border border-line bg-surface-raised p-4" open>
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
          <label className="text-sm font-medium text-ink-800">
            Series slug or key
            <input
              name="seriesSlug"
              defaultValue="custom"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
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

      <form method="get" className="flex flex-wrap items-end gap-3" role="search">
        <label className="text-sm font-medium text-ink-800">
          Search templates
          <input
            name="q"
            defaultValue={query.q ?? ""}
            className="mt-1 min-h-11 w-64 rounded-md border border-line bg-white px-3 text-sm"
          />
        </label>
        <label className="text-sm font-medium text-ink-800">
          Status
          <select
            name="status"
            defaultValue={query.status ?? ""}
            className="mt-1 min-h-11 rounded-md border border-line bg-white px-3 text-sm"
          >
            <option value="">All</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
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
          <p className="text-sm text-ink-700">No templates match this view.</p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {result.data.items.map((template) => (
            <Card key={template.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-serif text-xl font-semibold text-ink-950">
                      {template.name}
                    </h2>
                    <span className="rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-700">
                      {template.status}
                    </span>
                    {typeof template.metadata.reviewStatus === "string" ? (
                      <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                        {template.metadata.reviewStatus}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-ink-600">
                    /{template.slug} · {template.series.name} · {template.currency}{" "}
                    {(template.priceFromMinor / 100).toFixed(2)}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    Published v{template.publishedVersion?.version ?? "—"} · Draft v
                    {template.draftVersion?.version ?? "—"} · {template.versionCount} version
                    {template.versionCount === 1 ? "" : "s"} · updated{" "}
                    {formatDate(template.updatedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/admin/templates/${template.id}/editor`}
                    className="inline-flex min-h-11 items-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                  >
                    Open editor
                  </Link>
                  {template.status === "published" ? (
                    <Link
                      href={`/templates/${template.slug}`}
                      className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                    >
                      Storefront
                    </Link>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
