import { Card } from "@photobook/ui";
import Link from "next/link";

import { AdminNotice, AdminPageHeader, AdminStat } from "@/components/admin/admin-ui";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";

interface Dashboard {
  templateStatus: Record<string, number>;
  recentTemplates: Array<{
    id: string;
    slug: string;
    name: string;
    status: string;
    coverImageUrl: string;
    updatedAt: string;
  }>;
  recentProjects: Array<{
    id: string;
    title: string;
    ownerEmail: string | null;
    templateName: string | null;
    createdAt: string;
  }>;
  needsAttention: Array<{ id: string; name: string; reason: string }>;
}

const statusOrder = ["draft", "published", "unpublished", "archived"] as const;

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default async function AdminDashboardPage() {
  const session = await requireStaffShell();
  const result = await adminApi<Dashboard>("/v1/admin/dashboard");

  if (!result.ok || !result.data) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          eyebrow="Dashboard"
          title="The admin API is unavailable"
          description="Start the API and reload. No data was changed."
        />
        <AdminNotice tone="error">{result.detail}</AdminNotice>
      </div>
    );
  }

  const dashboard = result.data;
  const status = dashboard.templateStatus;
  const orderResult =
    session.role === "admin"
      ? await adminApi<{
          cards: {
            awaitingPayment: { count: number; totalMinor: number };
            paymentReceived: { count: number; totalMinor: number };
            inProgress: { count: number; totalMinor: number };
            ready: { count: number; totalMinor: number };
            completedThisMonth: { count: number; totalMinor: number };
            revenueThisMonthMinor: number;
          };
          needsAttention: {
            unpaid: Array<{ id: string; code: string; days: number }>;
            reportedPayments: Array<{ id: string; code: string }>;
            readyNotCollected: Array<{ id: string; code: string; days: number }>;
          };
        }>("/v1/admin/orders/dashboard")
      : null;
  const ordersDash = orderResult?.ok ? orderResult.data : null;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Dashboard"
        title={`Good to see you, ${session.name ?? session.email.split("@")[0]}.`}
        description="Catalog health, recent activity and the work waiting for attention. Template drafts, publishing checks and designer project access are live in this slice."
      />

      <section aria-labelledby="template-status">
        <h2 id="template-status" className="text-sm font-semibold text-ink-950">
          Templates by status
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {statusOrder.map((key) => (
            <AdminStat
              key={key}
              label={key}
              value={status[key] ?? 0}
              hint={
                key === "published"
                  ? "Visible on the storefront"
                  : key === "draft"
                    ? "Not visible yet"
                    : key === "unpublished"
                      ? "Hidden but existing projects keep working"
                      : "Soft-deleted"
              }
            />
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-semibold text-ink-950">Recent template edits</h2>
            <Link
              href="/admin/templates"
              className="text-sm font-medium underline underline-offset-4"
            >
              All templates
            </Link>
          </div>
          {dashboard.recentTemplates.length === 0 ? (
            <p className="mt-4 text-sm text-ink-600">No templates yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {dashboard.recentTemplates.map((template) => (
                <li key={template.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink-950">{template.name}</p>
                    <p className="text-xs text-ink-500">/{template.slug}</p>
                  </div>
                  <div className="text-right text-xs text-ink-600">
                    <span className="rounded-full border border-line px-2 py-0.5 capitalize">
                      {template.status}
                    </span>
                    <p className="mt-1">{formatDate(template.updatedAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-semibold text-ink-950">Recent projects</h2>
            <Link
              href="/admin/projects"
              className="text-sm font-medium underline underline-offset-4"
            >
              All projects
            </Link>
          </div>
          {dashboard.recentProjects.length === 0 ? (
            <p className="mt-4 text-sm text-ink-600">No customer projects yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {dashboard.recentProjects.map((project) => (
                <li key={project.id} className="py-3">
                  <p className="truncate text-sm font-medium text-ink-950">{project.title}</p>
                  <p className="text-xs text-ink-600">
                    {project.ownerEmail ?? "Guest project"} ·{" "}
                    {project.templateName ?? "Custom book"}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">{formatDate(project.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {ordersDash ? (
        <section aria-labelledby="order-dashboard-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2
              id="order-dashboard-heading"
              className="font-serif text-2xl font-semibold text-ink-950"
            >
              Orders & production
            </h2>
            <Link href="/admin/orders" className="text-sm font-medium underline underline-offset-4">
              All orders
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <AdminStat
              label="Awaiting payment"
              value={ordersDash.cards.awaitingPayment.count}
              hint={`${(ordersDash.cards.awaitingPayment.totalMinor / 100).toLocaleString("en-ET")} ETB total`}
            />
            <AdminStat label="Paid / not started" value={ordersDash.cards.paymentReceived.count} />
            <AdminStat label="In progress" value={ordersDash.cards.inProgress.count} />
            <AdminStat label="Ready for pickup / delivery" value={ordersDash.cards.ready.count} />
            <AdminStat
              label="Completed this month"
              value={ordersDash.cards.completedThisMonth.count}
            />
            <AdminStat
              label="Revenue this month"
              value={`${(ordersDash.cards.revenueThisMonthMinor / 100).toLocaleString("en-ET")} ETB`}
              hint="Non-voided recorded payments received this month"
            />
          </div>
          <Card className="p-5">
            <h3 className="font-serif text-xl font-semibold">Order needs attention</h3>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {ordersDash.needsAttention.unpaid.map((o) => (
                <li key={`u-${o.id}`} className="rounded border border-line p-2 text-sm">
                  <Link className="font-medium underline" href={`/admin/orders/${o.id}`}>
                    {o.code}
                  </Link>{" "}
                  — unpaid for {o.days} days
                </li>
              ))}
              {ordersDash.needsAttention.reportedPayments.map((o) => (
                <li
                  key={`r-${o.id}`}
                  className="border-amber-300 bg-amber-50 rounded border p-2 text-sm"
                >
                  <Link className="font-medium underline" href={`/admin/orders/${o.id}`}>
                    {o.code}
                  </Link>{" "}
                  — customer reports payment
                </li>
              ))}
              {ordersDash.needsAttention.readyNotCollected.map((o) => (
                <li key={`c-${o.id}`} className="rounded border border-line p-2 text-sm">
                  <Link className="font-medium underline" href={`/admin/orders/${o.id}`}>
                    {o.code}
                  </Link>{" "}
                  — ready, not collected for {o.days} days
                </li>
              ))}
              {!ordersDash.needsAttention.unpaid.length &&
              !ordersDash.needsAttention.reportedPayments.length &&
              !ordersDash.needsAttention.readyNotCollected.length ? (
                <li className="text-sm text-ink-600">No orders need attention.</li>
              ) : null}
            </ul>
          </Card>
        </section>
      ) : null}

      <Card className="p-5">
        <h2 className="font-serif text-xl font-semibold text-ink-950">Needs attention</h2>
        <p className="mt-1 text-sm text-ink-600">
          Templates missing catalog essentials. Publishing checks run in the template editor.
        </p>
        {dashboard.needsAttention.length === 0 ? (
          <p className="mt-4 text-sm text-ink-600">Nothing flagged in the current catalog.</p>
        ) : (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {dashboard.needsAttention.map((item) => (
              <li
                key={`${item.id}-${item.reason}`}
                className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface-warm px-3 py-2"
              >
                <span className="text-sm font-medium text-ink-950">{item.name}</span>
                <span className="text-xs text-ink-700">{item.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
