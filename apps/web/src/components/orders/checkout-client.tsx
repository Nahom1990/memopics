"use client";

import { expandQuoteForCopies, normalisePhone } from "@photobook/orders";
import { PricingError, listOptions, quote } from "@photobook/pricing";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";
import { publicEnv } from "@/env.public";
import {
  fetchActivePricing,
  fetchOrderConfig,
  formatMinor,
  placeOrder,
  type BankAccount,
  type OrderConfig,
} from "@/lib/order-client";
import {
  fetchDocument,
  fetchProject,
  type ProjectDetail,
  type SavedDocument,
} from "@/lib/project-client";

type PricingDoc = Awaited<ReturnType<typeof fetchActivePricing>>["document"];
type Selection = {
  paperKey: string;
  bindingVariantKey: string;
  coverVariantKey: string;
  premiumBoard: boolean;
  extras: string[];
  copies: number;
};
interface Initial {
  project: ProjectDetail;
  document: SavedDocument;
  pricing: {
    version: { id: string; version: number };
    document: PricingDoc;
    bankAccounts: BankAccount[];
  };
  config: OrderConfig;
}
const EMPTY_CONTACT = {
  fullName: "",
  phone: "",
  email: "",
  note: "",
  deliveryPreference: "pickup" as "pickup" | "delivery",
};

function storedWarnings(id: string): string[] {
  try {
    const raw = sessionStorage.getItem(`luma-order-ack:${id}`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function CheckoutClient({ projectId }: { projectId: string }) {
  const t = useCopy("orders");
  const router = useRouter();
  const [initial, setInitial] = useState<Initial | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [contact, setContact] = useState(EMPTY_CONTACT);
  const [consent, setConsent] = useState(false);
  const [warnings, setWarnings] = useState<Array<{ id: string; message: string }>>([]);
  const [blockers, setBlockers] = useState<Array<{ id: string; message: string }>>([]);
  const [ack, setAck] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idem = useRef<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [project, document, pricing, config] = await Promise.all([
        fetchProject(projectId),
        fetchDocument(projectId),
        fetchActivePricing(),
        fetchOrderConfig(),
      ]);
      if (!document) throw new Error(t("checkout.error"));
      setInitial({ project, document, pricing, config });
      const product = project.productConfig ?? {
        size: document.document.product.size,
        binding: document.document.product.binding,
        cover: document.document.product.coverType,
        pageCount: document.document.product.pageCount,
      };
      const opts = listOptions(
        {
          size: product.size,
          binding: product.binding,
          cover: product.cover,
          pageCount: product.pageCount,
        },
        pricing.document,
      );
      setSelection(
        (old) =>
          old ?? {
            paperKey: opts.defaultPaperKey ?? opts.papers.find((p) => p.available)?.key ?? "",
            bindingVariantKey:
              opts.bindings.find((b) => b.selected)?.key ??
              opts.bindings.find((b) => b.available)?.key ??
              "",
            coverVariantKey:
              opts.covers.find((c) => c.selected)?.key ??
              opts.covers.find((c) => c.available)?.key ??
              "",
            premiumBoard: false,
            extras: [],
            copies: 1,
          },
      );
      const last = config.lastContact;
      setContact((c) => ({
        ...c,
        fullName: c.fullName || last?.fullName || "",
        phone: c.phone || last?.phone || "",
        email: c.email || last?.email || "",
        deliveryPreference:
          c.deliveryPreference === "pickup"
            ? (last?.deliveryPreference ?? "pickup")
            : c.deliveryPreference,
      }));
      const res = await fetch(
        `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}/v1/projects/${projectId}/preflight`,
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
      );
      if (res.ok) {
        const body = (await res.json()) as {
          issues: Array<{ id: string; severity: string; message: string }>;
        };
        setBlockers(body.issues.filter((i) => i.severity === "critical"));
        const next = body.issues.filter((i) => i.severity === "warning");
        setWarnings(next);
        const stored = new Set(storedWarnings(projectId));
        if (next.length > 0 && next.every((i) => stored.has(i.id))) setAck(true);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load remote checkout data on mount
    void load();
  }, [load]);

  const config = useMemo(() => {
    if (!initial) return null;
    return (
      initial.project.productConfig ?? {
        size: initial.document.document.product.size,
        binding: initial.document.document.product.binding,
        cover: initial.document.document.product.coverType,
        pageCount: initial.document.document.product.pageCount,
      }
    );
  }, [initial]);
  const options = useMemo(() => {
    if (!initial || !config) return null;
    try {
      return listOptions(config, initial.pricing.document);
    } catch {
      return null;
    }
  }, [initial, config]);
  const currency = initial?.pricing.document.settings.currency ?? "ETB";
  const money = useCallback((minor: number) => formatMinor(minor, currency), [currency]);
  const quoted = useMemo(() => {
    if (!initial || !config || !selection)
      return { value: null, error: null } as {
        value: ReturnType<typeof expandQuoteForCopies> | null;
        error: string | null;
      };
    try {
      const single = quote(
        {
          pageCount: config.pageCount,
          size: config.size,
          binding: config.binding,
          cover: config.cover,
          ...selection,
        },
        initial.pricing.document,
        initial.pricing.document.settings,
      );
      return {
        value: expandQuoteForCopies(
          single,
          selection.copies,
          initial.pricing.document.settings.depositPercent,
        ),
        error: null,
      };
    } catch (cause) {
      return {
        value: null,
        error: cause instanceof PricingError ? cause.message : t("checkout.quoteUnavailable"),
      };
    }
  }, [initial, config, selection, t]);
  const delta = useCallback(
    (patch: Partial<Selection>) => {
      if (!initial || !config || !selection || !quoted.value) return "";
      try {
        const c = { ...selection, ...patch };
        const single = quote(
          {
            pageCount: config.pageCount,
            size: config.size,
            binding: config.binding,
            cover: config.cover,
            ...c,
          },
          initial.pricing.document,
          initial.pricing.document.settings,
        );
        const diff =
          expandQuoteForCopies(single, c.copies, initial.pricing.document.settings.depositPercent)
            .totalMinor - quoted.value.totalMinor;
        return diff === 0 ? "Included" : `${diff > 0 ? "+" : "−"} ${money(Math.abs(diff))}`;
      } catch {
        return "";
      }
    },
    [initial, config, selection, quoted.value, money],
  );
  const phone = useMemo(() => {
    if (!initial || contact.phone.trim().length < 6) return null;
    try {
      return normalisePhone(contact.phone, initial.config.defaultPhoneCountry);
    } catch {
      return null;
    }
  }, [contact.phone, initial]);
  const emailOk = !contact.email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim());
  const valid = Boolean(
    initial &&
    selection &&
    quoted.value &&
    contact.fullName.trim().length >= 2 &&
    phone &&
    emailOk &&
    consent &&
    !submitting &&
    blockers.length === 0 &&
    (warnings.length === 0 || ack),
  );

  async function submit() {
    if (!valid || !initial || !selection || !quoted.value) return;
    const key =
      idem.current ??
      (idem.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `order-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    setSubmitting(true);
    setError(null);
    try {
      const order = await placeOrder(
        {
          projectId,
          documentRevision: initial.document.revision,
          expectedPriceListVersionId: initial.pricing.version.id,
          expectedTotalMinor: quoted.value.totalMinor,
          selections: selection,
          acknowledgedWarningIds: warnings.length ? (ack ? warnings.map((w) => w.id) : []) : [],
          contact: { ...contact, email: contact.email.trim() || undefined },
          privacyConsent: {
            textVersion: initial.config.consent.textVersion,
            privacyVersion: initial.config.consent.privacyPageVersion,
          },
        },
        key,
      );
      router.push(`/orders/${encodeURIComponent(order.code)}/confirmation`);
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      const body = (cause as { body?: { code?: string; detail?: string } }).body;
      if (status === 409 && body?.code === "price_changed") {
        await load();
        setError(t("checkout.priceChanged"));
      } else if (status === 422 && body?.code === "consent_version_mismatch") {
        await load();
        setConsent(false);
        setError(t("checkout.consentChanged"));
      } else if (status === 409 && body?.code === "document_changed")
        setError(t("checkout.documentChanged"));
      else if (status === 409) setError(t("checkout.error"));
      else setError(body?.detail ?? (cause instanceof Error ? cause.message : t("checkout.error")));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !initial) return <p className="mt-8 text-sm text-ink-600">{t("loading")}</p>;
  if (!initial || !config || !selection)
    return (
      <div
        role="alert"
        className="mt-8 rounded-xl border border-danger/30 bg-red-50 p-5 text-sm text-red-900"
      >
        <p>{error ?? t("loadError")}</p>
        <button type="button" onClick={() => void load()} className="mt-3 underline">
          {t("retry")}
        </button>
      </div>
    );
  if (initial.project.orderLocked)
    return (
      <div className="mt-8 rounded-xl border border-line bg-surface-raised p-6">
        <p className="font-semibold">This book has been ordered.</p>
        {initial.project.orderCode ? (
          <Link
            className="mt-3 inline-flex underline"
            href={`/orders/${initial.project.orderCode}`}
          >
            {t("editor:viewOrder")}
          </Link>
        ) : null}
      </div>
    );
  const q = quoted.value;

  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <div className="space-y-6">
        <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink-950">
                {initial.project.title}
              </h2>
              <p className="mt-1 text-sm text-ink-600">
                {config.size} · {config.binding} · {config.cover} · {t("checkout.pages")}{" "}
                {config.pageCount}
              </p>
            </div>
            <Link
              href={`/projects/${projectId}/editor`}
              className="inline-flex min-h-10 items-center rounded-md border border-line px-3 text-sm font-semibold text-ink-800"
            >
              {t("checkout.changeEditor")}
            </Link>
          </div>
          {blockers.length > 0 ? (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
            >
              <p className="font-semibold">{t("checkout.preflightCritical")}</p>
              <ul className="mt-2 list-disc pl-5">
                {blockers.map((b) => (
                  <li key={b.id}>{b.message}</li>
                ))}
              </ul>
              <Link href={`/projects/${projectId}/editor`} className="mt-2 inline-flex underline">
                {t("checkout.backToEditor")}
              </Link>
            </div>
          ) : null}
          {warnings.length > 0 ? (
            <div className="border-amber-300 bg-amber-50 text-amber-950 mt-4 rounded-xl border p-4 text-sm">
              <p className="font-semibold">{t("checkout.preflightWarnings")}</p>
              <ul className="mt-2 list-disc pl-5 text-xs">
                {warnings.map((w) => (
                  <li key={w.id}>{w.message}</li>
                ))}
              </ul>
              <label className="mt-3 flex gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-brand-700"
                />
                <span>{t("checkout.acknowledgeWarnings")}</span>
              </label>
            </div>
          ) : null}
        </section>

        <fieldset className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <legend className="px-1 font-serif text-xl font-semibold">{t("checkout.paper")}</legend>
          <div className="mt-3 space-y-2">
            {options?.papers.map((p) => (
              <label
                key={p.key}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${selection.paperKey === p.key ? "border-brand-500 bg-brand-50" : "border-line"} ${!p.available ? "opacity-55" : ""}`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="paper"
                    checked={selection.paperKey === p.key}
                    disabled={!p.available}
                    onChange={() => setSelection({ ...selection, paperKey: p.key })}
                    className="h-4 w-4 accent-brand-700"
                  />
                  {p.label}
                </span>
                <span className="text-xs font-semibold">
                  {p.available ? delta({ paperKey: p.key }) : t("checkout.unavailable")}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <legend className="px-1 font-serif text-xl font-semibold">
            {t("checkout.bindingOption")}
          </legend>
          <div className="mt-3 space-y-2">
            {options?.bindings.map((b) => (
              <label
                key={b.key}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${selection.bindingVariantKey === b.key ? "border-brand-500 bg-brand-50" : "border-line"} ${!b.available ? "opacity-55" : ""}`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="binding"
                    checked={selection.bindingVariantKey === b.key}
                    disabled={!b.available}
                    onChange={() => setSelection({ ...selection, bindingVariantKey: b.key })}
                    className="h-4 w-4 accent-brand-700"
                  />
                  {b.label}
                </span>
                <span className="text-xs font-semibold">
                  {b.available ? delta({ bindingVariantKey: b.key }) : t("checkout.unavailable")}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-4 text-sm font-semibold">{t("checkout.premiumBoard")}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label
              className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${!selection.premiumBoard ? "border-brand-500 bg-brand-50" : "border-line"}`}
            >
              <span className="flex items-center gap-2">
                <input
                  type="radio"
                  name="board"
                  checked={!selection.premiumBoard}
                  onChange={() => setSelection({ ...selection, premiumBoard: false })}
                  className="h-4 w-4 accent-brand-700"
                />
                {t("checkout.standardLayflat")}
              </span>
              <span className="text-xs font-semibold">{delta({ premiumBoard: false })}</span>
            </label>
            <label
              className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${selection.premiumBoard ? "border-brand-500 bg-brand-50" : "border-line"} ${!options?.premiumBoard.available ? "opacity-55" : ""}`}
            >
              <span className="flex items-center gap-2">
                <input
                  type="radio"
                  name="board"
                  disabled={!options?.premiumBoard.available}
                  checked={selection.premiumBoard}
                  onChange={() => setSelection({ ...selection, premiumBoard: true })}
                  className="h-4 w-4 accent-brand-700"
                />
                {options?.premiumBoard.name ?? t("checkout.premiumBoard")}
              </span>
              <span className="text-xs font-semibold">
                {options?.premiumBoard.available
                  ? delta({ premiumBoard: true })
                  : t("checkout.unavailable")}
              </span>
            </label>
          </div>
          <p className="mt-2 text-xs text-ink-600">
            Premium board adds a rigid flush-mounted board for a heavier, gallery-style lay-flat
            book. Standard lay-flat uses the regular cover board.
          </p>
          <p className="mt-4 text-sm font-semibold">{t("checkout.coverOption")}</p>
          <div className="mt-2 space-y-2">
            {options?.covers.map((c) => (
              <label
                key={c.key}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${selection.coverVariantKey === c.key ? "border-brand-500 bg-brand-50" : "border-line"} ${!c.available ? "opacity-55" : ""}`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="cover"
                    checked={selection.coverVariantKey === c.key}
                    disabled={!c.available}
                    onChange={() => setSelection({ ...selection, coverVariantKey: c.key })}
                    className="h-4 w-4 accent-brand-700"
                  />
                  {c.label}
                </span>
                <span className="text-xs font-semibold">
                  {c.available ? delta({ coverVariantKey: c.key }) : t("checkout.unavailable")}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {options && options.extras.length > 0 ? (
          <fieldset className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
            <legend className="px-1 font-serif text-xl font-semibold">
              {t("checkout.extras")}
            </legend>
            <div className="mt-3 space-y-2">
              {options.extras.map((e) => {
                const checked = selection.extras.includes(e.key);
                const next = checked
                  ? selection.extras.filter((k) => k !== e.key)
                  : [...selection.extras, e.key];
                return (
                  <label
                    key={e.key}
                    className={`flex min-h-12 items-start justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${checked ? "border-brand-500 bg-brand-50" : "border-line"} ${!e.available ? "opacity-55" : ""}`}
                  >
                    <span className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!e.available}
                        onChange={() => setSelection({ ...selection, extras: next })}
                        className="mt-1 h-4 w-4 accent-brand-700"
                      />
                      <span>
                        <span className="font-medium">{e.label}</span>
                        {e.description ? (
                          <span className="block text-xs text-ink-600">{e.description}</span>
                        ) : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold">
                      {e.available ? delta({ extras: next }) : t("checkout.unavailable")}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="copies" className="font-serif text-xl font-semibold">
              {t("checkout.copies")}
            </label>
            <select
              id="copies"
              value={selection.copies}
              onChange={(e) => setSelection({ ...selection, copies: Number(e.target.value) })}
              className="min-h-11 rounded-md border border-line bg-surface-raised px-3 text-sm"
            >
              {Array.from({ length: initial.config.maxCopies }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft">
          <h2 className="font-serif text-xl font-semibold">{t("checkout.contact")}</h2>
          {initial.config.lastContact ? (
            <p className="mt-1 text-xs text-ink-600">{t("checkout.signedInPrefill")}</p>
          ) : null}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm">
              <span className="font-medium">{t("checkout.fullName")}</span>
              <input
                required
                autoComplete="name"
                value={contact.fullName}
                onChange={(e) => setContact({ ...contact, fullName: e.target.value })}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3"
              />
            </label>
            <label className="text-sm">
              <span className="font-medium">{t("checkout.phone")}</span>
              <input
                required
                type="tel"
                autoComplete="tel"
                placeholder={initial.config.defaultPhoneCountry === "ET" ? "0911 234 567" : ""}
                value={contact.phone}
                onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                aria-invalid={contact.phone.trim().length > 5 && !phone}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3"
              />
              <span className="mt-1 block text-xs text-ink-600">{t("checkout.phoneHint")}</span>
              {contact.phone.trim().length > 5 && !phone ? (
                <span className="mt-1 block text-xs text-danger">{t("checkout.invalidPhone")}</span>
              ) : null}
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="font-medium">{t("checkout.email")}</span>
              <input
                type="email"
                autoComplete="email"
                value={contact.email}
                onChange={(e) => setContact({ ...contact, email: e.target.value })}
                aria-invalid={!emailOk}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-raised px-3"
              />
              <span className="mt-1 block text-xs text-ink-600">{t("checkout.emailHint")}</span>
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="font-medium">{t("checkout.note")}</span>
              <textarea
                rows={3}
                value={contact.note}
                onChange={(e) => setContact({ ...contact, note: e.target.value })}
                className="mt-1 w-full rounded-md border border-line bg-surface-raised px-3 py-2"
              />
            </label>
          </div>
          <fieldset className="mt-5">
            <legend className="text-sm font-medium">{t("checkout.delivery")}</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {(["pickup", "delivery"] as const).map((p) => (
                // eslint-disable-next-line jsx-a11y/label-has-associated-control
                <label
                  key={p}
                  htmlFor={`delivery-${p}`}
                  className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${contact.deliveryPreference === p ? "border-brand-500 bg-brand-50" : "border-line"}`}
                >
                  <input
                    id={`delivery-${p}`}
                    type="radio"
                    name="delivery"
                    checked={contact.deliveryPreference === p}
                    onChange={() => setContact({ ...contact, deliveryPreference: p })}
                    className="mt-1 h-4 w-4 accent-brand-700"
                  />
                  <span>
                    <span className="font-medium">{t(`checkout.${p}`)}</span>
                    <span className="block text-xs text-ink-600">{t(`checkout.${p}Hint`)}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-ink-700">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              I agree to the{" "}
              <Link href={initial.config.consent.privacyUrl} className="underline">
                {t("checkout.privacy")}
              </Link>{" "}
              and to Luma using these details to fulfil this order.
              <span className="mt-1 block text-[0.7rem] text-ink-600">
                {t("checkout.consentVersion", {
                  textVersion: initial.config.consent.textVersion,
                  privacyVersion: initial.config.consent.privacyPageVersion,
                })}
              </span>
            </span>
          </label>
        </section>
      </div>

      <aside
        className="rounded-2xl border border-line bg-surface-raised p-5 shadow-soft lg:sticky lg:top-6"
        aria-label={t("checkout.summary")}
      >
        <h2 className="font-serif text-2xl font-semibold">{t("checkout.summary")}</h2>
        {quoted.error ? (
          <p
            role="alert"
            className="border-amber-300 bg-amber-50 text-amber-950 mt-4 rounded-lg border p-3 text-sm"
          >
            {quoted.error}
          </p>
        ) : null}
        {q ? (
          <>
            <ul className="mt-4 space-y-2 text-sm">
              {q.lines.map((line, index) => (
                <li
                  key={`${line.code}-${line.key}-${index}`}
                  className="flex justify-between gap-3"
                >
                  <span className="text-ink-700">
                    {line.label}
                    <span className="block text-[11px] text-ink-500">
                      {line.quantity} × {money(line.unitMinor)}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{money(line.amountMinor)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between">
                <dt>{t("checkout.subtotal")}</dt>
                <dd>{money(q.subtotalMinor)}</dd>
              </div>
              {q.roundingMinor > 0 ? (
                <div className="flex justify-between">
                  <dt>{t("checkout.rounding")}</dt>
                  <dd>{money(q.roundingMinor)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between pt-2 text-base font-semibold">
                <dt>{t("total")}</dt>
                <dd>{money(q.totalMinor)}</dd>
              </div>
              <div className="flex justify-between text-brand-800">
                <dt>{t("checkout.deposit", { percent: q.depositPercent })}</dt>
                <dd>{money(q.depositMinor)}</dd>
              </div>
              <div className="flex justify-between text-ink-600">
                <dt>{t("checkout.balance")}</dt>
                <dd>{money(q.balanceMinor)}</dd>
              </div>
            </dl>
            {error ? (
              <p
                role="alert"
                className="border-amber-300 bg-amber-50 text-amber-950 mt-4 rounded-lg border p-3 text-xs"
              >
                {error}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!valid}
              className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-md bg-ink-950 px-4 text-sm font-semibold text-cream disabled:opacity-50"
            >
              {submitting ? t("checkout.placing") : t("checkout.place")}
            </button>
            <p className="mt-3 text-[11px] text-ink-600">
              Price list v{initial.pricing.version.version}. Ordered books are locked while the
              order is active; you can cancel while awaiting payment to edit again.
            </p>
          </>
        ) : null}
      </aside>
    </div>
  );
}
