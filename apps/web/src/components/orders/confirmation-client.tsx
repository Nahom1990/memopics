"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { useCopy } from "@/components/client-copy";
import {
  cancelOrder,
  fetchOrder,
  formatMinor,
  reportPayment,
  type OrderDetail,
} from "@/lib/order-client";
import { CopyButton, OrderStatusBadge } from "./order-ui";

function ContactPhoneDisplay({ phone }: { phone: string }) {
  return <>{phone}</>;
}

export function ConfirmationClient({ code }: { code: string }) {
  const t = useCopy("orders");
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [bankName, setBankName] = useState("");
  const [reference, setReference] = useState("");
  const [reporting, setReporting] = useState(false);
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchOrder(code);
      setOrder(next);
      setBankName(next.bankAccounts[0]?.bankName ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [code, t]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load remote order data on mount
    void load();
  }, [load]);

  async function sendReport(event: React.FormEvent) {
    event.preventDefault();
    if (!order || !bankName.trim() || reference.trim().length < 2 || reporting) return;
    setReporting(true);
    setReportMessage(null);
    try {
      await reportPayment(order.code, { bankName, reference });
      setReportMessage(t("confirmation.reportSent"));
      setOrder({ ...order, pendingPaymentReport: true });
      setReference("");
    } catch (cause) {
      setReportMessage(cause instanceof Error ? cause.message : t("confirmation.reportSent"));
    } finally {
      setReporting(false);
    }
  }

  async function cancel() {
    if (!order || cancelling) return;
    if (!window.confirm(t("confirmation.cancelConfirm"))) return;
    setCancelling(true);
    setError(null);
    try {
      setOrder(await cancelOrder(order.code));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("loadError"));
    } finally {
      setCancelling(false);
    }
  }

  if (loading) return <p className="mt-8 text-sm text-ink-600">{t("loading")}</p>;
  if (!order)
    return (
      <div
        role="alert"
        className="mt-8 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900"
      >
        <p>{error ?? t("loadError")}</p>
        <div className="mt-3 flex gap-3">
          <button type="button" className="underline" onClick={() => void load()}>
            {t("retry")}
          </button>
          <Link className="underline" href={`/track?code=${encodeURIComponent(code)}`}>
            {t("confirmation.track")}
          </Link>
        </div>
      </div>
    );

  const money = (minor: number) => formatMinor(minor, order.currency);
  const summary = order.paymentSummary;
  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <div className="space-y-6">
        <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
            {t("confirmation.orderNumber")}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p className="break-all font-mono text-2xl font-bold tracking-wide text-ink-950 sm:text-4xl">
              {order.code}
            </p>
            <CopyButton value={order.code} label={t("confirmation.copy")} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <OrderStatusBadge status={order.status} />
            <span className="text-sm text-ink-600">{t(`status.${order.status}.description`)}</span>
          </div>
          <p className="mt-4 text-sm text-ink-700">
            {order.projectTitle} · {t("copies", { count: order.copies })}
          </p>
        </section>

        {order.status === "awaiting_payment" ? (
          <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
            <h2 className="font-serif text-2xl font-semibold">
              {t("confirmation.instructionsTitle")}
            </h2>
            <div className="mt-4 rounded-xl border-2 border-brand-600 bg-brand-50 p-4 text-sm font-semibold text-brand-950">
              {t("confirmation.important", { code: order.code })}
            </div>
            <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-800">
              <li>{t("confirmation.instructions1")}</li>
              <li>{t("confirmation.instructions2")}</li>
              <li>{t("confirmation.instructions3")}</li>
            </ol>
            <dl className="mt-4 grid gap-2 rounded-xl bg-surface-muted p-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-ink-600">{t("amountDue")}</dt>
                <dd className="font-serif text-xl font-semibold">
                  {money(summary.amountDueNowMinor)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-600">{t("confirmation.balance")}</dt>
                <dd className="font-serif text-xl font-semibold">{money(summary.balanceMinor)}</dd>
              </div>
              <div>
                <dt className="text-ink-600">{t("total")}</dt>
                <dd className="font-serif text-xl font-semibold">{money(summary.totalMinor)}</dd>
              </div>
            </dl>
            <h3 className="mt-5 text-sm font-semibold">{t("confirmation.accounts")}</h3>
            {order.bankAccounts.length === 0 ? (
              <p className="mt-2 text-sm text-ink-600">
                Bank details are being confirmed by the studio. Please contact us with your order
                number.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {order.bankAccounts.map((bank) => (
                  <li key={bank.id} className="rounded-xl border border-line p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">{bank.bankName}</p>
                      <CopyButton
                        value={bank.accountNumber}
                        label={`${t("confirmation.accountNumber")} · copy`}
                      />
                    </div>
                    <p className="mt-1 text-ink-700">
                      {t("confirmation.accountName")}: {bank.accountName}
                    </p>
                    <p className="font-mono text-base font-semibold text-ink-950">
                      {bank.accountNumber}
                    </p>
                    {bank.branch ? (
                      <p className="text-xs text-ink-600">
                        {t("confirmation.branch")}: {bank.branch}
                      </p>
                    ) : null}
                    {bank.instructions ? (
                      <p className="mt-1 text-xs text-ink-600">{bank.instructions}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="mt-4 inline-flex min-h-10 items-center rounded-md border border-line px-3 text-sm font-semibold"
            >
              {t("confirmation.print")}
            </button>
          </section>
        ) : null}

        {order.status === "awaiting_payment" ? (
          <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
            <h2 className="font-serif text-2xl font-semibold">{t("confirmation.payReport")}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-700">
              {t("confirmation.payReportBody")}
            </p>
            {order.pendingPaymentReport ? (
              <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                {t("confirmation.reportPending")}
              </p>
            ) : (
              <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => void sendReport(e)}>
                <label className="text-sm">
                  <span className="font-medium">{t("confirmation.bankName")}</span>
                  <input
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3"
                  />
                </label>
                <label className="text-sm">
                  <span className="font-medium">{t("confirmation.reference")}</span>
                  <input
                    required
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                  <button
                    type="submit"
                    disabled={reporting}
                    className="inline-flex min-h-11 items-center rounded-md bg-ink-950 px-4 text-sm font-semibold text-cream disabled:opacity-50"
                  >
                    {reporting
                      ? t("confirmation.submittingReport")
                      : t("confirmation.submitReport")}
                  </button>
                  {reportMessage ? (
                    <p role="status" className="text-sm text-ink-700">
                      {reportMessage}
                    </p>
                  ) : null}
                </div>
              </form>
            )}
          </section>
        ) : null}

        <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <h2 className="font-serif text-2xl font-semibold">{t("confirmation.itemised")}</h2>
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
              <dt>Subtotal</dt>
              <dd>{money(order.subtotalMinor)}</dd>
            </div>
            {order.roundingMinor > 0 ? (
              <div className="flex justify-between">
                <dt>Rounding</dt>
                <dd>{money(order.roundingMinor)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between text-base font-semibold">
              <dt>{t("total")}</dt>
              <dd>{money(order.totalMinor)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Deposit ({order.depositPercent}%)</dt>
              <dd>{money(order.depositMinor)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Paid</dt>
              <dd>{money(summary.netPaidMinor)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t("balance")}</dt>
              <dd>{money(summary.balanceMinor)}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-line bg-surface-raised p-5 text-sm shadow-soft">
          <h2 className="font-serif text-2xl font-semibold">{t("confirmation.contactUsed")}</h2>
          <p className="mt-3">{order.contact.fullName}</p>
          <p>
            <ContactPhoneDisplay phone={order.contact.phone} />
          </p>
          {order.contact.email ? <p>{order.contact.email}</p> : null}
          <p className="mt-2">
            {t("confirmation.delivery")}:{" "}
            {order.contact.deliveryPreference === "pickup"
              ? t("checkout.pickup")
              : t("checkout.delivery")}
            {order.contact.deliveryPreference === "delivery"
              ? " — We will call you to arrange this."
              : ""}
          </p>
          {order.contact.note ? <p className="mt-2 text-ink-700">{order.contact.note}</p> : null}
        </section>

        {order.status === "awaiting_payment" ? (
          <section className="rounded-2xl border border-red-200 bg-red-50/40 p-5 text-sm">
            <h2 className="font-serif text-xl font-semibold text-ink-950">
              {t("confirmation.cancelTitle")}
            </h2>
            <p className="mt-1 text-ink-700">{t("confirmation.cancelBody")}</p>
            <button
              type="button"
              onClick={() => void cancel()}
              disabled={cancelling}
              className="mt-3 inline-flex min-h-10 items-center rounded-md border border-red-300 bg-surface-raised px-3 font-semibold text-red-900 disabled:opacity-50"
            >
              {cancelling ? t("confirmation.cancelling") : t("confirmation.cancelButton")}
            </button>
          </section>
        ) : null}
      </div>

      <aside className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft lg:sticky lg:top-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ink-500">
          {t("amountDue")}
        </p>
        <p className="mt-1 font-serif text-4xl font-semibold">{money(summary.amountDueNowMinor)}</p>
        <p className="mt-2 text-sm text-ink-600">
          {t("confirmation.balance")}: {money(summary.balanceMinor)}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Link
            href={`/track?code=${encodeURIComponent(order.code)}`}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-ink-950 px-4 text-sm font-semibold text-cream"
          >
            {t("confirmation.track")}
          </Link>
          <Link
            href="/projects"
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-line px-4 text-sm font-semibold text-ink-800"
          >
            {t("confirmation.backProjects")}
          </Link>
        </div>
        {order.contact.email ? (
          <p className="mt-4 text-xs text-ink-600">
            A confirmation was sent to {order.contact.email} when the email service is available.
          </p>
        ) : null}
      </aside>
    </div>
  );
}
