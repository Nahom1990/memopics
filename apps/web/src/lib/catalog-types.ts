export interface GroupRef {
  key: string;
  slug: string;
  name: string;
}

export interface CatalogGroupChild extends GroupRef {
  description: string | null;
  templateCount: number;
}

export interface CatalogGroup extends GroupRef {
  description: string | null;
  kind: "group" | "subgroup";
  templateCount: number;
  children: CatalogGroupChild[];
}

export interface CatalogGroupsResponse {
  items: CatalogGroup[];
}

export interface TemplateSummary {
  id: string;
  key: string;
  slug: string;
  name: string;
  description: string | null;
  coverImageUrl: string;
  priceFromMinor: number;
  currency: string;
  priceFormatted: string;
  isCustom: boolean;
  series: GroupRef;
  groups: GroupRef[];
  availableSizes?: Array<{ key: string; label: string }>;
}

export interface TemplateVersionInfo {
  version: number;
  publishedAt: string | null;
}

export interface TemplateDetail extends TemplateSummary {
  metadata: Record<string, unknown>;
  publishedVersion: TemplateVersionInfo | null;
  preview: {
    version: number;
    publishedAt: string | null;
    document: Record<string, unknown>;
    photos: Record<string, string>;
  } | null;
}

export interface TemplatePrintDetails {
  gallery: string[];
  sizes: string[];
  bindings: string[];
  pages?: string;
  paper?: string;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * Normalises the optional print metadata used by the quick view and detail
 * page. Keeping this parser free of runtime schema libraries keeps the client
 * bundle small; the API boundary is still validated on the server.
 */
export function parseTemplatePrintDetails(metadata: Record<string, unknown>): TemplatePrintDetails {
  const result: TemplatePrintDetails = {
    gallery: stringList(metadata.gallery),
    sizes: stringList(metadata.sizes),
    bindings: stringList(metadata.bindings),
  };

  const pages = optionalString(metadata.pages);
  if (pages) result.pages = pages;
  const paper = optionalString(metadata.paper);
  if (paper) result.paper = paper;

  return result;
}

export const BLUR_DATA_URL =
  "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 5'%3E%3Crect width='4' height='5' fill='%23f4ede3'/%3E%3Crect y='3' width='4' height='2' fill='%23e9ddce'/%3E%3C/svg%3E";
