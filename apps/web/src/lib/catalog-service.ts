import "server-only";

import { z } from "zod";

import { serverApi } from "./api-server";
import {
  catalogGroupsResponseSchema,
  catalogTemplatesResponseSchema,
  templateDetailSchema,
  type CatalogGroupsResponse,
  type TemplateDetail,
  type TemplateSummary,
} from "./catalog";

export class CatalogRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CatalogRequestError";
    this.status = status;
  }
}

const problemSchema = z.object({
  title: z.string().optional(),
  detail: z.string().optional(),
});

function errorMessage(status: number, error: unknown): string {
  const parsed = problemSchema.safeParse(error);
  return parsed.success
    ? (parsed.data.detail ?? parsed.data.title ?? `API request failed (${status})`)
    : `API request failed (${status})`;
}

export async function fetchCatalogGroups(): Promise<CatalogGroupsResponse> {
  const { data, error, response } = await serverApi.GET("/v1/catalog/groups");
  if (!response.ok || !data) {
    throw new CatalogRequestError(response.status, errorMessage(response.status, error));
  }
  return catalogGroupsResponseSchema.parse(data);
}

export interface TemplateQuery {
  group?: string | undefined;
  series?: string | undefined;
  q?: string | undefined;
  limit?: number | undefined;
  cursor?: string | undefined;
}

export async function fetchTemplates(query: TemplateQuery = {}): Promise<{
  items: TemplateSummary[];
  nextCursor: string | null;
  total: number;
}> {
  const { data, error, response } = await serverApi.GET("/v1/catalog/templates", {
    params: {
      query: {
        ...(query.group ? { group: query.group } : {}),
        ...(query.series ? { series: query.series } : {}),
        ...(query.q ? { q: query.q } : {}),
        ...(query.cursor ? { cursor: query.cursor } : {}),
        limit: query.limit ?? 48,
      },
    },
  });
  if (!response.ok || !data) {
    throw new CatalogRequestError(response.status, errorMessage(response.status, error));
  }
  const parsed = catalogTemplatesResponseSchema.parse(data);
  return parsed;
}

export async function fetchTemplate(slug: string): Promise<TemplateDetail> {
  const { data, error, response } = await serverApi.GET("/v1/catalog/templates/{slug}", {
    params: { path: { slug } },
  });
  if (!response.ok || !data) {
    throw new CatalogRequestError(response.status, errorMessage(response.status, error));
  }
  return templateDetailSchema.parse(data);
}

/** Home grid data plus the always-visible Custom book(s). */
export async function fetchTemplateShelf(group?: string): Promise<{
  items: TemplateSummary[];
  customItems: TemplateSummary[];
  total: number;
}> {
  const [filtered, custom] = await Promise.all([
    fetchTemplates({ group, limit: 48 }),
    fetchTemplates({ series: "custom", limit: 48 }),
  ]);
  const customItems = custom.items;
  const seen = new Set(customItems.map((item) => item.id));
  const items = [...filtered.items.filter((item) => !seen.has(item.id)), ...customItems];
  return { items, customItems, total: items.length };
}

export async function fetchAllTemplateSlugs(): Promise<
  Array<{ slug: string; updatedAt?: string }>
> {
  try {
    const response = await fetchTemplates({ limit: 48 });
    return response.items.map((item) => ({ slug: item.slug }));
  } catch {
    return [];
  }
}
