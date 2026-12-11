import { Button, Card, Input } from "@photobook/ui";
import Link from "next/link";

import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { adminApi } from "@/lib/admin-api";
import { requireAdminShell } from "@/lib/admin-session";

interface AuditResponse {
  items: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    actorEmail: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
  nextCursor: string | null;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(value));
}

function summary(metadata: Record<string, unknown>): string {
  const parts: string[] = [];
  if (metadata.before) parts.push(`before ${JSON.stringify(metadata.before)}`);
  if (metadata.after) parts.push(`after ${JSON.stringify(metadata.after)}`);
  if (metadata.email) parts.push(`email ${String(metadata.email)}`);
  if (metadata.role) parts.push(`role ${String(metadata.role)}`);
  if (metadata.method) parts.push(`method ${String(metadata.method)}`);
  if (metadata.requestId) parts.push(`request ${String(metadata.requestId)}`);
  return parts.length > 0 ? parts.join(" · ") : JSON.stringify(metadata);
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    action?: string;
    entityType?: string;
    cursor?: string;
  }>;
}) {
  await requireAdminShell();
  const params = await searchParams;
  const query = new URLSearchParams({ limit: "50" });
  if (params.q) query.set("q", params.q);
  if (params.action) query.set("action", params.action);
  if (params.entityType) query.set("entityType", params.entityType);
  if (params.cursor) query.set("cursor", params.cursor);

  const result = await adminApi<AuditResponse>(`/v1/admin/audit?${query.toString()}`);
  const nextQuery = new URLSearchParams(query);
  if (result.data?.nextCursor) nextQuery.set("cursor", result.data.nextCursor);

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Security"
        title="Audit log"
        description="Who changed what, when, which entity and the request id. Admin and designer mutations write here."
      />

      <Card className="p-5">
        <form method="get" className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <label className="text-xs font-medium text-ink-700" htmlFor="audit-search">
            <span className="mb-1 block">Search</span>
            <Input
              id="audit-search"
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Action, entity or actor"
            />
          </label>
          <label className="text-xs font-medium text-ink-700" htmlFor="audit-action">
            <span className="mb-1 block">Action</span>
            <Input
              id="audit-action"
              name="action"
              defaultValue={params.action ?? ""}
              placeholder="admin.user.update"
            />
          </label>
          <label className="text-xs font-medium text-ink-700" htmlFor="audit-entity">
            <span className="mb-1 block">Entity type</span>
            <Input
              id="audit-entity"
              name="entityType"
              defaultValue={params.entityType ?? ""}
              placeholder="user"
            />
          </label>
          <div className="flex items-end">
            <Button type="submit" variant="secondary">
              Filter
            </Button>
          </div>
        </form>
      </Card>

      {!result.ok || !result.data ? (
        <AdminNotice tone="error">{result.detail}</AdminNotice>
      ) : result.data.items.length === 0 ? (
        <Card className="p-5">
          <p className="text-sm text-ink-600">No audit entries match this filter.</p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {/* The scroll container must be focusable so keyboard users can scroll the wide table. */}
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Audit log table">
            <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
              <caption className="sr-only">Audit log entries</caption>
              <thead className="bg-surface-warm text-xs uppercase tracking-[0.1em] text-ink-600">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    When
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Actor
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Action
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Entity
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Summary
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.data.items.map((entry) => (
                  <tr key={entry.id} className="align-top">
                    <td className="whitespace-nowrap px-5 py-3 text-xs text-ink-600">
                      {formatDate(entry.createdAt)}
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-700">
                      {entry.actorEmail ?? "System"}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-ink-900">{entry.action}</td>
                    <td className="px-3 py-3 text-xs text-ink-700">
                      {entry.entityType}
                      {entry.entityId ? (
                        <span className="block max-w-48 truncate font-mono text-[11px] text-ink-500">
                          {entry.entityId}
                        </span>
                      ) : null}
                    </td>
                    <td className="max-w-xl px-5 py-3 text-xs leading-relaxed text-ink-700">
                      {summary(entry.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.data.nextCursor ? (
            <div className="border-t border-line p-4 text-right">
              <Link
                href={`/admin/audit?${nextQuery.toString()}`}
                className="text-sm font-medium underline underline-offset-4"
              >
                Next page
              </Link>
            </div>
          ) : null}
        </Card>
      )}
    </div>
  );
}
