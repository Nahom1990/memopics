import createClient, { type Client } from "openapi-fetch";

import type { components, paths } from "./schema";

export type ApiPaths = paths;
export type ApiComponents = components;
export type LumaApiClient = Client<paths>;

export interface CreateApiClientOptions {
  baseUrl: string;
  fetch?: (input: Request) => Promise<Response>;
  credentials?: "include" | "omit" | "same-origin";
}

/**
 * Typed client for the Luma API. Browser callers should use credentials
 * "include" so the Auth.js and guest HttpOnly cookies are sent.
 */
export function createApiClient(options: CreateApiClientOptions): LumaApiClient {
  return createClient<paths>({
    baseUrl: options.baseUrl.replace(/\/$/, ""),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    credentials: options.credentials ?? "include",
  });
}

export type { components, paths };
