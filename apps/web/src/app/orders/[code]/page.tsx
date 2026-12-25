import type { Metadata } from "next";

import { OrderDetailClient } from "@/components/orders/order-detail-client";

export const metadata: Metadata = {
  title: "Order detail",
  robots: { index: false, follow: false },
};

export default async function OrderDetailPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return (
    <main className="mx-auto max-w-6xl px-gutter py-10 sm:py-16">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
        Order detail
      </p>
      <h1 className="mt-3 font-serif text-4xl font-semibold">Your book order</h1>
      <OrderDetailClient code={decodeURIComponent(code)} />
    </main>
  );
}
