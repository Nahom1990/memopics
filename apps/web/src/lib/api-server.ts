import "server-only";

import { createApiClient } from "@photobook/api-client";

import { publicEnv, serverEnv } from "@/env";

const serverFetch: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    next: { revalidate: 300 },
  });

/**
 * Server-side API client. In containers the browser URL points at the host,
 * while API_INTERNAL_URL lets the web server reach the API service directly.
 */
export const serverApi = createApiClient({
  baseUrl: serverEnv.API_INTERNAL_URL ?? publicEnv.NEXT_PUBLIC_API_URL,
  fetch: (input) => serverFetch(input),
});
