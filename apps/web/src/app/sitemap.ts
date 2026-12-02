import type { MetadataRoute } from "next";

import { fetchTemplates } from "@/lib/catalog-service";
import { siteConfig } from "@/lib/site";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteConfig.canonicalUrl.replace(/\/$/, "");
  const now = new Date();
  const templates = await fetchTemplates({ limit: 48 })
    .then((response) => response.items)
    .catch(() => []);

  return [
    {
      url: `${base}/`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${base}/faq`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${base}/about`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    ...templates.map((template) => ({
      url: `${base}/templates/${template.slug}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: template.isCustom ? 0.8 : 0.7,
    })),
  ];
}
