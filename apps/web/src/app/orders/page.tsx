import type { Metadata } from "next";

import { AccountTabs } from "@/components/orders/order-ui";
import { OrdersListClient } from "@/components/orders/orders-list-client";

export const metadata: Metadata = { title: "My orders", robots: { index: false, follow: false } };

export default function OrdersPage() {
  return (
    <main className="mx-auto max-w-6xl px-gutter py-10 sm:py-16">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
        Your printed books
      </p>
      <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight sm:text-5xl">
        My orders
      </h1>
      <p className="mt-4 max-w-2xl text-base leading-relaxed text-ink-700">
        Track payment, production and collection for every book you have ordered.
      </p>
      <AccountTabs />
      <OrdersListClient />
    </main>
  );
}
