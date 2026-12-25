import { publicEnv } from "@/env.public";

const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");

export async function adminOrderRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; data: T | null; detail: string | null }> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  const body = (await response.json().catch(() => null)) as
    (T & { detail?: string; title?: string; code?: string }) | null;
  if (!response.ok)
    return {
      ok: false,
      status: response.status,
      data: body,
      detail: body?.detail ?? body?.title ?? `Request failed (${response.status})`,
    };
  return { ok: true, status: response.status, data: body as T, detail: null };
}

export function money(minor: number, currency = "ETB"): string {
  return `${(minor / 100).toLocaleString("en-ET", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

export const STATUSES = [
  "awaiting_payment",
  "payment_received",
  "in_progress",
  "ready",
  "completed",
  "cancelled",
] as const;
export const STAGES = ["Design check", "Printing", "Binding", "Finishing"] as const;
export const statusLabel = (status: string) => status.replaceAll("_", " ");
