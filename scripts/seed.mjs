#!/usr/bin/env node
import { spawnSync } from "node:child_process";

const result = spawnSync("pnpm", ["--filter", "@photobook/db", "db:seed"], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
