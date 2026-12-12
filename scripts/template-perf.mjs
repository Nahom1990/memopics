#!/usr/bin/env node
/**
 * Deterministic 20-spread template auto-fill proof.
 *
 * Runs in Node with the same pure document engine used by the editor. The
 * budget is intentionally generous for CI: the product target is <1 s on a
 * mid-range laptop, and CI must stay reliable on a shared runner.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createHash } from "node:crypto";

import {
  autofillDocument,
  composeStarterTemplate,
  createStarterDocument,
} from "../packages/document/src/index.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const iterations = Number(process.env.TEMPLATE_PERF_ITERATIONS ?? 30);

const source = composeStarterTemplate(
  createStarterDocument({
    projectId: "perf-project",
    title: "Performance proof",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 20 },
    photos: [],
    now: "2026-12-12T00:00:00.000Z",
  }),
  "wedding",
);
while (source.spreads.length < 20) {
  const original = source.spreads[source.spreads.length % 5] ?? source.spreads[0];
  const clone = structuredClone(original);
  clone.id = `spread-perf-${source.spreads.length + 1}`;
  clone.elements = clone.elements.map((element, index) => ({
    ...structuredClone(element),
    id: `${element.id}-perf-${source.spreads.length + 1}-${index}`,
    ...(element.type === "photo-frame" ? { photoId: null } : {}),
  }));
  source.spreads.push(clone);
}
source.product.pageCount = source.spreads.reduce((total, spread) => total + spread.pages.length, 0);

const photos = Array.from({ length: 100 }, (_, index) => ({
  id: `photo-${String(index + 1).padStart(3, "0")}`,
  width: 2400 + (index % 7) * 400,
  height: index % 3 === 0 ? 2400 : 3200,
  capturedAt: new Date(Date.UTC(2025, index % 12, (index % 27) + 1)).toISOString(),
  createdAt: new Date(Date.UTC(2025, index % 12, (index % 27) + 1)).toISOString(),
  blurScore: index % 11 === 0 ? 0.7 : 0.1,
  warnings: [],
  dpi: 300,
}));

function normalise(value) {
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "id")
        .map(([key, entry]) => [key, normalise(entry)]),
    );
  }
  return value;
}

function digest(document) {
  return createHash("sha256")
    .update(JSON.stringify(normalise(document)))
    .digest("hex");
}

const samples = [];
let firstHash = null;
for (let run = 0; run < iterations; run += 1) {
  const started = performance.now();
  const result = autofillDocument(source, photos, { title: "Performance proof", mode: "auto" });
  const elapsed = performance.now() - started;
  const hash = digest(result.document);
  if (firstHash === null) firstHash = hash;
  if (hash !== firstHash) throw new Error("Auto-fill is not deterministic across runs.");
  samples.push(elapsed);
}

const sorted = [...samples].sort((left, right) => left - right);
const percentile = (value) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * value))];
const result = {
  generatedAt: new Date().toISOString(),
  engine: "packages/document/src/autofill.ts",
  scenario: {
    spreads: source.spreads.length,
    pages: source.product.pageCount,
    photos: photos.length,
    iterations,
  },
  budgetMs: 1000,
  timingsMs: {
    min: Number(sorted[0].toFixed(2)),
    median: Number(percentile(0.5).toFixed(2)),
    p95: Number(percentile(0.95).toFixed(2)),
    max: Number(sorted.at(-1).toFixed(2)),
  },
  deterministicHash: firstHash,
  pass: percentile(0.95) < 1000,
};
const out = resolve(root, "docs/performance/phase-5b-template-autofill.json");
await mkdir(dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
if (!result.pass) process.exitCode = 1;
