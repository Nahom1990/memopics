"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Card } from "@photobook/ui";

import { adminOrderRequest, money, STATUSES, statusLabel } from "@/lib/admin-orders-client";

interface OrderRow {
  id: string;
  code: string;
  projectTitle: string;
  status: string;
  productionStage: string | null;
  totalMinor?: number;
  currency?: string;
  paymentState?: string;
  customerName?: string;
  customerPhone?: string;
  size?: string;
  binding?: string;
  createdAt: string;
  updatedAt: string;
  reportedPayment?: boolean;
  unpaidDays?: number;
  paymentSummary?: { paymentState: string };
}

export function OrdersAdminClient({ role }: { role: "admin" | "designer" }) {
  const searchParams = useSearchParams();
  const [items, setItems] = useState<OrderRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [paymentState, setPaymentState] = useState(searchParams.get("paymentState") ?? "");
  const [reported, setReported] = useState(searchParams.get("reportedPayment") ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [binding, setBinding] = useState("");
  const [size, setSize] = useState("");
  const [sort, setSort] = useState("newest");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [dashboard, setDashboard] = useState<Record<string, any> | null>(null);

  const query = useCallback(
    (cursor?: string | null) => {
      const params = new URLSearchParams({ limit: "25", sort });
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      if (paymentState) params.set("paymentState", paymentState);
      if (reported) params.set("reportedPayment", reported);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (binding) params.set("binding", binding);
      if (size) params.set("size", size);
      if (cursor) params.set("cursor", cursor);
      return params.toString();
    },
    [q, status, paymentState, reported, from, to, binding, size, sort],
  );

  const load = useCallback(
    async (cursor?: string | null, append = false) => {
      setLoading(true);
      const result = await adminOrderRequest<{
        items: OrderRow[];
        nextCursor?: string | null;
        counts?: Record<string, number>;
      }>(`/v1/admin/orders?${query(cursor)}`);
      if (!result.ok || !result.data) setError(result.detail);
      else {
        setError(null);
        setItems((current) => (append ? [...current, ...result.data!.items] : result.data!.items));
        setNextCursor(result.data.nextCursor ?? null);
        if (!append) setCounts(result.data.counts ?? {});
      }
      setLoading(false);
    },
    [query],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load remote order list on filter change
    void load();
  }, [load]);
  useEffect(() => {
    if (role !== "admin") return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void adminOrderRequest<Record<string, any>>("/v1/admin/orders/dashboard").then((r) => {
      if (r.ok) setDashboard(r.data);
    });
  }, [role]);

  async function exportCsv() {
    const params = query();
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "")}/v1/admin/orders/export.csv?${params}`,
      { credentials: "include" },
    );
    if (!response.ok) {
      setError("CSV export failed.");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "orders.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {dashboard && role === "admin" ? (
        <section aria-labelledby="order-ops-cards">
          <h2 id="order-ops-cards" className="text-sm font-semibold text-ink-950">
            Order operations
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[
              [
                "Awaiting payment",
                dashboard.cards?.awaitingPayment?.count,
                `${money(dashboard.cards?.awaitingPayment?.totalMinor ?? 0)} total`,
                "awaiting_payment",
              ],
              [
                "Payment received / not started",
                dashboard.cards?.paymentReceived?.count,
                "",
                "payment_received",
              ],
              ["In progress", dashboard.cards?.inProgress?.count, "", "in_progress"],
              ["Ready for pickup / delivery", dashboard.cards?.ready?.count, "", "ready"],
              [
                "Completed this month",
                dashboard.cards?.completedThisMonth?.count,
                `${money(dashboard.cards?.completedThisMonth?.totalMinor ?? 0)} value`,
                "completed",
              ],
              ["Revenue this month", null, money(dashboard.cards?.revenueThisMonthMinor ?? 0), ""],
            ].map(([label, value, hint, statusFilter]) => (
              <Card key={String(label)} className="p-4">
                {statusFilter ? (
                  <Link
                    href={`/admin/orders?status=${String(statusFilter)}`}
                    className="text-xs font-semibold uppercase tracking-wide text-brand-800 underline"
                  >
                    {label}
                  </Link>
                ) : (
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                    {label}
                  </p>
                )}
                {value !== null && value !== undefined ? (
                  <p className="mt-1 font-serif text-2xl font-semibold">{value}</p>
                ) : null}
                {hint ? <p className="mt-1 text-sm text-ink-700">{hint}</p> : null}
              </Card>
            ))}
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <Card className="p-4">
              <h3 className="font-semibold">Needs attention</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {(dashboard.needsAttention?.unpaid ?? []).map(
                  (o: { id: string; code: string; days: number }) => (
                    <li key={o.id}>
                      <Link className="underline" href={`/admin/orders/${o.id}`}>
                        {o.code}
                      </Link>{" "}
                      — unpaid {o.days} days
                    </li>
                  ),
                )}
                {(dashboard.needsAttention?.reportedPayments ?? []).map(
                  (o: { id: string; code: string }) => (
                    <li key={o.id}>
                      <Link className="underline" href={`/admin/orders/${o.id}`}>
                        {o.code}
                      </Link>{" "}
                      — customer reports payment
                    </li>
                  ),
                )}
                {(dashboard.needsAttention?.readyNotCollected ?? []).map(
                  (o: { id: string; code: string; days: number }) => (
                    <li key={o.id}>
                      <Link className="underline" href={`/admin/orders/${o.id}`}>
                        {o.code}
                      </Link>{" "}
                      — ready, not collected {o.days} days
                    </li>
                  ),
                )}
                {(dashboard.needsAttention?.photosNearingPurge ?? []).map(
                  (o: { id: string; code: string; daysRemaining: number }) => (
                    <li key={o.id}>
                      <Link className="underline" href={`/admin/orders/${o.id}`}>
                        {o.code}
                      </Link>{" "}
                      — photos purge in {o.daysRemaining} days
                    </li>
                  ),
                )}
                {!dashboard.needsAttention?.unpaid?.length &&
                !dashboard.needsAttention?.reportedPayments?.length &&
                !dashboard.needsAttention?.readyNotCollected?.length &&
                !dashboard.needsAttention?.photosNearingPurge?.length ? (
                  <li className="text-ink-600">Nothing needs attention.</li>
                ) : null}
              </ul>
            </Card>
            <Card className="p-4">
              <h3 className="font-semibold">Status counts</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatus(status === s ? "" : s)}
                    aria-pressed={status === s}
                    className={`min-h-9 rounded-full border px-3 text-xs font-medium ${status === s ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-surface-raised"}`}
                  >
                    {statusLabel(s)} ({counts[s] ?? 0})
                  </button>
                ))}
              </div>
            </Card>
          </div>
        </section>
      ) : null}

      <Card className="p-4">
        <form
          className="grid gap-3 md:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <label className="text-xs font-medium md:col-span-2">
            Search order number, name, phone or project
            <input
              aria-label="Search orders"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3 text-sm"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="LUMA … / name / phone"
            />
          </label>
          {role === "admin" ? (
            <>
              <label className="text-xs font-medium">
                Payment state
                <select
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-2"
                  value={paymentState}
                  onChange={(e) => setPaymentState(e.target.value)}
                >
                  <option value="">Any</option>
                  <option value="unpaid">Unpaid</option>
                  <option value="partially_paid">Partially paid</option>
                  <option value="paid">Paid</option>
                </select>
              </label>
              <label className="text-xs font-medium">
                Customer reported payment
                <select
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-2"
                  value={reported}
                  onChange={(e) => setReported(e.target.value)}
                >
                  <option value="">Any</option>
                  <option value="true">Reported</option>
                  <option value="false">Not reported</option>
                </select>
              </label>
              <label className="text-xs font-medium">
                From
                <input
                  type="date"
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-2"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label className="text-xs font-medium">
                To
                <input
                  type="date"
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-2"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              <label className="text-xs font-medium">
                Binding
                <input
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-2"
                  value={binding}
                  onChange={(e) => setBinding(e.target.value)}
                />
              </label>
              <label className="text-xs font-medium">
                Size
                <input
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-2"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                />
              </label>
            </>
          ) : null}
          <label className="text-xs font-medium">
            Sort
            <select
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-2"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="updated">Last updated</option>
              <option value="total_desc">Total high to low</option>
              <option value="total_asc">Total low to high</option>
            </select>
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm">
              Apply filters
            </Button>
            {role === "admin" ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => void exportCsv()}>
                Export CSV
              </Button>
            ) : null}
          </div>
        </form>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setStatus("")}
            aria-pressed={!status}
            className={`min-h-11 rounded-full border px-3 text-xs font-medium ${!status ? "border-brand-700 bg-brand-700 text-white" : "border-line"}`}
          >
            All
          </button>
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              aria-pressed={status === s}
              className={`min-h-11 rounded-full border px-3 text-xs font-medium ${status === s ? "border-brand-700 bg-brand-700 text-white" : "border-line"}`}
            >
              {statusLabel(s)}
            </button>
          ))}
        </div>
      </Card>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-500">
            <tr>
              <th className="p-3">Order</th>
              <th>Customer</th>
              <th>Book</th>
              <th>Total / payment</th>
              <th>Status</th>
              <th>Created / updated</th>
              <th>Alerts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {items.map((o) => (
              <tr key={o.id} className="align-top">
                <td className="p-3 font-medium">
                  <Link className="underline" href={`/admin/orders/${o.id}`}>
                    {o.code}
                  </Link>
                </td>
                <td className="p-2">
                  {o.customerName ?? "—"}
                  {o.customerPhone ? (
                    <div className="text-xs text-ink-600">{o.customerPhone}</div>
                  ) : null}
                </td>
                <td className="p-2">
                  {o.projectTitle}
                  <div className="text-xs text-ink-600">
                    {[o.size, o.binding].filter(Boolean).join(" · ") || "Production"}
                  </div>
                </td>
                <td className="p-2">
                  {o.totalMinor !== undefined
                    ? money(o.totalMinor, o.currency)
                    : "Hidden for designers"}
                  <div className="text-xs">
                    {o.paymentSummary?.paymentState ?? o.paymentState ?? ""}
                  </div>
                </td>
                <td className="p-2">
                  <span className="rounded-full border border-line px-2 py-1 text-xs capitalize">
                    {statusLabel(o.status)}
                  </span>
                  {o.productionStage ? (
                    <div className="mt-1 text-xs">{o.productionStage}</div>
                  ) : null}
                </td>
                <td className="p-2 text-xs">
                  {new Date(o.createdAt).toLocaleString()}
                  <div className="text-ink-600">{new Date(o.updatedAt).toLocaleString()}</div>
                </td>
                <td className="p-2 text-xs">
                  {o.reportedPayment ? (
                    <span className="bg-amber-100 text-amber-900 rounded px-2 py-1 font-medium">
                      Customer reports payment
                    </span>
                  ) : null}
                  {(o.unpaidDays ?? 0) >= 3 && o.status === "awaiting_payment" ? (
                    <div className="mt-1">Unpaid {o.unpaidDays} days</div>
                  ) : null}
                  <ButtonLink href={`/admin/order-sheet/${o.id}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading ? <p className="p-4 text-sm">Loading orders…</p> : null}
        {nextCursor ? (
          <div className="p-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void load(nextCursor, true)}
            >
              Load more
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function ButtonLink({ href }: { href: string }) {
  return (
    <Link className="mt-1 inline-block underline" href={href}>
      Order sheet
    </Link>
  );
}
