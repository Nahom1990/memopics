#!/usr/bin/env node
/**
 * Phase 3 upload load check.
 *
 * Creates a guest project and uploads one small JPEG per request in parallel
 * through the real API and S3-compatible storage. Reports end-to-end upload
 * latency (init + signed PUT + complete), optionally including worker
 * processing.
 *
 * Usage:
 *   node scripts/upload-load.mjs --count 50
 *   node scripts/upload-load.mjs --count 50 --wait-processing
 */
import { randomUUID } from "node:crypto";

import sharp from "sharp";

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const value = process.argv[index];
  if (!value?.startsWith("--")) continue;
  const next = process.argv[index + 1];
  args.set(value.slice(2), next && !next.startsWith("--") ? next : "true");
}

const count = Number(args.get("count") ?? 50);
const apiUrl = (args.get("api") ?? process.env.API_URL ?? "http://127.0.0.1:4000").replace(
  /\/$/,
  "",
);
const waitProcessing = args.get("wait-processing") === "true";

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1);
  return sorted[index] ?? 0;
}

function summary(values) {
  return {
    count: values.length,
    minMs: Math.round(percentile(values, 0)),
    medianMs: Math.round(percentile(values, 0.5)),
    p95Ms: Math.round(percentile(values, 0.95)),
    maxMs: Math.round(percentile(values, 1)),
  };
}

async function json(response, label) {
  const text = await response.text();
  if (!response.ok) throw new Error(`${label} failed (${response.status}): ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const projectResponse = await fetch(`${apiUrl}/v1/projects`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "idempotency-key": `load-project-${randomUUID()}`,
  },
  body: JSON.stringify({
    templateSlug: "custom-blank-classic",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
  }),
});
const project = await json(projectResponse, "create project");
const guestCookie = projectResponse.headers
  .getSetCookie()
  .map((value) => value.split(";")[0])
  .find((value) => value?.startsWith("luma_guest="));
if (!guestCookie) throw new Error("API did not return a guest cookie.");

const photo = await sharp({
  create: {
    width: 1200,
    height: 800,
    channels: 3,
    background: { r: 196, g: 172, b: 142 },
  },
})
  .jpeg({ quality: 72 })
  .toBuffer();

async function upload(index) {
  const started = performance.now();
  const init = await json(
    await fetch(`${apiUrl}/v1/projects/${project.id}/uploads`, {
      method: "POST",
      headers: {
        cookie: guestCookie,
        "content-type": "application/json",
        "idempotency-key": `load-upload-${index}-${randomUUID()}`,
      },
      body: JSON.stringify({
        filename: `load-${index + 1}.jpg`,
        mimeType: "image/jpeg",
        sizeBytes: photo.length,
      }),
    }),
    `init ${index}`,
  );

  const part = init.parts[0];
  if (!part) throw new Error(`No part returned for upload ${index}`);
  const put = await fetch(part.url, {
    method: "PUT",
    headers: { "content-type": "image/jpeg" },
    body: photo,
  });
  if (!put.ok) throw new Error(`PUT ${index} failed (${put.status})`);

  await json(
    await fetch(`${apiUrl}/v1/projects/${project.id}/uploads/${init.uploadId}/complete`, {
      method: "POST",
      headers: { cookie: guestCookie, "content-type": "application/json" },
      body: JSON.stringify({ parts: [] }),
    }),
    `complete ${index}`,
  );

  return performance.now() - started;
}

const wallStarted = performance.now();
const latencies = await Promise.all(Array.from({ length: count }, (_, index) => upload(index)));
const wallMs = performance.now() - wallStarted;

let processing = null;
if (waitProcessing) {
  const processingStarted = performance.now();
  for (;;) {
    const photos = await json(
      await fetch(`${apiUrl}/v1/projects/${project.id}/photos`, {
        headers: { cookie: guestCookie },
      }),
      "list photos",
    );
    if (
      photos.items.length >= count &&
      photos.items.every((item) => !["uploading", "processing"].includes(item.state))
    ) {
      processing = {
        wallMs: Math.round(performance.now() - processingStarted),
        ready: photos.items.filter((item) => item.state === "ready").length,
        warning: photos.items.filter((item) => item.state === "warning").length,
        failed: photos.items.filter((item) => item.state === "failed").length,
      };
      break;
    }
    if (performance.now() - processingStarted > 300_000) {
      throw new Error("Timed out waiting for worker processing.");
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

console.log(
  JSON.stringify(
    {
      projectId: project.id,
      concurrentUploads: count,
      upload: summary(latencies),
      uploadWallMs: Math.round(wallMs),
      bytesPerPhoto: photo.length,
      processing,
    },
    null,
    2,
  ),
);
