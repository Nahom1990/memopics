import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    maxWorkers: 3,
    env: {
      SHARE_LINKS_ENABLED: "true",
      SHARE_LINK_TTL_DAYS: "30",
      PUBLIC_WEB_URL: "http://localhost:3000",
      AUTH_URL: "http://localhost:3000",
      AUTH_SECRET: "test-only-auth-secret-at-least-32-characters",
      EVENT_RETENTION_DAYS: "365",
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["src/**/*.ts"],
      exclude: [
        "src/index.ts",
        "src/observability.ts",
        "src/logger.ts",
        "src/**/*.test.ts",
        "src/test-helpers.ts",
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 75,
        statements: 80,
      },
    },
  },
});
