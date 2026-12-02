#!/usr/bin/env node
import { mkdir, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "apps/web/package.json"));
const sharp = require("sharp");
const templates = join(root, "apps/web/public/templates");
const art = join(root, "apps/web/public/art");

for (const directory of [templates, art]) {
  await mkdir(directory, { recursive: true });
  const files = (await readdir(directory)).filter((file) => file.endsWith(".svg"));
  for (const file of files) {
    const source = join(directory, file);
    const target = source.replace(/\.svg$/, ".webp");
    await sharp(source)
      .resize({ width: 960, height: 1200, fit: "inside", withoutEnlargement: false })
      .webp({ quality: 82, effort: 5 })
      .toFile(target);
    process.stdout.write(`[images] ${file} -> ${file.replace(/\.svg$/, ".webp")}\n`);
  }
}
