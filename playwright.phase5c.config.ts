import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const webPort = new URL(baseURL).port || "3000";
const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";

const env = {
  DATABASE_URL: databaseURL,
  AUTH_URL: baseURL,
  AUTH_SECRET: process.env.AUTH_SECRET ?? "local-admin-e2e-secret-at-least-32-characters",
  NEXT_PUBLIC_SITE_URL: baseURL,
  NEXT_PUBLIC_API_URL: apiURL,
  API_INTERNAL_URL: apiURL,
  CORS_ORIGINS: `${baseURL},http://127.0.0.1:3000`,
  RATE_LIMIT_MAX: "2000",
  PUBLIC_WEB_URL: baseURL,
};

export default defineConfig({
  testDir: "./tests/e2e-phase5c",
  fullyParallel: false,
  workers: 1,
  timeout: 150_000,
  actionTimeout: 20_000,
  navigationTimeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "playwright-report-phase5c" }]]
    : [["list"], ["html", { open: "never", outputFolder: "playwright-report-phase5c" }]],
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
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
      url: "http://localhost:4100/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env,
    },
  ],
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1280, height: 900 },
      },
    },
  ],
});
