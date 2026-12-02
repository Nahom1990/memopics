#!/usr/bin/env node
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const children = [];

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: process.cwd(),
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, ...options.env },
  });
  children.push(child);
  return child;
}

async function waitFor(url, label, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Service is still starting.
    }
    await delay(500);
  }
  throw new Error(`${label} did not become ready at ${url}`);
}

function stopAll() {
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
}

process.on("exit", stopAll);
process.on("SIGINT", () => {
  stopAll();
  process.exit(130);
});

const serviceEnv = {
  NODE_ENV: "production",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  NEXT_PUBLIC_API_URL: "http://localhost:4000",
  API_INTERNAL_URL: "http://localhost:4000",
  CORS_ORIGINS: "http://localhost:3000",
};

try {
  run(
    "pnpm",
    ["exec", "dotenv", "-e", ".env", "--", "pnpm", "--filter", "@photobook/api", "start"],
    {
      env: serviceEnv,
    },
  );
  run("pnpm", ["--filter", "@photobook/web", "start"], { env: serviceEnv });

  await waitFor("http://localhost:4000/health", "API");
  await waitFor("http://localhost:3000/api/health", "web");

  const result = await new Promise((resolve) => {
    const child = run("pnpm", ["exec", "lhci", "autorun", "--config=./lighthouserc.cjs"]);
    child.on("exit", (code) => resolve(code ?? 1));
  });

  stopAll();
  process.exitCode = result;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  stopAll();
  process.exitCode = 1;
}
