import type { Metadata } from "next";
import Link from "next/link";

import { TrackClient } from "@/components/orders/track-client";

export const metadata: Metadata = {
  title: "Track your order",
  description: "Track a Luma photo book order with the order number and phone used at checkout.",
  robots: { index: false, follow: false },
};

export default async function TrackPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const params = await searchParams;
  return (
    <main className="mx-auto max-w-6xl px-gutter py-10 sm:py-16">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          Order tracking
        </p>
        <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
          Track your order
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink-700">
          Enter your order number and the phone number you used when ordering. For your privacy, a
          wrong order number and wrong phone number give the same response.
        </p>
      </div>
      <TrackClient initialCode={params.code ?? ""} />
      <Link href="/" className="mt-8 inline-flex text-sm font-semibold underline">
        Back to home
      </Link>
    </main>
  );
}
