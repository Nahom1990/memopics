import { Button, Card } from "@photobook/ui";
import { redirect } from "next/navigation";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type { AdminProject } from "@/lib/admin-template-api";

interface ProjectsResponse {
  items: AdminProject[];
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

async function openProjectAction(formData: FormData) {
  "use server";
  await requireStaffShell();
  const id = String(formData.get("id") ?? "");
  if (!id) redirect("/admin/projects?error=Missing%20project.");
  const result = await adminApi<{ projectId: string; editorUrl: string }>(
    `/v1/admin/projects/${id}/access`,
    { method: "POST" },
  );
  if (!result.ok || !result.data) {
    redirect(
      `/admin/projects?error=${encodeURIComponent(result.detail ?? "Could not open project.")}`,
    );
  }
  redirect(result.data.editorUrl);
}

export default async function AdminProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; error?: string }>;
}) {
  await requireStaffShell();
  const query = await searchParams;
  const suffix = query.q ? `?q=${encodeURIComponent(query.q)}` : "";
  const result = await adminApi<ProjectsResponse>(`/v1/admin/projects${suffix}`);

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Designer mode"
        title="Customer projects"
        description="Designers and admins can inspect and open customer projects. Every staff access is written to the audit log with the actor, project owner and role."
      />

      {query.error ? <AdminNotice tone="error">{query.error}</AdminNotice> : null}

      <form method="get" className="flex flex-wrap items-end gap-3" role="search">
        <label className="text-sm font-medium text-ink-800">
          Search title or owner email
          <input
            name="q"
            defaultValue={query.q ?? ""}
            className="mt-1 min-h-11 w-72 rounded-md border border-line bg-white px-3 text-sm"
          />
        </label>
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      {!result.ok || !result.data ? (
        <AdminNotice tone="error">{result.detail}</AdminNotice>
      ) : result.data.items.length === 0 ? (
        <Card className="p-6">
          <p className="text-sm text-ink-700">No projects match this search.</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface-raised">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Customer projects visible to staff</caption>
            <thead className="border-b border-line bg-surface-muted text-xs uppercase tracking-[0.08em] text-ink-600">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Project
                </th>
                <th scope="col" className="px-4 py-3">
                  Owner
                </th>
                <th scope="col" className="px-4 py-3">
                  Template
                </th>
                <th scope="col" className="px-4 py-3">
                  Last edited
                </th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.data.items.map((project) => (
                <tr key={project.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink-950">{project.title}</p>
                    <p className="font-mono text-[11px] text-ink-500">{project.id}</p>
                    <span className="mt-1 inline-block rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-600">
                      {project.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-ink-800">
                    {project.ownerEmail ?? (project.guest ? "Guest session" : "Unknown")}
                    {project.guest ? (
                      <span className="ml-2 rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-semibold text-ink-600">
                        guest
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-ink-800">{project.templateName ?? "Blank"}</td>
                  <td className="px-4 py-3 text-xs text-ink-600">
                    {formatDate(project.lastEditedAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <form action={openProjectAction}>
                      <input type="hidden" name="id" value={project.id} />
                      <Button type="submit" size="sm">
                        Open project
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
