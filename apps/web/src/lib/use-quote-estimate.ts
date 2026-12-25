"use client";

import type { QuoteResult } from "@photobook/pricing";
import { useEffect, useMemo, useState } from "react";

import { fetchQuote, type QuoteRequest } from "./pricing-client";

export type QuoteEstimate =
  | { status: "idle"; quote: null; error: null }
  | { status: "loading"; quote: null; error: null }
  | { status: "ready"; quote: QuoteResult; error: null }
  | { status: "unavailable"; quote: null; error: string };

/**
 * Fetches a live "from" quote for the current book configuration. The quote
 * endpoint omits paperKey so the engine picks the cheapest offered paper.
 * Requests are keyed on configuration primitives so page edits do not refetch.
 */
export function useQuoteEstimate(input: QuoteRequest | null): QuoteEstimate {
  const key = useMemo(
    () =>
      input
        ? JSON.stringify([
            input.pageCount,
            input.size,
            input.binding,
            input.cover,
            input.paperKey ?? null,
            input.bindingVariantKey ?? null,
            input.coverVariantKey ?? null,
            input.premiumBoard ?? false,
            input.extras ?? [],
          ])
        : null,
    [input],
  );

  const [state, setState] = useState<QuoteEstimate>({
    status: "idle",
    quote: null,
    error: null,
  });

  useEffect(() => {
    if (!input || key === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ status: "idle", quote: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading", quote: null, error: null });
    fetchQuote(input, { signal: controller.signal })
      .then((quote) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", quote, error: null });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "unavailable",
          quote: null,
          error: error instanceof Error ? error.message : "Price estimate unavailable.",
        });
      });
    return () => controller.abort();
    // `key` captures every request field; `input` identity alone must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}
