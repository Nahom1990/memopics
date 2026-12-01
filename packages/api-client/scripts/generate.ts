import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { buildApp } from "../../../apps/api/src/app";

const root = fileURLToPath(new URL("..", import.meta.url));
const openApiPath = fileURLToPath(new URL("../../../apps/api/openapi.json", import.meta.url));
const schemaPath = fileURLToPath(new URL("../src/schema.d.ts", import.meta.url));

const app = await buildApp({ logger: false, db: null });
try {
  await app.ready();
  await mkdir(fileURLToPath(new URL("../../../apps/api", import.meta.url)), { recursive: true });
  await writeFile(openApiPath, `${JSON.stringify(app.swagger(), null, 2)}\n`, "utf8");
} finally {
  await app.close();
}

execFileSync("pnpm", ["exec", "openapi-typescript", openApiPath, "-o", schemaPath], {
  cwd: root,
  stdio: "inherit",
});
execFileSync("pnpm", ["exec", "prettier", "--write", openApiPath, schemaPath], {
  cwd: root,
  stdio: "inherit",
});
