import type { Metadata } from "next";

import { CheckoutClient } from "@/components/orders/checkout-client";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <main className="mx-auto max-w-7xl px-gutter py-10 sm:py-14">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">Checkout</p>
        <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
          Finish your book
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink-700">
          Choose paper, binding and copies. Prices update as you choose — no page reload needed.
        </p>
      </div>
      <CheckoutClient projectId={projectId} />
    </main>
  );
}
