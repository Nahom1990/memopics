import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": src,
    },
  },
  test: {
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      DATABASE_URL: "postgresql://luma:luma_dev@localhost:5432/luma",
      AUTH_URL: "http://localhost:3000",
      AUTH_SECRET: "test-only-auth-secret-at-least-32-characters",
      EMAIL_PROVIDER: "smtp",
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/**/*.test.ts", "src/lib/logger.ts", "src/lib/sentry.ts"],
    },
  },
});
