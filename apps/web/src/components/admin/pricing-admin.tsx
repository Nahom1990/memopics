"use client";

import {
  hasValidationErrors,
  validatePriceList,
  type PaperPrice,
  type PriceDiffEntry,
  type PriceList,
  type PricingBasis,
  type PricingIssue,
  type PricingRoundingMode,
  type PricingSettings,
  type ProjectBindingKey,
  type ProjectCoverKey,
  type QuoteResult,
} from "@photobook/pricing";
import { Button, Card } from "@photobook/ui";
import { useState } from "react";

import { publicEnv } from "@/env.public";
import { formatMoney } from "@/lib/price";

import { AdminNotice, AdminPageHeader } from "./admin-ui";
import type { PaymentBankAccount } from "./payment-settings-admin";

export interface PricingVersionMeta {
  id: string;
  version: number;
  status: "draft" | "published";
  changeSummary: string | null;
  createdBy: string | null;
  publishedBy: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  isActive: boolean;
}

export interface PricingOverview {
  access: {
    role: "designer" | "admin";
    canViewPrices: boolean;
    canEdit: boolean;
  };
  active: PricingVersionMeta | null;
  draft: PricingVersionMeta | null;
  activeDocument: PriceList | null;
  draftDocument: PriceList | null;
  validation: {
    active: PricingIssue[];
    draft: PricingIssue[];
  };
  versions: PricingVersionMeta[];
  sizes: Array<{ key: string; label: string }>;
  designers: Array<{ id: string; email: string; name: string | null }>;
  bankAccounts: PaymentBankAccount[];
  grants: Array<{
    id: string;
    userId: string;
    email: string;
    name: string | null;
    canViewPrices: boolean;
    grantedBy: string | null;
    grantedByEmail: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  audit: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    actorEmail: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
}

interface DraftResponse {
  draft: PricingVersionMeta;
  document: PriceList;
  validation: PricingIssue[];
}

interface PublishResponse {
  version: PricingVersionMeta;
  activeDocument: PriceList;
  validation: PricingIssue[];
}

interface DiffResponse {
  from: PricingVersionMeta;
  to: PricingVersionMeta;
  entries: PriceDiffEntry[];
}

interface QuoteRequestPayload {
  pageCount: number;
  size: string;
  binding: ProjectBindingKey;
  cover: ProjectCoverKey;
  paperKey?: string;
  bindingVariantKey?: string;
  coverVariantKey?: string;
  premiumBoard: boolean;
  extras: string[];
}

type TabId =
  | "papers"
  | "bindings"
  | "covers"
  | "premium"
  | "extras"
  | "settings"
  | "versions"
  | "calculator"
  | "access";

const TABS: Array<{ id: TabId; label: string; adminOnly?: boolean }> = [
  { id: "papers", label: "Papers" },
  { id: "bindings", label: "Bindings" },
  { id: "covers", label: "Covers" },
  { id: "premium", label: "Premium board" },
  { id: "extras", label: "Extras" },
  { id: "settings", label: "Settings" },
  { id: "versions", label: "Versions & CSV" },
  { id: "calculator", label: "Quote calculator" },
  { id: "access", label: "Access & audit", adminOnly: true },
];

const BASIS_LABELS: Record<PricingBasis, string> = {
  per_book: "Per book",
  per_page: "Per page",
  per_spread: "Per spread",
};

const BINDING_LABELS: Record<ProjectBindingKey, string> = {
  layflat: "Lay-flat",
  hardcover: "Hardcover",
  wireo: "Wire-O",
};

const COVER_LABELS: Record<ProjectCoverKey, string> = {
  softcover: "Soft cover",
  "photo-wrap": "Photo wrap",
  linen: "Linen",
};

const BOX = "min-h-10 w-full rounded-md border border-line bg-white px-2.5 text-sm text-ink-950";
const LABEL = "grid gap-1 text-xs font-semibold text-ink-700";

const apiBase = () => publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");

function cloneDocument(document: PriceList | null): PriceList | null {
  return document ? (JSON.parse(JSON.stringify(document)) as PriceList) : null;
}

function minorToAmount(minor: number): string {
  return String(minor / 100);
}

function amountToMinor(value: string): number {
  if (value.trim() === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

async function errorMessage(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as {
    detail?: string;
    title?: string;
    issues?: Array<{ message?: string }>;
  } | null;
  if (!payload) return `Request failed (${response.status}).`;
  const heading = payload.detail ?? payload.title;
  const issues = (payload.issues ?? [])
    .map((issue) => issue.message)
    .filter((message): message is string => Boolean(message));
  const combined = [heading, ...issues].filter(Boolean).join(" ");
  return combined || `Request failed (${response.status}).`;
}

async function requestJson<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body === undefined ? {} : { "content-type": "application/json" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return (await response.json()) as T;
}

async function requestText(path: string): Promise<string> {
  const response = await fetch(`${apiBase()}${path}`, { credentials: "include" });
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.text();
}

function issuesSummary(issues: PricingIssue[]): string {
  if (issues.length === 0) return "No validation issues.";
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.length - errors;
  const parts: string[] = [];
  if (errors > 0) parts.push(`${errors} error${errors === 1 ? "" : "s"}`);
  if (warnings > 0) parts.push(`${warnings} warning${warnings === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function formatDiffValue(value: unknown): string {
  if (value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === null) return "null";
  return JSON.stringify(value);
}

function ValidationPanel({ issues }: { issues: PricingIssue[] }) {
  const hasErrors = hasValidationErrors(issues);
  return (
    <section
      aria-labelledby="pricing-validation-heading"
      className={`rounded-xl border p-4 ${
        hasErrors
          ? "border-danger/40 bg-danger/5"
          : issues.length > 0
            ? "border-amber-300 bg-amber-50"
            : "border-line bg-surface-raised"
      }`}
    >
      <h2 id="pricing-validation-heading" className="font-serif text-lg font-semibold text-ink-950">
        Validation
      </h2>
      <p className="mt-1 text-sm text-ink-700" role="status">
        {issuesSummary(issues)}
      </p>
      {issues.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm">
          {issues.map((issue, index) => (
            <li
              key={`${issue.code}-${issue.path}-${index}`}
              className={issue.severity === "error" ? "text-danger" : "text-amber-900"}
            >
              <span className="font-semibold uppercase">{issue.severity}</span>{" "}
              <span className="font-mono text-xs">{issue.path}</span> — {issue.message}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function PaperEditor({
  paper,
  index,
  sizes,
  currency,
  disabled,
  onChange,
  onRemove,
}: {
  paper: PaperPrice;
  index: number;
  sizes: Array<{ key: string; label: string }>;
  currency: string;
  disabled: boolean;
  onChange: (next: PaperPrice) => void;
  onRemove: () => void;
}) {
  const sizeLabels = new Map(sizes.map((size) => [size.key, size.label]));
  const extraPriceKeys = Object.keys(paper.prices).filter((key) => !sizeLabels.has(key));
  const rows = [
    ...sizes.map((size) => ({ key: size.key, label: size.label, known: true })),
    ...extraPriceKeys.map((key) => ({ key, label: key, known: false })),
  ];

  function setPrice(sizeKey: string, patch: { sheetMinor?: number; spreadMinor?: number | null }) {
    const existing = paper.prices[sizeKey] ?? { sheetMinor: 0, spreadMinor: null };
    onChange({
      ...paper,
      prices: {
        ...paper.prices,
        [sizeKey]: {
          sheetMinor: patch.sheetMinor ?? existing.sheetMinor,
          spreadMinor: patch.spreadMinor === undefined ? existing.spreadMinor : patch.spreadMinor,
        },
      },
    });
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-lg font-semibold text-ink-950">
          {paper.name || paper.key}{" "}
          <span className="font-sans text-xs font-normal text-ink-500">key: {paper.key}</span>
        </h3>
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          className="min-h-10 rounded-md border border-line bg-white px-3 text-xs font-semibold text-ink-700 hover:border-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-50"
          aria-label={`Remove paper ${paper.key}`}
        >
          Remove paper
        </button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className={LABEL}>
          Name
          <input
            className={BOX}
            aria-label={`Paper ${paper.key} name`}
            value={paper.name}
            disabled={disabled}
            onChange={(event) => onChange({ ...paper, name: event.target.value })}
          />
        </label>
        <label className={LABEL}>
          GSM
          <input
            className={BOX}
            type="number"
            min={40}
            max={1000}
            aria-label={`Paper ${paper.key} gsm`}
            value={paper.gsm}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...paper, gsm: Math.round(Number(event.target.value) || 0) })
            }
          />
        </label>
        <label className={LABEL}>
          Sort order
          <input
            className={BOX}
            type="number"
            min={0}
            aria-label={`Paper ${paper.key} sort order`}
            value={paper.sortOrder}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...paper, sortOrder: Math.max(0, Number(event.target.value) || 0) })
            }
          />
        </label>
        <label className="flex min-h-10 items-center gap-2 self-end text-sm font-medium text-ink-800">
          <input
            type="checkbox"
            aria-label={`Paper ${paper.key} active`}
            checked={paper.active}
            disabled={disabled}
            onChange={(event) => onChange({ ...paper, active: event.target.checked })}
          />
          Active
        </label>
      </div>
      <div className="mt-4 overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            Sheet and optional spread-override prices for {paper.name || paper.key}
          </caption>
          <thead className="bg-surface-warm text-xs uppercase tracking-wide text-ink-600">
            <tr>
              <th scope="col" className="p-2">
                Size
              </th>
              <th scope="col" className="p-2">
                Sheet price ({currency})
              </th>
              <th scope="col" className="p-2">
                Spread override ({currency}, optional)
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const price = paper.prices[row.key];
              const sizeLabel = sizeLabels.get(row.key) ?? row.key;
              return (
                <tr key={row.key} className="border-t border-line">
                  <th scope="row" className="p-2 font-medium text-ink-900">
                    {row.label}
                    {!row.known ? (
                      <span className="text-amber-800 ml-1 text-xs font-normal">unknown size</span>
                    ) : null}
                  </th>
                  <td className="p-2">
                    <input
                      className={BOX}
                      type="number"
                      min={0}
                      step="0.01"
                      aria-label={`Sheet price ${paper.key} ${sizeLabel} (${currency})`}
                      value={price === undefined ? "" : minorToAmount(price.sheetMinor)}
                      disabled={disabled}
                      onChange={(event) =>
                        setPrice(row.key, { sheetMinor: amountToMinor(event.target.value) })
                      }
                    />
                  </td>
                  <td className="p-2">
                    <input
                      className={BOX}
                      type="number"
                      min={0}
                      step="0.01"
                      aria-label={`Spread override ${paper.key} ${sizeLabel} (${currency})`}
                      placeholder="Uses sheet price"
                      value={
                        price === undefined || price.spreadMinor === null
                          ? ""
                          : minorToAmount(price.spreadMinor)
                      }
                      disabled={disabled}
                      onChange={(event) =>
                        setPrice(row.key, {
                          spreadMinor:
                            event.target.value.trim() === ""
                              ? null
                              : amountToMinor(event.target.value),
                        })
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-500">
        Spread override applies only to bindings with “Uses spread pricing”, for example twice the
        sheet price for a two-sheet spread. Leave blank to use the sheet price.
      </p>
      <span className="sr-only">Paper card {index + 1}</span>
    </Card>
  );
}

function QuoteResultPanel({ result }: { result: QuoteResult }) {
  const format = (amountMinor: number) =>
    formatMoney(amountMinor, { currency: result.currency, locale: result.locale });
  return (
    <div className="space-y-3" aria-live="polite">
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full min-w-[38rem] border-collapse text-left text-sm">
          <caption className="sr-only">Itemised quote lines</caption>
          <thead className="bg-surface-warm text-xs uppercase tracking-wide text-ink-600">
            <tr>
              <th scope="col" className="p-2">
                Line
              </th>
              <th scope="col" className="p-2">
                Quantity
              </th>
              <th scope="col" className="p-2">
                Unit
              </th>
              <th scope="col" className="p-2">
                Basis
              </th>
              <th scope="col" className="p-2 text-right">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {result.lines.map((line) => (
              <tr key={`${line.code}-${line.key}`} className="border-t border-line">
                <th scope="row" className="p-2 font-medium text-ink-950">
                  {line.label}
                </th>
                <td className="p-2">{line.quantity}</td>
                <td className="p-2">{format(line.unitMinor)}</td>
                <td className="p-2 text-xs text-ink-600">{line.basis}</td>
                <td className="p-2 text-right font-medium">{format(line.amountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="grid gap-2 rounded-lg border border-line bg-surface-raised p-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Subtotal</dt>
          <dd className="font-medium text-ink-950">{format(result.subtotalMinor)}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Rounding</dt>
          <dd className="font-medium text-ink-950">{format(result.roundingMinor)}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Total</dt>
          <dd className="font-serif text-lg font-semibold text-ink-950">
            {format(result.totalMinor)}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Deposit</dt>
          <dd className="font-medium text-ink-950">{format(result.depositMinor)}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Balance</dt>
          <dd className="font-medium text-ink-950">{format(result.balanceMinor)}</dd>
        </div>
      </dl>
      <p className="text-xs text-ink-600">
        {result.pageCount} pages · {result.sheets} sheets · paper {result.selections.paperKey} ·
        binding {result.selections.bindingVariantKey} · cover {result.selections.coverVariantKey}
      </p>
      {result.warnings.length > 0 ? (
        <AdminNotice tone="info">
          {result.warnings.map((warning) => warning.message).join(" ")}
        </AdminNotice>
      ) : null}
    </div>
  );
}

export function PricingAdmin({ initial }: { initial: PricingOverview }) {
  const [overview, setOverview] = useState(initial);
  const [document, setDocument] = useState<PriceList | null>(() =>
    cloneDocument(initial.draftDocument ?? initial.activeDocument),
  );
  const [savedDocument, setSavedDocument] = useState<PriceList | null>(() =>
    cloneDocument(initial.draftDocument ?? initial.activeDocument),
  );
  const [activeTab, setActiveTab] = useState<TabId>("papers");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [changeSummary, setChangeSummary] = useState("");
  const [newPaperKey, setNewPaperKey] = useState("");
  const [newBindingKey, setNewBindingKey] = useState("");
  const [newCoverKey, setNewCoverKey] = useState("");
  const [newExtraKey, setNewExtraKey] = useState("");
  const [diffFrom, setDiffFrom] = useState(initial.active?.id ?? "");
  const [diffTo, setDiffTo] = useState(initial.versions[0]?.id ?? "");
  const [diffResult, setDiffResult] = useState<DiffResponse | null>(null);
  const [csvText, setCsvText] = useState("");
  const [calcPageCount, setCalcPageCount] = useState("30");
  const [calcSize, setCalcSize] = useState(
    initial.sizes.find((size) => size.key === "a4")?.key ?? initial.sizes[0]?.key ?? "a4",
  );
  const [calcBinding, setCalcBinding] = useState<ProjectBindingKey>("hardcover");
  const [calcCover, setCalcCover] = useState<ProjectCoverKey>("photo-wrap");
  const [calcPaper, setCalcPaper] = useState("");
  const [calcBindingVariant, setCalcBindingVariant] = useState("");
  const [calcCoverVariant, setCalcCoverVariant] = useState("");
  const [calcPremiumBoard, setCalcPremiumBoard] = useState(false);
  const [calcExtras, setCalcExtras] = useState<string[]>([]);
  const [calcBusy, setCalcBusy] = useState(false);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcResult, setCalcResult] = useState<QuoteResult | null>(null);

  const access = overview.access;
  const isAdmin = access.role === "admin";
  const canEdit = access.canEdit;
  const dirty =
    document !== null &&
    savedDocument !== null &&
    JSON.stringify(document) !== JSON.stringify(savedDocument);
  const localIssues = document
    ? validatePriceList(document, { sizeKeys: overview.sizes.map((size) => size.key) })
    : [];
  const currency = document?.settings.currency ?? "ETB";
  const locale = document?.settings.locale ?? "en-ET";
  const activeDocument = overview.activeDocument;
  const visibleTabs = TABS.filter((tab) => !tab.adminOnly || isAdmin);
  const currentTab = visibleTabs.some((tab) => tab.id === activeTab) ? activeTab : "papers";

  function applyOverview(next: PricingOverview) {
    setOverview(next);
    const nextDocument = cloneDocument(next.draftDocument ?? next.activeDocument);
    setDocument(nextDocument);
    setSavedDocument(cloneDocument(nextDocument));
    setDiffFrom((current) => current || next.active?.id || "");
    setDiffTo((current) => current || next.versions[0]?.id || "");
  }

  async function reload() {
    const next = await requestJson<PricingOverview>("/v1/admin/pricing");
    applyOverview(next);
  }

  async function run(action: () => Promise<void>, success: string) {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await action();
      setMessage(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function updateDocument(updater: (current: PriceList) => PriceList) {
    setDocument((current) => (current ? updater(current) : current));
  }

  async function saveDraftInternal() {
    if (!document) throw new Error("There is no price list document to save.");
    const result = await requestJson<DraftResponse>("/v1/admin/pricing/draft", {
      method: "PUT",
      body: {
        document,
        changeSummary: changeSummary.trim().length > 0 ? changeSummary.trim() : null,
      },
    });
    setDiffTo(result.draft.id);
    await reload();
  }

  function saveDraft() {
    void run(async () => {
      await saveDraftInternal();
    }, "Draft saved. Published prices are unchanged until you publish.");
  }

  function publishDraft() {
    void run(async () => {
      if (dirty || !overview.draft) {
        await saveDraftInternal();
      }
      const published = await requestJson<PublishResponse>("/v1/admin/pricing/publish", {
        method: "POST",
        body: changeSummary.trim().length > 0 ? { changeSummary: changeSummary.trim() } : {},
      });
      setDiffTo(published.version.id);
      setDiffFrom(published.version.id);
      await reload();
    }, "Price list published and set active.");
  }

  function discardDraft() {
    void run(async () => {
      await requestJson<{ deleted: boolean }>("/v1/admin/pricing/draft", { method: "DELETE" });
      await reload();
    }, "Draft discarded. The editor now mirrors the active price list.");
  }

  function restoreVersion(version: PricingVersionMeta) {
    void run(async () => {
      await requestJson<DraftResponse>(
        `/v1/admin/pricing/versions/${encodeURIComponent(version.id)}/restore`,
        { method: "POST", body: {} },
      );
      await reload();
    }, `Restored version ${version.version} into the draft. Review and publish when ready.`);
  }

  function compareVersions() {
    if (!diffFrom || !diffTo) {
      setError("Choose two versions to compare.");
      return;
    }
    setError(null);
    setMessage(null);
    setBusy(true);
    void requestJson<DiffResponse>(
      `/v1/admin/pricing/diff?from=${encodeURIComponent(diffFrom)}&to=${encodeURIComponent(diffTo)}`,
    )
      .then((result) => setDiffResult(result))
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : "Could not compare versions."),
      )
      .finally(() => setBusy(false));
  }

  async function exportCsv() {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const text = await requestText("/v1/admin/pricing/export.csv");
      setCsvText(text);
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = window.document.createElement("a");
        link.href = url;
        link.download = "price-list.csv";
        link.click();
        URL.revokeObjectURL(url);
      }
      setMessage("CSV exported. It is loaded below for editing or import.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not export CSV.");
    } finally {
      setBusy(false);
    }
  }

  function importCsv() {
    if (csvText.trim().length === 0) {
      setError("Export or paste CSV before importing.");
      return;
    }
    void run(async () => {
      await requestJson<DraftResponse>("/v1/admin/pricing/import.csv", {
        method: "POST",
        body: {
          csv: csvText,
          ...(changeSummary.trim().length > 0 ? { changeSummary: changeSummary.trim() } : {}),
        },
      });
      await reload();
    }, "Paper prices imported into the draft.");
  }

  function updateGrant(userId: string, email: string, grant: boolean) {
    void run(
      async () => {
        if (grant) {
          await requestJson(`/v1/admin/pricing/grants/${encodeURIComponent(userId)}`, {
            method: "PUT",
            body: { canViewPrices: true },
          });
        } else {
          await requestJson<{ removed: boolean }>(
            `/v1/admin/pricing/grants/${encodeURIComponent(userId)}`,
            { method: "DELETE" },
          );
        }
        await reload();
      },
      grant ? `Read-only price access granted to ${email}.` : `Price access revoked for ${email}.`,
    );
  }

  function calculateQuote() {
    setCalcError(null);
    setCalcResult(null);
    setCalcBusy(true);
    const pageCount = Number(calcPageCount);
    const payload: QuoteRequestPayload = {
      pageCount: Number.isFinite(pageCount) ? Math.round(pageCount) : 0,
      size: calcSize,
      binding: calcBinding,
      cover: calcCover,
      premiumBoard: calcPremiumBoard,
      extras: calcExtras,
      ...(calcPaper ? { paperKey: calcPaper } : {}),
      ...(calcBindingVariant ? { bindingVariantKey: calcBindingVariant } : {}),
      ...(calcCoverVariant ? { coverVariantKey: calcCoverVariant } : {}),
    };
    void requestJson<QuoteResult>("/v1/quotes", { method: "POST", body: payload })
      .then((result) => setCalcResult(result))
      .catch((caught: unknown) =>
        setCalcError(caught instanceof Error ? caught.message : "Could not calculate a quote."),
      )
      .finally(() => setCalcBusy(false));
  }

  if (!access.canViewPrices) {
    return (
      <div className="space-y-7">
        <AdminPageHeader
          eyebrow="Admin → Pricing"
          title="Pricing workspace"
          description="Prices are managed by studio admins."
        />
        <AdminNotice tone="info">
          Pricing access has not been granted for your account. Ask an admin to grant read-only
          price access if you need to review prices while designing.
        </AdminNotice>
      </div>
    );
  }

  if (!document) {
    return (
      <div className="space-y-7">
        <AdminPageHeader
          eyebrow="Admin → Pricing"
          title="Pricing workspace"
          description="No active or draft price list exists yet."
        />
        <AdminNotice tone="error">
          There is no price list document to show. Seed the database or contact an engineer.
        </AdminNotice>
      </div>
    );
  }

  const activeBindings = activeDocument?.bindings.filter((entry) => entry.active) ?? [];
  const activeCovers = activeDocument?.covers.filter((entry) => entry.active) ?? [];
  const activePapers = activeDocument?.papers.filter((entry) => entry.active) ?? [];
  const activeExtras = activeDocument?.extras.filter((entry) => entry.active) ?? [];
  const calcBindingOptions = activeBindings.filter((entry) => entry.projectBinding === calcBinding);
  const calcCoverOptions = activeCovers.filter((entry) => entry.projectCover === calcCover);

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Admin → Pricing"
        title="Price list and quote workspace"
        description="Edit the draft, validate it against the print catalog, compare versions and publish immutable price lists. Quotes are calculated in integer santim from the active published version."
        actions={
          <>
            {canEdit ? (
              <Button type="button" disabled={busy || !dirty} onClick={saveDraft}>
                {busy ? "Working…" : "Save draft"}
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busy || (!overview.draft && !dirty)}
                onClick={publishDraft}
              >
                Publish draft
              </Button>
            ) : null}
            {isAdmin ? (
              <a
                className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface-raised px-4 text-sm font-semibold text-ink-900 hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                href="/admin/settings/payment"
              >
                Payment settings
              </a>
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full border border-line bg-surface-raised px-3 py-1 font-medium text-ink-700">
          Active: {overview.active ? `v${overview.active.version}` : "none"}
        </span>
        <span className="rounded-full border border-line bg-surface-raised px-3 py-1 font-medium text-ink-700">
          Draft: {overview.draft ? `v${overview.draft.version}` : "none"}
        </span>
        {dirty ? (
          <span className="bg-amber-100 text-amber-900 rounded-full px-3 py-1 font-semibold">
            Unsaved changes
          </span>
        ) : null}
        {!canEdit ? (
          <span className="rounded-full bg-paper px-3 py-1 font-semibold text-ink-700">
            Read-only price access
          </span>
        ) : null}
        {!document.settings.pricesReviewed ? (
          <span className="bg-amber-100 text-amber-900 rounded-full px-3 py-1 font-semibold">
            Prices not reviewed
          </span>
        ) : null}
      </div>

      {error ? <AdminNotice tone="error">{error}</AdminNotice> : null}
      {message ? <AdminNotice tone="success">{message}</AdminNotice> : null}

      {canEdit ? (
        <Card className="p-4">
          <label className={LABEL}>
            Change summary (optional, recorded on the version)
            <input
              className={BOX}
              maxLength={500}
              value={changeSummary}
              onChange={(event) => setChangeSummary(event.target.value)}
              placeholder="e.g. Owner reviewed A4 glossy and binding fees"
            />
          </label>
        </Card>
      ) : null}

      <ValidationPanel issues={localIssues} />

      <div
        className="flex flex-wrap gap-1 border-b border-line"
        role="tablist"
        aria-label="Pricing sections"
      >
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            id={`pricing-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={currentTab === tab.id}
            aria-controls={`pricing-panel-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-11 rounded-t-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
              currentTab === tab.id
                ? "border-b-2 border-brand-700 text-brand-900"
                : "text-ink-600 hover:bg-surface-muted"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {currentTab === "papers" ? (
        <section
          id="pricing-panel-papers"
          role="tabpanel"
          aria-labelledby="pricing-tab-papers"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink-950">
                Papers ({document.papers.length})
              </h2>
              <p className="mt-1 text-sm text-ink-600">
                Prices are per sheet and optional per spread, in {currency} stored as integer
                santim. Unknown or missing sizes show validation warnings.
              </p>
            </div>
            {canEdit ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const key = newPaperKey.trim();
                  if (!key) return;
                  updateDocument((current) => ({
                    ...current,
                    papers: [
                      ...current.papers,
                      {
                        key,
                        name: key,
                        gsm: 170,
                        active: true,
                        sortOrder:
                          Math.max(0, ...current.papers.map((paper) => paper.sortOrder)) + 10,
                        prices: {},
                      },
                    ],
                  }));
                  setNewPaperKey("");
                }}
              >
                <label className={LABEL}>
                  New paper key
                  <input
                    className={BOX}
                    value={newPaperKey}
                    onChange={(event) => setNewPaperKey(event.target.value)}
                    placeholder="e.g. cotton"
                    pattern="[a-z0-9][a-z0-9-]*"
                  />
                </label>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={newPaperKey.trim().length === 0}
                >
                  Add paper
                </Button>
              </form>
            ) : null}
          </div>
          {document.papers.map((paper, index) => (
            <PaperEditor
              key={`${paper.key}-${index}`}
              paper={paper}
              index={index}
              sizes={overview.sizes}
              currency={currency}
              disabled={!canEdit}
              onChange={(next) =>
                updateDocument((current) => ({
                  ...current,
                  papers: current.papers.map((entry, entryIndex) =>
                    entryIndex === index ? next : entry,
                  ),
                }))
              }
              onRemove={() =>
                updateDocument((current) => ({
                  ...current,
                  papers: current.papers.filter((_, entryIndex) => entryIndex !== index),
                }))
              }
            />
          ))}
        </section>
      ) : null}

      {currentTab === "bindings" ? (
        <section
          id="pricing-panel-bindings"
          role="tabpanel"
          aria-labelledby="pricing-tab-bindings"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink-950">
                Bindings ({document.bindings.length})
              </h2>
              <p className="mt-1 text-sm text-ink-600">
                Base fee, page range and whether paper uses the optional spread override.
              </p>
            </div>
            {canEdit ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const key = newBindingKey.trim();
                  if (!key) return;
                  updateDocument((current) => ({
                    ...current,
                    bindings: [
                      ...current.bindings,
                      {
                        key,
                        name: key,
                        projectBinding: "hardcover",
                        baseFeeMinor: 0,
                        usesSpreadPricing: false,
                        minPages: 4,
                        maxPages: 400,
                        pageStep: 1,
                        active: true,
                        isDefault: false,
                        sortOrder:
                          Math.max(0, ...current.bindings.map((entry) => entry.sortOrder)) + 10,
                      },
                    ],
                  }));
                  setNewBindingKey("");
                }}
              >
                <label className={LABEL}>
                  New binding key
                  <input
                    className={BOX}
                    value={newBindingKey}
                    onChange={(event) => setNewBindingKey(event.target.value)}
                    placeholder="e.g. layflat-large"
                    pattern="[a-z0-9][a-z0-9-]*"
                  />
                </label>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={newBindingKey.trim().length === 0}
                >
                  Add binding
                </Button>
              </form>
            ) : null}
          </div>
          {document.bindings.map((binding, index) => (
            <Card key={`${binding.key}-${index}`} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-semibold text-ink-950">
                  {binding.name || binding.key}{" "}
                  <span className="font-sans text-xs font-normal text-ink-500">
                    key: {binding.key}
                  </span>
                </h3>
                <button
                  type="button"
                  disabled={!canEdit}
                  aria-label={`Remove binding ${binding.key}`}
                  onClick={() =>
                    updateDocument((current) => ({
                      ...current,
                      bindings: current.bindings.filter((_, entryIndex) => entryIndex !== index),
                    }))
                  }
                  className="min-h-10 rounded-md border border-line bg-white px-3 text-xs font-semibold text-ink-700 hover:border-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-50"
                >
                  Remove binding
                </button>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className={LABEL}>
                  Name
                  <input
                    className={BOX}
                    aria-label={`Binding ${binding.key} name`}
                    value={binding.name}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        bindings: current.bindings.map((entry, entryIndex) =>
                          entryIndex === index ? { ...entry, name: event.target.value } : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Project binding
                  <select
                    className={BOX}
                    aria-label={`Binding ${binding.key} project binding`}
                    value={binding.projectBinding}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        bindings: current.bindings.map((entry, entryIndex) =>
                          entryIndex === index
                            ? {
                                ...entry,
                                projectBinding: event.target.value as ProjectBindingKey,
                              }
                            : entry,
                        ),
                      }))
                    }
                  >
                    {(Object.keys(BINDING_LABELS) as ProjectBindingKey[]).map((key) => (
                      <option key={key} value={key}>
                        {BINDING_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Base fee ({currency})
                  <input
                    className={BOX}
                    type="number"
                    min={0}
                    step="0.01"
                    aria-label={`Binding ${binding.key} base fee (${currency})`}
                    value={minorToAmount(binding.baseFeeMinor)}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        bindings: current.bindings.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, baseFeeMinor: amountToMinor(event.target.value) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Sort order
                  <input
                    className={BOX}
                    type="number"
                    min={0}
                    aria-label={`Binding ${binding.key} sort order`}
                    value={binding.sortOrder}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        bindings: current.bindings.map((entry, entryIndex) =>
                          entryIndex === index
                            ? {
                                ...entry,
                                sortOrder: Math.max(0, Number(event.target.value) || 0),
                              }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Min pages
                  <input
                    className={BOX}
                    type="number"
                    min={4}
                    max={400}
                    aria-label={`Binding ${binding.key} min pages`}
                    value={binding.minPages}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        bindings: current.bindings.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, minPages: Math.round(Number(event.target.value) || 0) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Max pages
                  <input
                    className={BOX}
                    type="number"
                    min={4}
                    max={400}
                    aria-label={`Binding ${binding.key} max pages`}
                    value={binding.maxPages}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        bindings: current.bindings.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, maxPages: Math.round(Number(event.target.value) || 0) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Page step
                  <input
                    className={BOX}
                    type="number"
                    min={1}
                    max={20}
                    aria-label={`Binding ${binding.key} page step`}
                    value={binding.pageStep}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        bindings: current.bindings.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, pageStep: Math.round(Number(event.target.value) || 0) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
                  <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-ink-800">
                    <input
                      type="checkbox"
                      aria-label={`Binding ${binding.key} uses spread pricing`}
                      checked={binding.usesSpreadPricing}
                      disabled={!canEdit}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        updateDocument((current) => ({
                          ...current,
                          bindings: current.bindings.map((entry, entryIndex) =>
                            entryIndex === index ? { ...entry, usesSpreadPricing: checked } : entry,
                          ),
                        }));
                      }}
                    />
                    Uses spread pricing
                  </label>
                  <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-ink-800">
                    <input
                      type="checkbox"
                      aria-label={`Binding ${binding.key} active`}
                      checked={binding.active}
                      disabled={!canEdit}
                      onChange={(event) =>
                        updateDocument((current) => ({
                          ...current,
                          bindings: current.bindings.map((entry, entryIndex) =>
                            entryIndex === index
                              ? { ...entry, active: event.target.checked }
                              : entry,
                          ),
                        }))
                      }
                    />
                    Active
                  </label>
                  <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-ink-800">
                    <input
                      type="checkbox"
                      aria-label={`Binding ${binding.key} default`}
                      checked={binding.isDefault}
                      disabled={!canEdit}
                      onChange={(event) =>
                        updateDocument((current) => ({
                          ...current,
                          bindings: current.bindings.map((entry, entryIndex) =>
                            entryIndex === index
                              ? { ...entry, isDefault: event.target.checked }
                              : entry,
                          ),
                        }))
                      }
                    />
                    Default for this binding type
                  </label>
                </div>
              </div>
            </Card>
          ))}
        </section>
      ) : null}

      {currentTab === "covers" ? (
        <section
          id="pricing-panel-covers"
          role="tabpanel"
          aria-labelledby="pricing-tab-covers"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink-950">
                Covers ({document.covers.length})
              </h2>
              <p className="mt-1 text-sm text-ink-600">
                One flat cover fee per book for each cover type.
              </p>
            </div>
            {canEdit ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const key = newCoverKey.trim();
                  if (!key) return;
                  updateDocument((current) => ({
                    ...current,
                    covers: [
                      ...current.covers,
                      {
                        key,
                        name: key,
                        projectCover: "softcover",
                        feeMinor: 0,
                        active: true,
                        isDefault: false,
                        sortOrder:
                          Math.max(0, ...current.covers.map((entry) => entry.sortOrder)) + 10,
                      },
                    ],
                  }));
                  setNewCoverKey("");
                }}
              >
                <label className={LABEL}>
                  New cover key
                  <input
                    className={BOX}
                    value={newCoverKey}
                    onChange={(event) => setNewCoverKey(event.target.value)}
                    placeholder="e.g. linen-black"
                    pattern="[a-z0-9][a-z0-9-]*"
                  />
                </label>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={newCoverKey.trim().length === 0}
                >
                  Add cover
                </Button>
              </form>
            ) : null}
          </div>
          {document.covers.map((cover, index) => (
            <Card key={`${cover.key}-${index}`} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-semibold text-ink-950">
                  {cover.name || cover.key}{" "}
                  <span className="font-sans text-xs font-normal text-ink-500">
                    key: {cover.key}
                  </span>
                </h3>
                <button
                  type="button"
                  disabled={!canEdit}
                  aria-label={`Remove cover ${cover.key}`}
                  onClick={() =>
                    updateDocument((current) => ({
                      ...current,
                      covers: current.covers.filter((_, entryIndex) => entryIndex !== index),
                    }))
                  }
                  className="min-h-10 rounded-md border border-line bg-white px-3 text-xs font-semibold text-ink-700 hover:border-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-50"
                >
                  Remove cover
                </button>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className={LABEL}>
                  Name
                  <input
                    className={BOX}
                    aria-label={`Cover ${cover.key} name`}
                    value={cover.name}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        covers: current.covers.map((entry, entryIndex) =>
                          entryIndex === index ? { ...entry, name: event.target.value } : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Project cover
                  <select
                    className={BOX}
                    aria-label={`Cover ${cover.key} project cover`}
                    value={cover.projectCover}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        covers: current.covers.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, projectCover: event.target.value as ProjectCoverKey }
                            : entry,
                        ),
                      }))
                    }
                  >
                    {(Object.keys(COVER_LABELS) as ProjectCoverKey[]).map((key) => (
                      <option key={key} value={key}>
                        {COVER_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Fee ({currency})
                  <input
                    className={BOX}
                    type="number"
                    min={0}
                    step="0.01"
                    aria-label={`Cover ${cover.key} fee (${currency})`}
                    value={minorToAmount(cover.feeMinor)}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        covers: current.covers.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, feeMinor: amountToMinor(event.target.value) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Sort order
                  <input
                    className={BOX}
                    type="number"
                    min={0}
                    aria-label={`Cover ${cover.key} sort order`}
                    value={cover.sortOrder}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        covers: current.covers.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, sortOrder: Math.max(0, Number(event.target.value) || 0) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
                  <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-ink-800">
                    <input
                      type="checkbox"
                      aria-label={`Cover ${cover.key} active`}
                      checked={cover.active}
                      disabled={!canEdit}
                      onChange={(event) =>
                        updateDocument((current) => ({
                          ...current,
                          covers: current.covers.map((entry, entryIndex) =>
                            entryIndex === index
                              ? { ...entry, active: event.target.checked }
                              : entry,
                          ),
                        }))
                      }
                    />
                    Active
                  </label>
                  <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-ink-800">
                    <input
                      type="checkbox"
                      aria-label={`Cover ${cover.key} default`}
                      checked={cover.isDefault}
                      disabled={!canEdit}
                      onChange={(event) =>
                        updateDocument((current) => ({
                          ...current,
                          covers: current.covers.map((entry, entryIndex) =>
                            entryIndex === index
                              ? { ...entry, isDefault: event.target.checked }
                              : entry,
                          ),
                        }))
                      }
                    />
                    Default for this cover type
                  </label>
                </div>
              </div>
            </Card>
          ))}
        </section>
      ) : null}

      {currentTab === "premium" ? (
        <section
          id="pricing-panel-premium"
          role="tabpanel"
          aria-labelledby="pricing-tab-premium"
          className="space-y-4"
        >
          <h2 className="font-serif text-2xl font-semibold text-ink-950">Premium board</h2>
          <Card className="max-w-3xl p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-ink-800 sm:col-span-2">
                <input
                  type="checkbox"
                  aria-label="Premium board enabled"
                  checked={document.premiumBoard.enabled}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      premiumBoard: { ...current.premiumBoard, enabled: event.target.checked },
                    }))
                  }
                />
                Premium board available to customers
              </label>
              <label className={LABEL}>
                Name
                <input
                  className={BOX}
                  aria-label="Premium board name"
                  value={document.premiumBoard.name}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      premiumBoard: { ...current.premiumBoard, name: event.target.value },
                    }))
                  }
                />
              </label>
              <label className={LABEL}>
                Rate ({currency})
                <input
                  className={BOX}
                  type="number"
                  min={0}
                  step="0.01"
                  aria-label={`Premium board rate (${currency})`}
                  value={minorToAmount(document.premiumBoard.rateMinor)}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      premiumBoard: {
                        ...current.premiumBoard,
                        rateMinor: amountToMinor(event.target.value),
                      },
                    }))
                  }
                />
              </label>
              <label className={LABEL}>
                Basis
                <select
                  className={BOX}
                  aria-label="Premium board basis"
                  value={document.premiumBoard.basis}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      premiumBoard: {
                        ...current.premiumBoard,
                        basis: event.target.value as PricingBasis,
                      },
                    }))
                  }
                >
                  {(Object.keys(BASIS_LABELS) as PricingBasis[]).map((basis) => (
                    <option key={basis} value={basis}>
                      {BASIS_LABELS[basis]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </Card>
        </section>
      ) : null}

      {currentTab === "extras" ? (
        <section
          id="pricing-panel-extras"
          role="tabpanel"
          aria-labelledby="pricing-tab-extras"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink-950">
                Extras ({document.extras.length})
              </h2>
              <p className="mt-1 text-sm text-ink-600">
                Optional add-ons priced per book, per page or per spread.
              </p>
            </div>
            {canEdit ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const key = newExtraKey.trim();
                  if (!key) return;
                  updateDocument((current) => ({
                    ...current,
                    extras: [
                      ...current.extras,
                      {
                        key,
                        name: key,
                        description: "",
                        priceMinor: 0,
                        basis: "per_book",
                        active: true,
                        sortOrder:
                          Math.max(0, ...current.extras.map((entry) => entry.sortOrder)) + 10,
                      },
                    ],
                  }));
                  setNewExtraKey("");
                }}
              >
                <label className={LABEL}>
                  New extra key
                  <input
                    className={BOX}
                    value={newExtraKey}
                    onChange={(event) => setNewExtraKey(event.target.value)}
                    placeholder="e.g. slipcase"
                    pattern="[a-z0-9][a-z0-9-]*"
                  />
                </label>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={newExtraKey.trim().length === 0}
                >
                  Add extra
                </Button>
              </form>
            ) : null}
          </div>
          {document.extras.map((extra, index) => (
            <Card key={`${extra.key}-${index}`} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-semibold text-ink-950">
                  {extra.name || extra.key}{" "}
                  <span className="font-sans text-xs font-normal text-ink-500">
                    key: {extra.key}
                  </span>
                </h3>
                <button
                  type="button"
                  disabled={!canEdit}
                  aria-label={`Remove extra ${extra.key}`}
                  onClick={() =>
                    updateDocument((current) => ({
                      ...current,
                      extras: current.extras.filter((_, entryIndex) => entryIndex !== index),
                    }))
                  }
                  className="min-h-10 rounded-md border border-line bg-white px-3 text-xs font-semibold text-ink-700 hover:border-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-50"
                >
                  Remove extra
                </button>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className={LABEL}>
                  Name
                  <input
                    className={BOX}
                    aria-label={`Extra ${extra.key} name`}
                    value={extra.name}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        extras: current.extras.map((entry, entryIndex) =>
                          entryIndex === index ? { ...entry, name: event.target.value } : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Price ({currency})
                  <input
                    className={BOX}
                    type="number"
                    min={0}
                    step="0.01"
                    aria-label={`Extra ${extra.key} price (${currency})`}
                    value={minorToAmount(extra.priceMinor)}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        extras: current.extras.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, priceMinor: amountToMinor(event.target.value) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={LABEL}>
                  Basis
                  <select
                    className={BOX}
                    aria-label={`Extra ${extra.key} basis`}
                    value={extra.basis}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        extras: current.extras.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, basis: event.target.value as PricingBasis }
                            : entry,
                        ),
                      }))
                    }
                  >
                    {(Object.keys(BASIS_LABELS) as PricingBasis[]).map((basis) => (
                      <option key={basis} value={basis}>
                        {BASIS_LABELS[basis]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Sort order
                  <input
                    className={BOX}
                    type="number"
                    min={0}
                    aria-label={`Extra ${extra.key} sort order`}
                    value={extra.sortOrder}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        extras: current.extras.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, sortOrder: Math.max(0, Number(event.target.value) || 0) }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className={`${LABEL} sm:col-span-2 lg:col-span-3`}>
                  Description
                  <input
                    className={BOX}
                    aria-label={`Extra ${extra.key} description`}
                    value={extra.description}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        extras: current.extras.map((entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, description: event.target.value }
                            : entry,
                        ),
                      }))
                    }
                  />
                </label>
                <label className="flex min-h-10 items-center gap-2 self-end text-sm font-medium text-ink-800">
                  <input
                    type="checkbox"
                    aria-label={`Extra ${extra.key} active`}
                    checked={extra.active}
                    disabled={!canEdit}
                    onChange={(event) =>
                      updateDocument((current) => ({
                        ...current,
                        extras: current.extras.map((entry, entryIndex) =>
                          entryIndex === index ? { ...entry, active: event.target.checked } : entry,
                        ),
                      }))
                    }
                  />
                  Active
                </label>
              </div>
            </Card>
          ))}
        </section>
      ) : null}

      {currentTab === "settings" ? (
        <section
          id="pricing-panel-settings"
          role="tabpanel"
          aria-labelledby="pricing-tab-settings"
          className="space-y-4"
        >
          <h2 className="font-serif text-2xl font-semibold text-ink-950">Pricing settings</h2>
          <Card className="max-w-3xl p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={LABEL}>
                Currency (ISO 4217)
                <input
                  className={BOX}
                  aria-label="Pricing currency"
                  value={document.settings.currency}
                  maxLength={3}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        currency: event.target.value.toUpperCase(),
                      },
                    }))
                  }
                />
              </label>
              <label className={LABEL}>
                Locale
                <input
                  className={BOX}
                  aria-label="Pricing locale"
                  value={document.settings.locale}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      settings: { ...current.settings, locale: event.target.value },
                    }))
                  }
                />
              </label>
              <label className={LABEL}>
                Deposit percent
                <input
                  className={BOX}
                  type="number"
                  min={0}
                  max={100}
                  aria-label="Deposit percent"
                  value={document.settings.depositPercent}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        depositPercent: Math.round(Number(event.target.value) || 0),
                      },
                    }))
                  }
                />
              </label>
              <label className={LABEL}>
                Balance percent
                <input
                  className={BOX}
                  type="number"
                  min={0}
                  max={100}
                  aria-label="Balance percent"
                  value={document.settings.balancePercent}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        balancePercent: Math.round(Number(event.target.value) || 0),
                      },
                    }))
                  }
                />
              </label>
              <label className={LABEL}>
                Rounding
                <select
                  className={BOX}
                  aria-label="Rounding mode"
                  value={document.settings.rounding}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        rounding: event.target.value as PricingRoundingMode,
                      },
                    }))
                  }
                >
                  <option value="none">None (exact santim)</option>
                  <option value="nearest_100">Nearest 1.00</option>
                  <option value="nearest_1000">Nearest 10.00</option>
                </select>
              </label>
              <label className="flex min-h-10 items-center gap-2 self-end text-sm font-medium text-ink-800">
                <input
                  type="checkbox"
                  aria-label="Prices reviewed by owner"
                  checked={document.settings.pricesReviewed}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateDocument((current) => ({
                      ...current,
                      settings: {
                        ...(current.settings as PricingSettings),
                        pricesReviewed: event.target.checked,
                      },
                    }))
                  }
                />
                Prices reviewed by owner (clears launch gate)
              </label>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-ink-600">
              The seeded placeholder list is deliberately unreviewed. The production launch gate
              blocks until the active published version has this checked. Deposit and balance
              percentages must add up to 100.
            </p>
          </Card>
        </section>
      ) : null}

      {currentTab === "versions" ? (
        <section
          id="pricing-panel-versions"
          role="tabpanel"
          aria-labelledby="pricing-tab-versions"
          className="space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink-950">Versions and CSV</h2>
              <p className="mt-1 text-sm text-ink-600">
                Published versions are immutable. Restoring a published version replaces the draft
                only; publish again to make it active.
              </p>
            </div>
            {canEdit ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busy || !overview.draft}
                onClick={discardDraft}
              >
                Discard draft
              </Button>
            ) : null}
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-surface-raised">
            <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
              <caption className="sr-only">Price list versions</caption>
              <thead className="bg-paper text-xs uppercase tracking-wide text-ink-600">
                <tr>
                  <th scope="col" className="p-3">
                    Version
                  </th>
                  <th scope="col" className="p-3">
                    Status
                  </th>
                  <th scope="col" className="p-3">
                    Change summary
                  </th>
                  <th scope="col" className="p-3">
                    Updated
                  </th>
                  <th scope="col" className="p-3">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {overview.versions.map((version) => (
                  <tr key={version.id} className="border-t border-line align-top">
                    <th scope="row" className="p-3 font-semibold text-ink-950">
                      v{version.version}
                      {version.isActive ? (
                        <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-900">
                          Active
                        </span>
                      ) : null}
                    </th>
                    <td className="p-3 capitalize text-ink-700">{version.status}</td>
                    <td className="p-3 text-ink-700">
                      {version.changeSummary ?? <span className="text-ink-500">No summary</span>}
                    </td>
                    <td className="p-3 text-xs text-ink-600">
                      {new Intl.DateTimeFormat(locale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(version.updatedAt))}
                    </td>
                    <td className="p-3">
                      {canEdit && version.status === "published" ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          aria-label={`Restore version ${version.version}`}
                          onClick={() => restoreVersion(version)}
                        >
                          Restore to draft
                        </Button>
                      ) : (
                        <span className="text-xs text-ink-500">
                          {version.status === "draft" ? "Current draft" : "Immutable"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Card className="space-y-3 p-5">
            <h3 className="font-serif text-lg font-semibold text-ink-950">Compare versions</h3>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className={LABEL}>
                From version
                <select
                  className={BOX}
                  value={diffFrom}
                  onChange={(event) => setDiffFrom(event.target.value)}
                >
                  {overview.versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      v{version.version} · {version.status}
                      {version.isActive ? " · active" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                To version
                <select
                  className={BOX}
                  value={diffTo}
                  onChange={(event) => setDiffTo(event.target.value)}
                >
                  {overview.versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      v{version.version} · {version.status}
                      {version.isActive ? " · active" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="button" variant="secondary" disabled={busy} onClick={compareVersions}>
                Compare
              </Button>
            </div>
            {diffResult ? (
              <div className="space-y-2">
                <p className="text-sm text-ink-700">
                  v{diffResult.from.version} → v{diffResult.to.version}: {diffResult.entries.length}{" "}
                  change
                  {diffResult.entries.length === 1 ? "" : "s"}
                </p>
                {diffResult.entries.length === 0 ? (
                  <p className="text-sm text-ink-600">No differences.</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-line bg-white">
                    <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
                      <caption className="sr-only">Version differences</caption>
                      <thead className="bg-surface-warm text-xs uppercase tracking-wide text-ink-600">
                        <tr>
                          <th scope="col" className="p-2">
                            Path
                          </th>
                          <th scope="col" className="p-2">
                            Change
                          </th>
                          <th scope="col" className="p-2">
                            Before
                          </th>
                          <th scope="col" className="p-2">
                            After
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {diffResult.entries.map((entry, index) => (
                          <tr key={`${entry.path}-${index}`} className="border-t border-line">
                            <th scope="row" className="p-2 font-mono text-xs text-ink-900">
                              {entry.path}
                            </th>
                            <td className="p-2 text-xs capitalize text-ink-700">{entry.kind}</td>
                            <td className="p-2 font-mono text-xs text-ink-700">
                              {formatDiffValue(entry.before)}
                            </td>
                            <td className="p-2 font-mono text-xs text-ink-700">
                              {formatDiffValue(entry.after)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}
          </Card>

          <Card className="space-y-3 p-5">
            <h3 className="font-serif text-lg font-semibold text-ink-950">Paper prices CSV</h3>
            <p className="text-sm text-ink-600">
              Export the draft (or active list when no draft exists) and paste edits to import.
              Amounts in CSV are integer santim.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void exportCsv()}
              >
                Export CSV
              </Button>
              {canEdit ? (
                <Button type="button" disabled={busy} onClick={importCsv}>
                  Import CSV
                </Button>
              ) : null}
            </div>
            <label className={LABEL}>
              Paper CSV
              <textarea
                className={`${BOX} min-h-40 py-2 font-mono text-xs`}
                value={csvText}
                onChange={(event) => setCsvText(event.target.value)}
                placeholder="paper_key,paper_name,gsm,sort_order,active,size_key,sheet_minor,spread_minor"
              />
            </label>
          </Card>
        </section>
      ) : null}

      {currentTab === "calculator" ? (
        <section
          id="pricing-panel-calculator"
          role="tabpanel"
          aria-labelledby="pricing-tab-calculator"
          className="space-y-5"
        >
          <div>
            <h2 className="font-serif text-2xl font-semibold text-ink-950">
              Test-quote calculator
            </h2>
            <p className="mt-1 text-sm text-ink-600">
              Quotes run against the active published price list and enforce print-catalog
              offerability. Save and publish the draft before testing new prices.
            </p>
          </div>
          <Card className="p-5">
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                calculateQuote();
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className={LABEL}>
                  Page count
                  <input
                    className={BOX}
                    type="number"
                    min={4}
                    max={400}
                    aria-label="Calculator page count"
                    value={calcPageCount}
                    onChange={(event) => setCalcPageCount(event.target.value)}
                  />
                </label>
                <label className={LABEL}>
                  Size
                  <select
                    className={BOX}
                    aria-label="Calculator size"
                    value={calcSize}
                    onChange={(event) => setCalcSize(event.target.value)}
                  >
                    {overview.sizes.map((size) => (
                      <option key={size.key} value={size.key}>
                        {size.label} ({size.key})
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Binding
                  <select
                    className={BOX}
                    aria-label="Calculator binding"
                    value={calcBinding}
                    onChange={(event) => {
                      setCalcBinding(event.target.value as ProjectBindingKey);
                      setCalcBindingVariant("");
                    }}
                  >
                    {(Object.keys(BINDING_LABELS) as ProjectBindingKey[]).map((key) => (
                      <option key={key} value={key}>
                        {BINDING_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Cover
                  <select
                    className={BOX}
                    aria-label="Calculator cover"
                    value={calcCover}
                    onChange={(event) => {
                      setCalcCover(event.target.value as ProjectCoverKey);
                      setCalcCoverVariant("");
                    }}
                  >
                    {(Object.keys(COVER_LABELS) as ProjectCoverKey[]).map((key) => (
                      <option key={key} value={key}>
                        {COVER_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Paper
                  <select
                    className={BOX}
                    aria-label="Calculator paper"
                    value={calcPaper}
                    onChange={(event) => setCalcPaper(event.target.value)}
                  >
                    <option value="">Cheapest available (default)</option>
                    {activePapers.map((paper) => (
                      <option key={paper.key} value={paper.key}>
                        {paper.name} ({paper.key})
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Binding option
                  <select
                    className={BOX}
                    aria-label="Calculator binding option"
                    value={calcBindingVariant}
                    onChange={(event) => setCalcBindingVariant(event.target.value)}
                  >
                    <option value="">Default binding option</option>
                    {calcBindingOptions.map((entry) => (
                      <option key={entry.key} value={entry.key}>
                        {entry.name} ({entry.key})
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Cover option
                  <select
                    className={BOX}
                    aria-label="Calculator cover option"
                    value={calcCoverVariant}
                    onChange={(event) => setCalcCoverVariant(event.target.value)}
                  >
                    <option value="">Default cover option</option>
                    {calcCoverOptions.map((entry) => (
                      <option key={entry.key} value={entry.key}>
                        {entry.name} ({entry.key})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-h-10 items-center gap-2 self-end text-sm font-medium text-ink-800">
                  <input
                    type="checkbox"
                    aria-label="Calculator premium board"
                    checked={calcPremiumBoard}
                    onChange={(event) => setCalcPremiumBoard(event.target.checked)}
                  />
                  Premium board
                </label>
              </div>
              <fieldset className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-2 lg:grid-cols-4">
                <legend className="px-1 text-xs font-semibold text-ink-700">Extras</legend>
                {(activeDocument?.extras ?? []).map((extra) => (
                  <label
                    key={extra.key}
                    className="flex min-h-10 items-center gap-2 text-sm font-medium text-ink-800"
                  >
                    <input
                      type="checkbox"
                      aria-label={`Calculator extra ${extra.name}`}
                      checked={calcExtras.includes(extra.key)}
                      disabled={!extra.active}
                      onChange={(event) =>
                        setCalcExtras((current) =>
                          event.target.checked
                            ? [...current, extra.key]
                            : current.filter((key) => key !== extra.key),
                        )
                      }
                    />
                    {extra.name}
                  </label>
                ))}
              </fieldset>
              <div>
                <Button type="submit" disabled={calcBusy}>
                  {calcBusy ? "Calculating…" : "Calculate quote"}
                </Button>
              </div>
            </form>
          </Card>
          {calcError ? <AdminNotice tone="error">{calcError}</AdminNotice> : null}
          {calcResult ? (
            <Card className="p-5">
              <h3 className="font-serif text-lg font-semibold text-ink-950">Quote result</h3>
              <div className="mt-3">
                <QuoteResultPanel result={calcResult} />
              </div>
            </Card>
          ) : null}
          <p className="text-xs text-ink-500">
            Active list options: {activeBindings.length} bindings · {activeCovers.length} covers ·{" "}
            {activePapers.length} papers · {activeExtras.length} extras.
          </p>
        </section>
      ) : null}

      {currentTab === "access" && isAdmin ? (
        <section
          id="pricing-panel-access"
          role="tabpanel"
          aria-labelledby="pricing-tab-access"
          className="space-y-5"
        >
          <div>
            <h2 className="font-serif text-2xl font-semibold text-ink-950">
              Designer price access
            </h2>
            <p className="mt-1 text-sm text-ink-600">
              Designers are read-only and see no prices unless granted. Admin-only lists stay empty
              for designers.
            </p>
          </div>
          <Card className="p-5">
            {overview.designers.length === 0 ? (
              <p className="text-sm text-ink-600">No designer accounts exist yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {overview.designers.map((designer) => {
                  const grant = overview.grants.find((entry) => entry.userId === designer.id);
                  const granted = Boolean(grant?.canViewPrices);
                  return (
                    <li
                      key={designer.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <div>
                        <p className="text-sm font-medium text-ink-950">
                          {designer.name ?? "Unnamed designer"}
                        </p>
                        <p className="text-xs text-ink-600">{designer.email}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            granted ? "bg-green-100 text-green-900" : "bg-stone-200 text-stone-700"
                          }`}
                        >
                          {granted ? "Read-only price access" : "No price access"}
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          aria-label={
                            granted
                              ? `Revoke access ${designer.email}`
                              : `Grant access ${designer.email}`
                          }
                          onClick={() => updateGrant(designer.id, designer.email, !granted)}
                        >
                          {granted ? "Revoke access" : "Grant access"}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-lg font-semibold text-ink-950">
                  Manual payment accounts
                </h3>
                <p className="mt-1 text-sm text-ink-600">
                  {overview.bankAccounts.length} configured account
                  {overview.bankAccounts.length === 1 ? "" : "s"} ·{" "}
                  {overview.bankAccounts.filter((account) => account.active).length} visible to
                  customers.
                </p>
              </div>
              <a
                className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface-raised px-4 text-sm font-semibold text-ink-900 hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                href="/admin/settings/payment"
              >
                Manage payment settings
              </a>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-serif text-lg font-semibold text-ink-950">Pricing audit log</h3>
            {overview.audit.length === 0 ? (
              <p className="mt-2 text-sm text-ink-600">No pricing actions recorded yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                  <caption className="sr-only">Recent pricing and payment audit actions</caption>
                  <thead className="bg-surface-warm text-xs uppercase tracking-wide text-ink-600">
                    <tr>
                      <th scope="col" className="p-2">
                        Action
                      </th>
                      <th scope="col" className="p-2">
                        Actor
                      </th>
                      <th scope="col" className="p-2">
                        Entity
                      </th>
                      <th scope="col" className="p-2">
                        When
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.audit.map((entry) => (
                      <tr key={entry.id} className="border-t border-line align-top">
                        <th scope="row" className="p-2 font-mono text-xs text-ink-900">
                          {entry.action}
                        </th>
                        <td className="p-2 text-xs text-ink-700">{entry.actorEmail ?? "system"}</td>
                        <td className="p-2 text-xs text-ink-700">
                          {entry.entityType}
                          {entry.entityId ? ` · ${entry.entityId}` : ""}
                        </td>
                        <td className="p-2 text-xs text-ink-600">
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(entry.createdAt))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </section>
      ) : null}
    </div>
  );
}
