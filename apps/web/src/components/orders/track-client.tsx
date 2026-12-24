"use client";

import { useState } from "react";

import { formatMinor, trackOrder, type TrackedOrder } from "@/lib/order-client";
import { useCopy } from "@/components/client-copy";
import { OrderStatusBadge } from "./order-ui";

export function TrackClient({ initialCode = "" }: { initialCode?: string }) {
  const t = useCopy("orders");
  const [code, setCode] = useState(initialCode);
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    setOrder(null);
    try {
      setOrder(await trackOrder({ code, phone }));
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      setError(status === 429 ? t("track.locked") : t("track.notFound"));
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-2">
      <form
        onSubmit={(e) => void submit(e)}
        className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft"
      >
        <label className="block text-sm">
          <span className="font-medium">{t("track.code")}</span>
          <input
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3 font-mono"
          />
          <span className="mt-1 block text-xs text-ink-600">{t("track.codeHint")}</span>
        </label>
        <label className="mt-4 block text-sm">
          <span className="font-medium">{t("track.phone")}</span>
          <input
            required
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3"
          />
        </label>
        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
          >
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={loading}
          className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-ink-950 px-4 text-sm font-semibold text-cream disabled:opacity-50"
        >
          {loading ? t("track.submitting") : t("track.submit")}
        </button>
      </form>
      <section
        aria-live="polite"
        className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft"
      >
        {!order ? (
          <p className="text-sm text-ink-600">
            Enter the order number and phone used to see its status.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-sm font-semibold">{order.code}</p>
                <p className="mt-1 text-sm text-ink-600">Status for {order.firstNameInitial}.</p>
              </div>
              <OrderStatusBadge status={order.status} />
            </div>
            <p className="mt-3 text-sm text-ink-700">{t(`status.${order.status}.description`)}</p>
            <dl className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-surface-muted p-3 text-sm">
              <div>
                <dt className="text-ink-600">Amount due now</dt>
                <dd className="font-semibold">
                  {formatMinor(order.paymentSummary.amountDueNowMinor, order.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-600">Balance</dt>
                <dd className="font-semibold">
                  {formatMinor(order.paymentSummary.balanceMinor, order.currency)}
                </dd>
              </div>
            </dl>
            {order.status === "awaiting_payment" && order.bankAccounts.length > 0 ? (
              <div className="mt-4 text-xs text-ink-700">
                <p className="font-semibold text-ink-900">How to pay</p>
                <p className="mt-1">
                  Put your order number in the transfer reference, then submit “I have paid” with
                  your reference.
                </p>
                <ul className="mt-2 space-y-1">
                  {order.bankAccounts.map((b) => (
                    <li key={b.id}>
                      {b.bankName}: {b.accountName}, {b.accountNumber}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <ol className="mt-5 space-y-3 border-t border-line pt-4 text-sm">
              {order.timeline.map((item) => (
                <li key={item.id} className="flex gap-3">
                  <span aria-hidden className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-600" />
                  <div>
                    <p className="font-semibold">{t(`status.${item.status}.label`)}</p>
                    <p className="text-xs text-ink-600">
                      {new Date(item.createdAt).toLocaleString()}
                      {item.productionStage ? ` · ${item.productionStage}` : ""}
                    </p>
                    {item.message ? (
                      <p className="mt-1 text-xs text-ink-700">{item.message}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}
