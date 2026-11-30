#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");
const examplePath = join(root, ".env.example");

if (!existsSync(envPath) && existsSync(examplePath)) {
  copyFileSync(examplePath, envPath);
  console.log("[env] Created .env from .env.example (local placeholders only).");
}

// Husky is only useful inside a checkout. Container installs and tarballs do
// not have .git, so never fail a dependency install because hooks are absent.
const huskyBin = join(root, "node_modules", ".bin", "husky");
if (existsSync(join(root, ".git")) && existsSync(huskyBin)) {
  const result = spawnSync(huskyBin, [], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) {
    console.warn("[prepare] husky hooks were not installed; continuing.");
  }
}
