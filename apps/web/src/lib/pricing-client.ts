import type { QuoteResult, ProjectBindingKey, ProjectCoverKey } from "@photobook/pricing";

import { publicEnv } from "@/env.public";

export interface QuoteRequest {
  pageCount: number;
  size: string;
  binding: ProjectBindingKey;
  cover: ProjectCoverKey;
  paperKey?: string;
  bindingVariantKey?: string;
  coverVariantKey?: string;
  premiumBoard?: boolean;
  extras?: string[];
}

interface QuoteProblem {
  code?: string;
  detail?: string;
  title?: string;
  issues?: Array<{ message?: string }>;
}

function apiUrl(path: string): string {
  return `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}${path}`;
}

function quoteProblemMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === "object") {
    const problem = payload as QuoteProblem;
    const heading = problem.detail ?? problem.title;
    const issues = (problem.issues ?? [])
      .map((issue) => issue.message)
      .filter((message): message is string => Boolean(message));
    const combined = [heading, ...issues].filter(Boolean).join(" ");
    if (combined) return combined;
    if (problem.code) return problem.code;
  }
  return `We could not calculate a price right now (${status}).`;
}

/** Request an itemised integer-santim quote for the active price list. */
export async function fetchQuote(
  input: QuoteRequest,
  options: { signal?: AbortSignal } = {},
): Promise<QuoteResult> {
  const response = await fetch(apiUrl("/v1/quotes"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok || !payload) {
    throw new Error(quoteProblemMessage(payload, response.status));
  }
  return payload as QuoteResult;
}
