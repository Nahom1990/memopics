import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { documentJsonSchema } from "../src/index";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = resolve(root, "document.schema.json");
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(documentJsonSchema(), null, 2)}\n`);
process.stdout.write(`Wrote ${target}\n`);
