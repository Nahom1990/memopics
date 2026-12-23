import "server-only";

import { cookies } from "next/headers";

import { publicEnv, serverEnv } from "@/env";

export interface AdminApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  detail: string | null;
}

function baseUrl(): string {
  return (serverEnv.API_INTERNAL_URL ?? publicEnv.NEXT_PUBLIC_API_URL).replace(/\/$/, "");
}

/**
 * Server actions and admin server components call the same authorized API the
 * tests exercise. The cookie is forwarded; the Origin header is set so the API
 * can reject cross-site mutations.
 */
export async function adminApi<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<AdminApiResult<T>> {
  const cookieStore = await cookies();
  const response = await fetch(`${baseUrl()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      cookie: cookieStore.toString(),
      origin: new URL(serverEnv.AUTH_URL).origin,
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    cache: "no-store",
  });

  const payload = (await response.json().catch(() => null)) as {
    detail?: string;
    title?: string;
  } | null;

  return {
    ok: response.ok,
    status: response.status,
    data: response.ok ? (payload as T) : null,
    detail: response.ok
      ? null
      : (payload?.detail ?? payload?.title ?? `Request failed (${response.status})`),
  };
}
