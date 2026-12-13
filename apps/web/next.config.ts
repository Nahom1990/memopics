import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const isProduction = process.env.NODE_ENV === "production";
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").origin;
// Signed thumbnail and upload URLs point directly at object storage. The
// endpoint must be browser-reachable; in local Docker it differs from the
// internal MinIO hostname used by the API and worker.
const storageURL = new URL(
  process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT ?? "http://localhost:9000",
);
const storageOrigin = storageURL.origin;
const browserOrigins = [...new Set([apiOrigin, storageOrigin])].join(" ");
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${browserOrigins}`,
  "font-src 'self' data:",
  `connect-src 'self' ${browserOrigins}`,
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  ...(isProduction
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(projectRoot, "../.."),
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  // Playwright and health checks use 127.0.0.1; Next only allows localhost by
  // default for dev-only assets such as HMR.
  allowedDevOrigins: ["127.0.0.1"],
  transpilePackages: [
    "@photobook/ui",
    "@photobook/config",
    "@photobook/auth",
    "@photobook/db",
    "@photobook/pricing",
  ],
  serverExternalPackages: ["pg"],
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 365,
    deviceSizes: [360, 640, 768, 1024, 1280, 1600],
    imageSizes: [64, 96, 128, 256, 384],
    // Asset-library covers and galleries are signed object-storage URLs.
    remotePatterns: [
      {
        protocol: storageURL.protocol.replace(":", "") as "http" | "https",
        hostname: storageURL.hostname,
        port: storageURL.port,
        pathname: "/**",
      },
    ],
    // Local development and the Playwright suite serve signed storage URLs
    // from MinIO on a loopback address. Production must use a public endpoint.
    dangerouslyAllowLocalIP: !isProduction,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
