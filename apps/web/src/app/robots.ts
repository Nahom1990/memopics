import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/account",
          "/admin",
          "/auth/",
          "/start",
          "/signin",
          "/verify-request",
          "/legal",
        ],
      },
    ],
    sitemap: `${siteConfig.canonicalUrl}/sitemap.xml`,
    host: siteConfig.canonicalUrl,
  };
}
