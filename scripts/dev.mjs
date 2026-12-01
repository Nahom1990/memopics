#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");

if (!existsSync(envPath)) {
  copyFileSync(join(root, ".env.example"), envPath);
  console.log("[dev] Created .env from .env.example.");
}

function commandExists(command, args = ["--version"]) {
  const result = spawnSync(command, args, { cwd: root, stdio: "ignore" });
  return result.status === 0;
}

function run(command, args, label) {
  console.log(`[dev] ${label}`);
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) {
    console.warn(`[dev] ${label} failed; continuing with the remaining services.`);
  }
  return result.status === 0;
}

const hasDocker = commandExists("docker", ["compose", "version"]);
const hasUv = commandExists("uv");

if (hasDocker) {
  const infraReady = run(
    "docker",
    ["compose", "up", "-d", "postgres", "valkey", "minio", "minio-init", "mailpit"],
    "Starting local infrastructure (Postgres, Valkey, MinIO, Mailpit)",
  );
  if (infraReady) {
    if (run("pnpm", ["db:migrate"], "Applying database migrations")) {
      run("pnpm", ["db:seed"], "Seeding catalog and site content");
    }
  }
} else {
  console.warn(
    "[dev] Docker not found. Start Postgres/Valkey/MinIO/Mailpit separately, then run pnpm db:migrate && pnpm db:seed.",
  );
}

let aiProcess = null;
if (hasUv) {
  console.log("[dev] Starting AI service with uv on http://localhost:8000");
  aiProcess = spawn(
    "pnpm",
    [
      "exec",
      "dotenv",
      "-e",
      ".env",
      "--",
      "uv",
      "run",
      "--directory",
      "services/ai",
      "uvicorn",
      "app.main:app",
      "--reload",
      "--reload-dir",
      "app",
      "--host",
      "0.0.0.0",
      "--port",
      process.env.AI_PORT ?? "8000",
    ],
    { cwd: root, stdio: "inherit" },
  );
} else if (hasDocker) {
  run("docker", ["compose", "up", "-d", "ai"], "Starting AI service with Docker");
} else {
  console.warn("[dev] AI service not started (install uv or Docker).");
}

console.log("[dev] Starting web (3000), API (4000) and worker (4100).");
console.log("[dev] Health: pnpm health   ·   Stop: Ctrl+C");
console.log("[dev] Mailpit: http://localhost:8025   ·   MinIO console: http://localhost:9001");

const turbo = spawn(
  "pnpm",
  [
    "exec",
    "turbo",
    "run",
    "dev",
    "--filter=@photobook/web",
    "--filter=@photobook/api",
    "--filter=@photobook/worker",
  ],
  { cwd: root, stdio: "inherit" },
);

function shutdown(signal) {
  if (aiProcess && !aiProcess.killed) {
    aiProcess.kill(signal);
  }
  if (!turbo.killed) {
    turbo.kill(signal);
  }
}

process.on("SIGINT", () => {
  shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  shutdown("SIGTERM");
});

turbo.on("exit", (code) => {
  if (aiProcess && !aiProcess.killed) {
    aiProcess.kill("SIGTERM");
  }
  process.exitCode = code ?? 0;
});
