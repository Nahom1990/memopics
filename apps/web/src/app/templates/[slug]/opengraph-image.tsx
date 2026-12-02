import { ImageResponse } from "next/og";

import { fetchTemplate } from "@/lib/catalog-service";
import { siteConfig } from "@/lib/site";

export const alt = "A Luma photo book template";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function TemplateOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const template = await fetchTemplate(slug).catch(() => null);
  const title = template?.name ?? "A photo book, made slowly";
  const series = template?.series.name ?? siteConfig.primarySlogan;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px",
        background: "linear-gradient(120deg, #1c1917 0%, #36140b 58%, #79331f 100%)",
        color: "#fffaf3",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28 }}>
        <span style={{ fontFamily: "Georgia, serif" }}>{siteConfig.name}</span>
        <span style={{ color: "#e8ad91" }}>{series}</span>
      </div>
      <div
        style={{
          display: "flex",
          fontFamily: "Georgia, serif",
          fontSize: title.length > 34 ? 78 : 96,
          lineHeight: 1,
          letterSpacing: "-0.04em",
          maxWidth: 980,
        }}
      >
        {title}
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          borderTop: "1px solid rgba(255,250,243,0.22)",
          paddingTop: 24,
          fontSize: 24,
          color: "#d6d3d1",
        }}
      >
        <span>{siteConfig.secondarySlogan}</span>
        <span>{siteConfig.canonicalUrl.replace(/^https?:\/\//, "")}</span>
      </div>
    </div>,
    size,
  );
}
