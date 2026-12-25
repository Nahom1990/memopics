"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useCopy } from "@/components/client-copy";
import { formatMinor, listOrders, type OrderSummary } from "@/lib/order-client";
import { OrderStatusBadge } from "./order-ui";

export function OrdersListClient() {
  const t = useCopy("orders");
  const [items, setItems] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    listOrders()
      .then((rows) => {
        if (!cancelled) {
          setItems(rows);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          const status = (cause as { status?: number }).status;
          setError(status === 401 ? "Sign in to view your orders." : t("loadError"));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t]);
  if (loading) return <p className="mt-8 text-sm text-ink-600">{t("loading")}</p>;
  if (error)
    return (
      <div
        role="alert"
        className="mt-8 rounded-xl border border-line bg-surface-raised p-6 text-sm"
      >
        <p>{error}</p>
        {error.startsWith("Sign in") ? (
          <Link href="/signin" className="mt-3 inline-flex underline">
            Sign in
          </Link>
        ) : null}
      </div>
    );
  if (items.length === 0)
    return (
      <div className="mt-8 rounded-2xl border border-line bg-surface-raised p-8 text-center">
        <p className="font-serif text-2xl font-semibold">{t("emptyTitle")}</p>
        <p className="mt-2 text-sm text-ink-700">{t("emptyBody")}</p>
        <Link
          href="/#templates"
          className="mt-5 inline-flex min-h-11 items-center rounded-md bg-ink-950 px-4 text-sm font-semibold text-cream"
        >
          {t("browse")}
        </Link>
      </div>
    );
  return (
    <ul className="mt-8 grid gap-5 md:grid-cols-2">
      {items.map((order) => (
        <li
          key={order.id}
          className="flex gap-4 rounded-2xl border border-line bg-surface-raised p-4 shadow-soft"
        >
          <div className="h-24 w-20 shrink-0 overflow-hidden rounded-lg bg-surface-muted">
            {order.thumbnailUrl ? (
              <Image
                src={order.thumbnailUrl}
                alt=""
                width={80}
                height={96}
                unoptimized
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full items-center justify-center font-serif text-xl">L</div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-mono text-sm font-semibold">{order.code}</p>
                <p className="truncate font-serif text-lg font-semibold">{order.projectTitle}</p>
              </div>
              <OrderStatusBadge status={order.status} />
            </div>
            <p className="mt-2 text-xs text-ink-600">
              {new Date(order.createdAt).toLocaleDateString()} ·{" "}
              {t("copies", { count: order.copies })} ·{" "}
              {formatMinor(order.totalMinor, order.currency)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
              <Link
                href={`/orders/${order.code}`}
                className="rounded-md border border-line px-3 py-2"
              >
                {t("detail")}
              </Link>
              <Link
                href={`/orders/${order.code}/confirmation`}
                className="rounded-md border border-line px-3 py-2"
              >
                Confirmation
              </Link>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
