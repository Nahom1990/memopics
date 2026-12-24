import type { Metadata } from "next";

import { ConfirmationClient } from "@/components/orders/confirmation-client";

export const metadata: Metadata = {
  title: "Order confirmation",
  robots: { index: false, follow: false },
};

export default async function ConfirmationPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return (
    <main className="mx-auto max-w-7xl px-gutter py-10 print:max-w-none print:py-2">
      <div className="max-w-3xl print:hidden">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          Order received
        </p>
        <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight">
          Thank you — your order is in.
        </h1>
      </div>
      <ConfirmationClient code={decodeURIComponent(code)} />
    </main>
  );
}
