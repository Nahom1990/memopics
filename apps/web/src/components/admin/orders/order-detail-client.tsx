"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Card } from "@photobook/ui";

import { adminOrderRequest, money, STAGES, STATUSES, statusLabel } from "@/lib/admin-orders-client";

type Dict = Record<string, unknown>;
const asDict = (v: unknown): Dict => (v && typeof v === "object" ? (v as Dict) : {});
const asList = (v: unknown): Dict[] => (Array.isArray(v) ? (v as Dict[]) : []);
const str = (v: unknown, fallback = "") =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : fallback;

export function OrderDetailClient({
  orderId,
  role,
}: {
  orderId: string;
  role: "admin" | "designer";
}) {
  const [order, setOrder] = useState<Dict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [stage, setStage] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [customerMessage, setCustomerMessage] = useState("");
  const [reopen, setReopen] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [payment, setPayment] = useState({
    amount: "",
    bank: "",
    reference: "",
    date: "",
    note: "",
  });
  const [voidReason, setVoidReason] = useState("");
  const [refund, setRefund] = useState({
    amount: "",
    method: "Manual refund",
    reference: "",
    note: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    const result = await adminOrderRequest<{ order: Dict }>(`/v1/admin/orders/${orderId}`);
    if (!result.ok || !result.data) setError(result.detail);
    else {
      setOrder(result.data.order);
      setError(null);
      setStatus(str(result.data.order.status));
      setStage(str(result.data.order.productionStage));
    }
    setLoading(false);
  }, [orderId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load remote order data on mount
    void load();
  }, [load]);

  async function mutate(
    success: string,
    request: () => Promise<{ ok: boolean; detail: string | null }>,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await request();
    if (!result.ok) setError(result.detail);
    else {
      setNotice(success);
      await load();
    }
    setBusy(false);
  }

  if (loading && !order) return <p>Loading order…</p>;
  if (!order)
    return (
      <p role="alert" className="text-danger">
        {error ?? "Order unavailable."}
      </p>
    );

  const contact = asDict(order.contact);
  const summary = asDict(order.paymentSummary);
  const item = asDict(order.item);
  const selections = asDict(order.selections);
  const statusMeta = asDict(order.statusMeta);
  const consent = asDict(order.consent);
  const notes = asList(order.internalNotes);
  const reports = asList(order.paymentReports).filter((r) => str(r.status) === "pending");
  const payments = asList(order.payments);
  const events = asList(order.events);
  const timeline = asList(order.timeline);
  const quoteLines = asList(order.quoteLines);
  const warnings = asList(order.acknowledgedWarnings);
  const audit = asList(order.audit);
  const currency = str(order.currency, "ETB");
  const due = Number(summary.amountDueNowMinor ?? 0);
  const canProduction = Boolean(statusMeta.canMoveToInProgress);
  const allowed = (
    Array.isArray(statusMeta.allowedTransitions) ? (statusMeta.allowedTransitions as string[]) : []
  ).filter((s) => role === "admin" || ["payment_received", "in_progress", "ready"].includes(s));

  function applyReportDetails(report: Dict) {
    setPayment({
      amount: String(due || ""),
      bank: str(report.bankName),
      reference: str(report.reference),
      date: "",
      note: "",
    });
  }
  async function markPaymentReceived() {
    await mutate("Status updated to payment received.", async () => {
      const r = await adminOrderRequest(`/v1/admin/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "payment_received",
          revision: Number(order!.revision),
          reopen: false,
        }),
      });
      return r;
    });
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-red-50 p-3 text-sm text-danger"
        >
          <p>{error}</p>
          {error.includes("changed elsewhere") || error.includes("reload") ? (
            <Button type="button" size="sm" onClick={() => void load()}>
              Reload order
            </Button>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-lg border border-brand-300 bg-brand-50 p-3 text-sm">
          {notice}
        </p>
      ) : null}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-ink-500">
              Order {role === "designer" ? "production ticket" : "detail"}
            </p>
            <h2 className="font-serif text-3xl font-semibold">{str(order.code)}</h2>
            <p className="mt-1 text-sm capitalize">
              {statusLabel(str(order.status))} ·{" "}
              {str(order.productionStage) || "No production stage yet"} · revision{" "}
              {str(order.revision)}
            </p>
            <p className="text-xs text-ink-600">
              Created {new Date(str(order.createdAt)).toLocaleString()}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              className="inline-flex min-h-11 items-center rounded-md border border-line px-3 text-sm font-medium"
              href={`/admin/order-sheet/${orderId}`}
            >
              Order sheet
            </Link>
            <Link
              className="inline-flex min-h-11 items-center rounded-md border border-line px-3 text-sm font-medium"
              href={`/admin/orders/${orderId}/production`}
            >
              Production copy
            </Link>
            {role === "admin" && order.projectId ? (
              <Link
                className="inline-flex min-h-11 items-center rounded-md border border-line px-3 text-sm font-medium"
                href={`/projects/${str(order.projectId)}/editor`}
              >
                Open customer project
              </Link>
            ) : null}
          </div>
        </div>
      </Card>

      {role === "admin" ? (
        <>
          <Card className="p-5">
            <h3 className="font-serif text-xl font-semibold">Customer</h3>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-ink-500">Name</dt>
                <dd>{str(contact.fullName)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-500">Phone</dt>
                <dd>
                  <a className="underline" href={`tel:${str(contact.phone)}`}>
                    {str(contact.phone)}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-500">Email</dt>
                <dd>
                  {str(contact.email) ? (
                    <a className="underline" href={`mailto:${str(contact.email)}`}>
                      {str(contact.email)}
                    </a>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-500">Delivery preference</dt>
                <dd className="capitalize">{str(contact.deliveryPreference)}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-ink-500">Customer note</dt>
                <dd>{str(contact.note) || "—"}</dd>
              </div>
            </dl>
            <div className="mt-4 rounded-lg border border-danger/40 p-3">
              <h4 className="font-semibold text-danger">Erasure / retention</h4>
              <p className="mt-1 text-xs">
                Replaces name, phone, email and note with anonymised placeholders. Order amounts,
                status and prices stay. Order/contact record retention is configurable (default 7
                years; owner legal review required before launch).
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="mt-2"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Erase customer personal data on this order? This is audited and cannot be undone.",
                    )
                  )
                    void mutate("Customer personal data erased.", async () =>
                      adminOrderRequest(`/v1/admin/orders/${orderId}/erasure`, {
                        method: "POST",
                        body: JSON.stringify({ confirm: true }),
                      }),
                    );
                }}
              >
                Erase customer personal data
              </Button>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-serif text-xl font-semibold">Book and price snapshot</h3>
            <p className="mt-1 text-sm">
              {str(order.projectTitle)} · {str(item.size)} · {str(item.binding)} · {str(item.cover)}{" "}
              · {str(selections.copies, "1")} copies
            </p>
            <p className="mt-1 text-xs">
              Price list version {str(order.priceListVersion)} · paper {str(selections.paperKey)}
            </p>
            <ul className="mt-3 divide-y divide-line text-sm">
              {quoteLines.map((line, i) => (
                <li key={i} className="flex justify-between py-1">
                  <span>{str(line.label)}</span>
                  <span>{money(Number(line.amountMinor ?? 0), currency)}</span>
                </li>
              ))}
              <li className="flex justify-between py-2 font-semibold">
                <span>Total</span>
                <span>{money(Number(order.totalMinor ?? 0), currency)}</span>
              </li>
              <li className="flex justify-between py-1">
                <span>Due now / deposit</span>
                <span>{money(due, currency)}</span>
              </li>
              <li className="flex justify-between py-1">
                <span>Paid</span>
                <span>{money(Number(summary.netPaidMinor ?? 0), currency)}</span>
              </li>
              <li className="flex justify-between py-1">
                <span>Balance</span>
                <span>
                  {money(
                    Math.max(0, Number(order.totalMinor ?? 0) - Number(summary.netPaidMinor ?? 0)),
                    currency,
                  )}
                </span>
              </li>
            </ul>
            <h4 className="mt-4 font-semibold">Acknowledged pre-flight warnings</h4>
            {warnings.length ? (
              <ul className="mt-1 list-disc pl-5 text-sm">
                {warnings.map((w, i) => (
                  <li key={i}>{str(w.message)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-600">None.</p>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="font-serif text-xl font-semibold">Payments</h3>
            {reports.map((r) => (
              <div
                key={str(r.id)}
                className="border-amber-400 bg-amber-50 my-3 rounded-lg border p-3"
                role="status"
              >
                <p className="font-semibold">Customer reports payment</p>
                <p className="text-sm">
                  Bank: {str(r.bankName)} · Reference: {str(r.reference)}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={() => applyReportDetails(r)}>
                    Use these details
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void mutate("Payment report dismissed.", async () =>
                        adminOrderRequest(
                          `/v1/admin/orders/${orderId}/payment-reports/${str(r.id)}/dismiss`,
                          { method: "POST", body: "{}" },
                        ),
                      )
                    }
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
            {canProduction && status === "awaiting_payment" ? (
              <div className="my-3 rounded-lg border border-brand-300 bg-brand-50 p-3">
                <p className="text-sm font-medium">Required deposit is covered.</p>
                <Button
                  type="button"
                  size="sm"
                  className="mt-2"
                  disabled={busy}
                  onClick={() => void markPaymentReceived()}
                >
                  Mark as payment received
                </Button>
              </div>
            ) : null}
            <form
              className="mt-3 grid gap-2 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                void mutate("Payment recorded.", async () => {
                  const r = await adminOrderRequest(`/v1/admin/orders/${orderId}/payments`, {
                    method: "POST",
                    body: JSON.stringify({
                      amountMinor: Math.round(Number(payment.amount) * 100),
                      bankName: payment.bank,
                      reference: payment.reference,
                      ...(payment.date ? { receivedAt: new Date(payment.date).toISOString() } : {}),
                      note: payment.note,
                    }),
                  });
                  return r;
                });
              }}
            >
              <label className="text-xs">
                Amount ({currency})
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                  value={payment.amount}
                  onChange={(e) => setPayment({ ...payment, amount: e.target.value })}
                />
              </label>
              <label className="text-xs">
                Bank
                <input
                  required
                  className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                  value={payment.bank}
                  onChange={(e) => setPayment({ ...payment, bank: e.target.value })}
                />
              </label>
              <label className="text-xs">
                Reference
                <input
                  className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                  value={payment.reference}
                  onChange={(e) => setPayment({ ...payment, reference: e.target.value })}
                />
              </label>
              <label className="text-xs">
                Received date
                <input
                  type="date"
                  className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                  value={payment.date}
                  onChange={(e) => setPayment({ ...payment, date: e.target.value })}
                />
              </label>
              <label className="text-xs sm:col-span-2">
                Note
                <input
                  className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                  value={payment.note}
                  onChange={(e) => setPayment({ ...payment, note: e.target.value })}
                />
              </label>
              {payment.amount && Math.round(Number(payment.amount) * 100) !== due ? (
                <p className="text-amber-800 text-xs sm:col-span-2">
                  This differs from the amount due now ({money(due, currency)}).
                </p>
              ) : null}
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" disabled={busy}>
                  Record payment
                </Button>
              </div>
            </form>
            <ul className="mt-4 divide-y divide-line text-sm">
              {payments.map((p) => (
                <li key={str(p.id)} className="py-2">
                  <span className="font-medium">
                    {str(p.kind)} {money(Number(p.amountMinor ?? 0), currency)}
                  </span>{" "}
                  · {str(p.bankName) || "—"} · ref {str(p.reference) || "—"} · received{" "}
                  {new Date(str(p.receivedAt)).toLocaleDateString()} · by {str(p.recordedBy) || "—"}
                  {p.voidedAt ? (
                    <span className="text-danger"> · VOID: {str(p.voidReason)}</span>
                  ) : (
                    <span className="ml-2 inline-flex gap-1">
                      <input
                        aria-label="Void reason"
                        placeholder="Void reason"
                        className="min-h-9 rounded border border-line px-2"
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={busy || voidReason.trim().length < 2}
                        onClick={() =>
                          void mutate("Payment voided (record kept).", async () =>
                            adminOrderRequest(
                              `/v1/admin/orders/${orderId}/payments/${str(p.id)}/void`,
                              { method: "POST", body: JSON.stringify({ reason: voidReason }) },
                            ),
                          )
                        }
                      >
                        Void
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {status === "cancelled" ? (
              <form
                className="mt-4 grid gap-2 border-t pt-3 sm:grid-cols-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void mutate("Refund recorded.", async () =>
                    adminOrderRequest(`/v1/admin/orders/${orderId}/refunds`, {
                      method: "POST",
                      body: JSON.stringify({
                        amountMinor: Math.round(Number(refund.amount) * 100),
                        method: refund.method,
                        reference: refund.reference,
                        note: refund.note,
                      }),
                    }),
                  );
                }}
              >
                <h4 className="font-semibold sm:col-span-3">
                  Manual refund for cancelled paid order
                </h4>
                <label className="text-xs">
                  Amount
                  <input
                    required
                    type="number"
                    step="0.01"
                    className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                    value={refund.amount}
                    onChange={(e) => setRefund({ ...refund, amount: e.target.value })}
                  />
                </label>
                <label className="text-xs">
                  Method
                  <input
                    className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                    value={refund.method}
                    onChange={(e) => setRefund({ ...refund, method: e.target.value })}
                  />
                </label>
                <label className="text-xs">
                  Reference
                  <input
                    className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                    value={refund.reference}
                    onChange={(e) => setRefund({ ...refund, reference: e.target.value })}
                  />
                </label>
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm" disabled={busy}>
                    Record refund
                  </Button>
                </div>
              </form>
            ) : null}
          </Card>
        </>
      ) : null}

      <Card className="p-5">
        <h3 className="font-serif text-xl font-semibold">Status timeline and controls</h3>
        {role === "designer" ? (
          <p className="mt-1 text-sm">
            Designer view: size {str(order.size) || "read-only"} · binding{" "}
            {str(order.binding) || "read-only"} · cover {str(order.cover) || "read-only"}. Design
            edits only; pricing and customer details are hidden.
          </p>
        ) : null}
        <ol className="mt-3 space-y-2 text-sm">
          {(role === "admin" ? events : timeline).map((e) => (
            <li key={str(e.id)} className="rounded border border-line p-2">
              <span className="font-medium capitalize">{str(e.toStatus) || str(e.status)}</span>
              {str(e.productionStage) ? ` · ${str(e.productionStage)}` : ""} ·{" "}
              {new Date(str(e.createdAt)).toLocaleString()}
              {str(e.customerMessage || e.message) ? (
                <div>Customer: {str(e.customerMessage || e.message)}</div>
              ) : null}
              {str(e.note) ? <div>Internal: {str(e.note)}</div> : null}
            </li>
          ))}
        </ol>
        <form
          className="mt-4 grid gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const body: Dict = { status, revision: Number(order.revision), reopen };
            if (reason) body.reason = reason;
            if (note) body.note = note;
            if (customerMessage && role === "admin") body.customerMessage = customerMessage;
            if (stage && status === "in_progress") body.productionStage = stage;
            void mutate("Order status updated.", async () =>
              adminOrderRequest(`/v1/admin/orders/${orderId}/status`, {
                method: "PATCH",
                body: JSON.stringify(body),
              }),
            );
          }}
        >
          <label className="text-xs">
            Move to
            <select
              className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {[str(order.status), ...allowed, ...(role === "admin" ? STATUSES : [])]
                .filter((v, i, a) => v && a.indexOf(v) === i)
                .map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs">
            Production stage (inside in progress)
            <select
              className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
            >
              <option value="">None</option>
              {STAGES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            Reason (required for cancel after payment, moving back, reopen)
            <input
              className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <label className="text-xs">
            Internal note (staff only)
            <input
              className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {role === "admin" ? (
            <label className="text-xs sm:col-span-2">
              Customer-visible message (shown on tracking timeline and status email)
              <input
                className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
                value={customerMessage}
                onChange={(e) => setCustomerMessage(e.target.value)}
              />
            </label>
          ) : null}
          {role === "admin" ? (
            <label className="flex min-h-11 items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={reopen}
                onChange={(e) => setReopen(e.target.checked)}
              />{" "}
              Reopen closed order (requires reason)
            </label>
          ) : null}
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" disabled={busy}>
              Update status
            </Button>
          </div>
        </form>
      </Card>

      {role === "admin" ? (
        <>
          <Card className="p-5">
            <h3 className="font-serif text-xl font-semibold">Internal notes</h3>
            <form
              className="mt-2 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void mutate("Note added.", async () =>
                  adminOrderRequest(`/v1/admin/orders/${orderId}/notes`, {
                    method: "POST",
                    body: JSON.stringify({ body: newNote }),
                  }),
                );
                setNewNote("");
              }}
            >
              <label className="flex-1 text-xs">
                Append-only note
                <textarea
                  required
                  className="mt-1 min-h-20 w-full rounded-md border border-line p-2"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
              </label>
              <div className="self-end">
                <Button type="submit" size="sm" disabled={busy || !newNote.trim()}>
                  Add note
                </Button>
              </div>
            </form>
            <ul className="mt-3 space-y-2 text-sm">
              {notes.map((n) => (
                <li key={str(n.id)} className="rounded border border-line p-2">
                  {str(n.body)}
                  <div className="text-xs text-ink-500">
                    {new Date(str(n.createdAt)).toLocaleString()} · {str(n.authorUserId)}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <h3 className="font-serif text-xl font-semibold">Consent record</h3>
            {Object.keys(consent).length ? (
              <dl className="mt-2 grid gap-1 text-sm">
                <div>
                  <dt className="inline font-medium">Text version: </dt>
                  <dd className="inline">{str(consent.textVersion)}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Privacy page version: </dt>
                  <dd className="inline">{str(consent.privacyPageVersion)}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Consent wording: </dt>
                  <dd className="inline">“{str(consent.consentText)}”</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Shown: </dt>
                  <dd className="inline">{new Date(str(consent.shownAt)).toLocaleString()}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">IP hash: </dt>
                  <dd className="inline">{str(consent.ipHash) || "—"}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">User agent summary: </dt>
                  <dd className="inline">{str(consent.userAgentSummary) || "—"}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-sm">No consent record.</p>
            )}
          </Card>
          <Card className="p-5">
            <h3 className="font-serif text-xl font-semibold">Audit trail</h3>
            <ul className="mt-2 space-y-1 text-xs">
              {audit.map((a) => (
                <li key={str(a.id)}>
                  {new Date(str(a.createdAt)).toLocaleString()} — {str(a.action)}
                </li>
              ))}
            </ul>
          </Card>
        </>
      ) : null}
    </div>
  );
}
