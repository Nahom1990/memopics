#!/usr/bin/env node
const targets = [
  { name: "web", url: process.env.HEALTH_WEB_URL ?? "http://localhost:3000/api/health" },
  { name: "api", url: process.env.HEALTH_API_URL ?? "http://localhost:4000/health" },
  { name: "worker", url: process.env.HEALTH_WORKER_URL ?? "http://localhost:4100/health" },
  { name: "ai", url: process.env.HEALTH_AI_URL ?? "http://localhost:8000/health" },
];

const wait = process.argv.includes("--wait");
const attempts = wait ? 30 : 1;
const delayMs = 2_000;

async function check(target) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_000);
  try {
    const response = await fetch(target.url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const body = await response.json().catch(() => ({}));
    const status = typeof body.status === "string" ? body.status : "ok";
    return { ok: true, detail: `${status} (${response.status})` };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "unknown error" };
  } finally {
    clearTimeout(timeout);
  }
}

async function runAttempt() {
  const results = await Promise.all(
    targets.map(async (target) => ({ target, ...(await check(target)) })),
  );
  for (const result of results) {
    console.log(
      `${result.ok ? "✓" : "✗"} ${result.target.name.padEnd(7)} ${result.target.url} — ${result.detail}`,
    );
  }
  return results.every((result) => result.ok);
}

let healthy = false;
for (let attempt = 1; attempt <= attempts; attempt += 1) {
  healthy = await runAttempt();
  if (healthy) break;
  if (attempt < attempts) {
    console.log(`Waiting for services (${attempt}/${attempts})...`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

if (!healthy) {
  console.error("Health check failed. Start the stack with `pnpm dev` first.");
  process.exitCode = 1;
}
