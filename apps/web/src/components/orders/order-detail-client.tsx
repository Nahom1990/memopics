"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { migrateDocument, type PhotoBookDocument } from "@photobook/document";

import { useCopy } from "@/components/client-copy";
import { fetchOrder, formatMinor, type OrderDetail } from "@/lib/order-client";
import { OrderStatusBadge } from "./order-ui";

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((m) => m.BookViewer),
  { ssr: false, loading: () => <p className="p-4 text-sm">Loading preview…</p> },
);

export function OrderDetailClient({ code }: { code: string }) {
  const t = useCopy("orders");
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setOrder(await fetchOrder(code));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not load this order.");
    } finally {
      setLoading(false);
    }
  }, [code]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load remote order data on mount
    void load();
  }, [load]);
  if (loading) return <p className="mt-8 text-sm text-ink-600">{t("loading")}</p>;
  if (!order)
    return (
      <div
        role="alert"
        className="mt-8 rounded-xl border border-line bg-surface-raised p-6 text-sm"
      >
        <p>{error}</p>
        <button type="button" onClick={() => void load()} className="mt-3 underline">
          {t("retry")}
        </button>
      </div>
    );
  const money = (minor: number) => formatMinor(minor, order.currency);
  const previewDoc = order.preview ? migrateDocument(order.preview.document) : null;
  const photoMap = Object.fromEntries((order.preview?.photos ?? []).map((p) => [p.id, p.url]));
  return (
    <div className="mt-8 space-y-6">
      <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-sm font-semibold">{order.code}</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold">{order.projectTitle}</h2>
          </div>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="mt-3 text-sm text-ink-700">
          {t(`status.${order.status}.description`)}
          {order.productionStage ? ` Production stage: ${order.productionStage}.` : ""}
        </p>
        {order.status === "awaiting_payment" ? (
          <div className="mt-4 rounded-xl border-2 border-brand-600 bg-brand-50 p-3 text-sm font-semibold">
            Put {order.code} in your transfer remark/reference.
          </div>
        ) : null}
        {order.status === "awaiting_payment" && order.bankAccounts.length > 0 ? (
          <ul className="mt-3 space-y-2 text-sm">
            {order.bankAccounts.map((b) => (
              <li key={b.id} className="rounded-lg border border-line p-3">
                <p className="font-semibold">{b.bankName}</p>
                <p>{b.accountName}</p>
                <p className="font-mono font-semibold">{b.accountNumber}</p>
                {b.branch ? <p className="text-xs text-ink-600">Branch: {b.branch}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <h3 className="font-serif text-xl font-semibold">Status timeline</h3>
          <ol className="mt-4 space-y-3 text-sm">
            {order.timeline.map((item) => (
              <li key={item.id} className="flex gap-3">
                <span aria-hidden className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-600" />
                <div>
                  <p className="font-semibold">{t(`status.${item.status}.label`)}</p>
                  <p className="text-xs text-ink-600">
                    {new Date(item.createdAt).toLocaleString()}
                    {item.productionStage ? ` · ${item.productionStage}` : ""}
                  </p>
                  {item.message ? <p className="mt-1 text-xs">{item.message}</p> : null}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <h3 className="font-serif text-xl font-semibold">Itemised price</h3>
          <ul className="mt-4 space-y-2 text-sm">
            {order.quoteLines.map((line, index) => (
              <li key={`${line.code}-${line.key}-${index}`} className="flex justify-between gap-3">
                <span>
                  {line.label}
                  <span className="block text-xs text-ink-500">
                    {line.quantity} × {money(line.unitMinor)}
                  </span>
                </span>
                <span className="font-medium">{money(line.amountMinor)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
            <div className="flex justify-between">
              <dt>Total</dt>
              <dd className="font-semibold">{money(order.totalMinor)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Paid</dt>
              <dd>{money(order.paymentSummary.netPaidMinor)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Amount due now</dt>
              <dd className="font-semibold">{money(order.paymentSummary.amountDueNowMinor)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Balance</dt>
              <dd>{money(order.paymentSummary.balanceMinor)}</dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
        <h3 className="font-serif text-xl font-semibold">Contact used</h3>
        <p className="mt-3 text-sm">{order.contact.fullName}</p>
        <p className="text-sm">{order.contact.phone}</p>
        {order.contact.email ? <p className="text-sm">{order.contact.email}</p> : null}
        <p className="mt-2 text-sm text-ink-700">
          Delivery preference:{" "}
          {order.contact.deliveryPreference === "pickup"
            ? "Pick up"
            : "Delivery — We will call you to arrange this."}
        </p>
        {order.contact.note ? (
          <p className="mt-2 text-sm text-ink-700">Note: {order.contact.note}</p>
        ) : null}
      </section>

      <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-xl font-semibold">Book preview</h3>
            <p className="mt-1 text-xs text-ink-600">
              Read-only preview of the ordered snapshot. No download or export is available.
            </p>
          </div>
          {previewDoc ? (
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex min-h-11 items-center rounded-md border border-line px-3 text-sm font-semibold"
            >
              {showPreview ? "Close preview" : "Open read-only preview"}
            </button>
          ) : null}
        </div>
        {showPreview && previewDoc ? (
          <div className="mt-4 h-[70vh] overflow-hidden rounded-xl border border-line">
            <BookViewer
              document={previewDoc as PhotoBookDocument}
              photos={photoMap}
              title={order.projectTitle}
              onClose={() => setShowPreview(false)}
              footer={<span>Ordered revision {order.preview?.revision}</span>}
            />
          </div>
        ) : null}
      </section>
      <div className="flex flex-wrap gap-3">
        <Link
          href={`/orders/${order.code}/confirmation`}
          className="inline-flex min-h-11 items-center rounded-md bg-ink-950 px-4 text-sm font-semibold text-cream"
        >
          Confirmation & payment
        </Link>
        <Link
          href="/orders"
          className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-semibold"
        >
          Back to orders
        </Link>
      </div>
    </div>
  );
}
