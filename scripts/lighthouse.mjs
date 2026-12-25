#!/usr/bin/env node
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const children = [];

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd ?? process.cwd(),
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

function readEnvFile(file = ".env") {
  const env = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const split = trimmed.indexOf("=");
    if (split < 0) continue;
    const key = trimmed.slice(0, split).trim();
    let value = trimmed.slice(split + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

const serviceEnv = {
  ...readEnvFile(),
  NODE_ENV: "production",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  NEXT_PUBLIC_API_URL: "http://localhost:4000",
  API_INTERNAL_URL: "http://localhost:4000",
  CORS_ORIGINS: "http://localhost:3000",
};

try {
  run(process.execPath, ["dist/index.js"], { cwd: "apps/api", env: serviceEnv });
  run(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"],
    {
      cwd: "apps/web",
      env: serviceEnv,
    },
  );

  await waitFor("http://localhost:4000/health", "API");
  await waitFor("http://localhost:3000/api/health", "web");

  const configs = ["./lighthouserc.cjs", "./lighthouserc.desktop.cjs"];
  let result = 0;
  for (const config of configs) {
    const code = await new Promise((resolve) => {
      const child = run("pnpm", ["exec", "lhci", "autorun", `--config=${config}`]);
      child.on("exit", (exitCode) => resolve(exitCode ?? 1));
    });
    if (code !== 0) {
      result = code;
      break;
    }
  }

  stopAll();
  process.exitCode = result;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  stopAll();
  process.exitCode = 1;
}
