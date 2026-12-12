import { Button, Card } from "@photobook/ui";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";

interface TaxonomyResponse {
  groups: Array<{
    id: string;
    key: string;
    slug: string;
    name: string;
    description: string | null;
    kind: "group" | "subgroup";
    parentId: string | null;
    sortOrder: number;
    isActive: boolean;
  }>;
  series: Array<{
    id: string;
    key: string;
    slug: string;
    name: string;
    description: string | null;
    sortOrder: number;
    isActive: boolean;
  }>;
}

async function updateTaxonomyAction(formData: FormData) {
  "use server";
  const session = await requireStaffShell();
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const sortOrder = Number(formData.get("sortOrder") ?? 0);
  const wantsActive = formData.get("isActive") === "on";
  if (!id || (kind !== "groups" && kind !== "series") || !name) {
    redirect("/admin/catalog?error=Missing%20name%20or%20entry.");
  }
  const body: Record<string, unknown> = {
    name,
    sortOrder: Number.isFinite(sortOrder) ? Math.round(sortOrder) : 0,
  };
  if (session.role === "admin") body.isActive = wantsActive;
  const result = await adminApi(`/v1/admin/catalog/${kind}/${id}`, {
    method: "PATCH",
    body,
  });
  if (!result.ok) {
    redirect(`/admin/catalog?error=${encodeURIComponent(result.detail ?? "Could not update.")}`);
  }
  revalidatePath("/admin/catalog");
  revalidatePath("/");
  redirect("/admin/catalog?message=Catalog%20updated.");
}

async function createGroupAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim();
  const kind = String(formData.get("kind") ?? "group") === "subgroup" ? "subgroup" : "group";
  const parentId = String(formData.get("parentId") ?? "").trim();
  const sortOrder = Number(formData.get("sortOrder") ?? 0);
  if (!name) redirect("/admin/catalog?error=Give%20the%20group%20a%20name.");
  const result = await adminApi("/v1/admin/catalog/groups", {
    method: "POST",
    body: {
      name,
      ...(slug ? { slug } : {}),
      kind,
      ...(kind === "subgroup" && parentId ? { parentId } : {}),
      sortOrder: Number.isFinite(sortOrder) ? Math.round(sortOrder) : 0,
    },
  });
  revalidatePath("/admin/catalog");
  revalidatePath("/");
  if (!result.ok) {
    redirect(
      `/admin/catalog?error=${encodeURIComponent(result.detail ?? "Could not create the group.")}`,
    );
  }
  redirect("/admin/catalog?message=Catalog%20group%20created.");
}

async function createSeriesAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim();
  const sortOrder = Number(formData.get("sortOrder") ?? 0);
  if (!name) redirect("/admin/catalog?error=Give%20the%20series%20a%20name.");
  const result = await adminApi("/v1/admin/catalog/series", {
    method: "POST",
    body: {
      name,
      ...(slug ? { slug } : {}),
      sortOrder: Number.isFinite(sortOrder) ? Math.round(sortOrder) : 0,
    },
  });
  revalidatePath("/admin/catalog");
  revalidatePath("/");
  if (!result.ok) {
    redirect(
      `/admin/catalog?error=${encodeURIComponent(result.detail ?? "Could not create the series.")}`,
    );
  }
  redirect("/admin/catalog?message=Catalog%20series%20created.");
}

export default async function AdminCatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const session = await requireStaffShell();
  const query = await searchParams;
  const result = await adminApi<TaxonomyResponse>("/v1/admin/catalog/taxonomy");

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Catalog"
        title="Catalog groups and series"
        description="Groups feed the storefront filter bar. Rename and reorder here; admins can also hide a group or series without deleting its templates."
      />

      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}
      {query.message ? <AdminNotice tone="success">{query.message}</AdminNotice> : null}

      {!result.ok || !result.data ? (
        <AdminNotice tone="error">{result.detail}</AdminNotice>
      ) : (
        <>
          {session.role === "admin" ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="p-5">
                <h2 className="font-serif text-xl font-semibold text-ink-950">Create a group</h2>
                <p className="mt-1 text-xs text-ink-600">
                  Groups feed storefront filters. Subgroups sit under a gift-recipient group.
                </p>
                <form action={createGroupAction} className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-ink-700">
                    Name
                    <input
                      name="name"
                      required
                      maxLength={120}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Slug (optional)
                    <input
                      name="slug"
                      maxLength={100}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Kind
                    <select
                      name="kind"
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    >
                      <option value="group">Group</option>
                      <option value="subgroup">Subgroup</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Parent group (subgroups)
                    <select
                      name="parentId"
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    >
                      <option value="">None</option>
                      {result.data.groups
                        .filter((group) => group.kind === "group")
                        .map((group) => (
                          <option key={group.id} value={group.id}>
                            {group.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Sort order
                    <input
                      name="sortOrder"
                      type="number"
                      defaultValue={0}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <div className="flex items-end">
                    <Button type="submit" size="sm" variant="secondary">
                      Create group
                    </Button>
                  </div>
                </form>
              </Card>
              <Card className="p-5">
                <h2 className="font-serif text-xl font-semibold text-ink-950">Create a series</h2>
                <p className="mt-1 text-xs text-ink-600">
                  Series group templates into collections on the storefront.
                </p>
                <form action={createSeriesAction} className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-ink-700">
                    Name
                    <input
                      name="name"
                      required
                      maxLength={120}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Slug (optional)
                    <input
                      name="slug"
                      maxLength={100}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Sort order
                    <input
                      name="sortOrder"
                      type="number"
                      defaultValue={0}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <div className="flex items-end">
                    <Button type="submit" size="sm" variant="secondary">
                      Create series
                    </Button>
                  </div>
                </form>
              </Card>
            </div>
          ) : null}

          <Card className="p-5">
            <h2 className="font-serif text-xl font-semibold text-ink-950">Groups</h2>
            <div className="mt-4 space-y-3">
              {result.data.groups.map((group) => (
                <form
                  key={group.id}
                  action={updateTaxonomyAction}
                  className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto_auto] sm:items-end"
                >
                  <input type="hidden" name="kind" value="groups" />
                  <input type="hidden" name="id" value={group.id} />
                  <label className="text-xs font-semibold text-ink-700">
                    Name
                    <input
                      name="name"
                      defaultValue={group.name}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                    <span className="mt-1 block font-mono text-[10px] text-ink-500">
                      {group.kind} · {group.slug} ·{" "}
                      <Link
                        href={`/admin/templates?groupId=${encodeURIComponent(group.id)}`}
                        className="underline"
                      >
                        Assign templates
                      </Link>
                    </span>
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Sort order
                    <input
                      name="sortOrder"
                      type="number"
                      defaultValue={group.sortOrder}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  {session.role === "admin" ? (
                    <label className="flex min-h-10 items-center gap-2 text-xs font-semibold text-ink-700">
                      <input
                        type="checkbox"
                        name="isActive"
                        defaultChecked={group.isActive}
                        className="h-4 w-4"
                      />
                      Active
                    </label>
                  ) : (
                    <span className="text-xs text-ink-500">
                      {group.isActive ? "Active" : "Hidden"}
                    </span>
                  )}
                  <Button type="submit" size="sm" variant="secondary">
                    Save group
                  </Button>
                </form>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="font-serif text-xl font-semibold text-ink-950">Series</h2>
            <div className="mt-4 space-y-3">
              {result.data.series.map((entry) => (
                <form
                  key={entry.id}
                  action={updateTaxonomyAction}
                  className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto_auto] sm:items-end"
                >
                  <input type="hidden" name="kind" value="series" />
                  <input type="hidden" name="id" value={entry.id} />
                  <label className="text-xs font-semibold text-ink-700">
                    Name
                    <input
                      name="name"
                      defaultValue={entry.name}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                    <span className="mt-1 block font-mono text-[10px] text-ink-500">
                      {entry.slug}
                    </span>
                  </label>
                  <label className="text-xs font-semibold text-ink-700">
                    Sort order
                    <input
                      name="sortOrder"
                      type="number"
                      defaultValue={entry.sortOrder}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  {session.role === "admin" ? (
                    <label className="flex min-h-10 items-center gap-2 text-xs font-semibold text-ink-700">
                      <input
                        type="checkbox"
                        name="isActive"
                        defaultChecked={entry.isActive}
                        className="h-4 w-4"
                      />
                      Active
                    </label>
                  ) : (
                    <span className="text-xs text-ink-500">
                      {entry.isActive ? "Active" : "Hidden"}
                    </span>
                  )}
                  <Button type="submit" size="sm" variant="secondary">
                    Save series
                  </Button>
                </form>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
