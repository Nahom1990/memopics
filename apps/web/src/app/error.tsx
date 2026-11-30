"use client";

import { Button } from "@photobook/ui";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-4 px-gutter py-section">
      <p className="text-sm font-medium uppercase tracking-[0.22em] text-brand-700">
        Something went wrong
      </p>
      <h1 className="font-serif text-4xl font-semibold text-ink-950">We lost the thread.</h1>
      <p className="text-ink-700">
        The page could not be loaded. Your saved work is safe. Try again, or come back in a moment.
      </p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
