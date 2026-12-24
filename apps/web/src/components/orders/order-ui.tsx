"use client";

import Link from "next/link";
import { useState } from "react";

import { useCopy } from "@/components/client-copy";
import type { OrderStatus } from "@/lib/order-client";

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const t = useCopy("orders");
  const tone =
    status === "completed"
      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
      : status === "cancelled"
        ? "border-red-200 bg-red-50 text-red-900"
        : status === "ready"
          ? "border-sky-300 bg-sky-50 text-sky-900"
          : status === "in_progress"
            ? "border-amber-300 bg-amber-50 text-amber-950"
            : "border-line bg-surface-muted text-ink-800";
  const icon =
    status === "completed"
      ? "✓"
      : status === "cancelled"
        ? "×"
        : status === "ready"
          ? "★"
          : status === "in_progress"
            ? "◐"
            : status === "payment_received"
              ? "◉"
              : "○";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}
    >
      <span aria-hidden>{icon}</span>
      <span>{t(`status.${status}.label`)}</span>
    </span>
  );
}

export function AccountTabs() {
  const t = useCopy("orders");
  return (
    <nav aria-label="Account books" className="mt-6 flex flex-wrap gap-2">
      <Link
        href="/projects"
        className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface-raised px-4 text-sm font-semibold text-ink-800"
      >
        {t("myProjects")}
      </Link>
      <Link
        href="/orders"
        className="inline-flex min-h-11 items-center rounded-full border border-brand-300 bg-brand-50 px-4 text-sm font-semibold text-brand-900"
      >
        {t("myOrders")}
      </Link>
    </nav>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      /* clipboard unavailable */
    }
    setDone(true);
    window.setTimeout(() => setDone(false), 1600);
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex min-h-10 items-center rounded-md border border-line bg-surface-raised px-3 text-xs font-semibold text-ink-800"
    >
      {done ? "Copied" : label}
    </button>
  );
}
