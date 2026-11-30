import { Button } from "@photobook/ui";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-4 px-gutter py-section">
      <p className="text-sm font-medium uppercase tracking-[0.22em] text-brand-700">404</p>
      <h1 className="font-serif text-4xl font-semibold text-ink-950">This page is blank.</h1>
      <p className="text-ink-700">
        The page you were looking for does not exist. The storefront will grow here in Phase 2.
      </p>
      <Button asChild>
        <a href="/">Back home</a>
      </Button>
    </div>
  );
}
