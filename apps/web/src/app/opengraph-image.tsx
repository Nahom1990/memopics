import { ImageResponse } from "next/og";

import { siteConfig } from "@/lib/site";

export const alt = "Luma — Life, in pages.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px",
        background: "linear-gradient(135deg, #fffaf3 0%, #f4ede3 52%, #dde5dc 100%)",
        color: "#1c1917",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34 }}>
        <span style={{ fontFamily: "Georgia, serif", fontWeight: 700 }}>{siteConfig.name}</span>
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: 999,
            background: "#c9653f",
            display: "flex",
            marginTop: 12,
          }}
        />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <div
          style={{
            display: "flex",
            fontFamily: "Georgia, serif",
            fontSize: 108,
            lineHeight: 0.98,
            letterSpacing: "-0.045em",
            maxWidth: 920,
          }}
        >
          {siteConfig.primarySlogan}
        </div>
        <div style={{ display: "flex", fontSize: 30, color: "#3a3532", maxWidth: 760 }}>
          Printed photo books, designed slowly. {siteConfig.secondarySlogan}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 24,
          color: "#625a54",
          borderTop: "1px solid #e7ddd2",
          paddingTop: 24,
        }}
      >
        <span>{siteConfig.canonicalUrl.replace(/^https?:\/\//, "")}</span>
        <span>Photo books · ETB</span>
      </div>
    </div>,
    size,
  );
}
