import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const webPort = new URL(baseURL).port || "3000";
const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const workerURL = process.env.PLAYWRIGHT_WORKER_URL ?? "http://localhost:4100";

const env = {
  DATABASE_URL: databaseURL,
  VALKEY_URL: process.env.VALKEY_URL ?? "redis://127.0.0.1:6379",
  AUTH_URL: baseURL,
  AUTH_SECRET: process.env.AUTH_SECRET ?? "local-book-viewer-e2e-secret-at-least-32-characters",
  NEXT_PUBLIC_SITE_URL: baseURL,
  NEXT_PUBLIC_API_URL: apiURL,
  API_INTERNAL_URL: apiURL,
  CORS_ORIGINS: `${baseURL},http://127.0.0.1:3000`,
  RATE_LIMIT_MAX: "2000",
  PUBLIC_WEB_URL: baseURL,
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://localhost:9000",
  S3_PUBLIC_ENDPOINT: process.env.S3_PUBLIC_ENDPOINT ?? "http://localhost:9000",
  S3_REGION: process.env.S3_REGION ?? "us-east-1",
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "luma_dev",
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "luma_dev_secret",
  S3_BUCKET_ORIGINALS: process.env.S3_BUCKET_ORIGINALS ?? "luma-originals",
  S3_BUCKET_DERIVATIVES: process.env.S3_BUCKET_DERIVATIVES ?? "luma-derivatives",
  S3_BUCKET_RENDERS: process.env.S3_BUCKET_RENDERS ?? "luma-renders",
  S3_FORCE_PATH_STYLE: "true",
  WORKER_PORT: "4100",
  SHARE_LINKS_ENABLED: "true",
};

export default defineConfig({
  testDir: "./tests/e2e-phase5d",
  snapshotPathTemplate: "docs/screenshots/book-viewer/snapshots/{projectName}/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  actionTimeout: 20_000,
  navigationTimeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "playwright-report-phase5d" }]]
    : [["list"], ["html", { open: "never", outputFolder: "playwright-report-phase5d" }]],
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.015,
      animations: "disabled",
    },
  },
  webServer: [
    {
      command: "pnpm --filter @photobook/api dev",
      url: `${apiURL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env,
    },
    {
      command: `pnpm --filter @photobook/web exec dotenv -e ../../.env -- next dev --hostname 0.0.0.0 --port ${webPort}`,
      url: `${baseURL}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env,
    },
    {
      command: "pnpm --filter @photobook/worker dev",
      url: `${workerURL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env,
    },
  ],
  projects: [
    {
      name: "desktop",
      testMatch: /(book-viewer|visual)\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1280, height: 900 },
      },
    },
    {
      name: "tablet",
      testMatch: /tablet\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1024, height: 768 },
      },
    },
    {
      name: "phone",
      testMatch: /mobile\.spec\.ts/,
      use: {
        ...devices["Pixel 7"],
        channel: "chrome",
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
