#!/usr/bin/env node
/* global document */
/**
 * Capture the Phase 3 review screenshots at 360, 768 and 1280 px.
 *
 * Requires Postgres, Valkey, MinIO, the API, worker and web dev servers.
 * Creates a guest project, uploads real JPEGs, inserts one failed photo to show
 * the failure state, then captures config, empty/partial/warning uploads, mode
 * choice and My projects.
 */
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";

import { chromium } from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const outputDir = "docs/screenshots/phase-3";
const widths = [360, 768, 1280];

await mkdir(outputDir, { recursive: true });

function photos(count) {
  return Promise.all(
    Array.from({ length: count }, async (_, index) => {
      const hue = (index * 47) % 360;
      const svg = Buffer.from(`
        <svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="hsl(${hue} 52% 72%)"/>
              <stop offset="1" stop-color="hsl(${(hue + 54) % 360} 48% 38%)"/>
            </linearGradient>
          </defs>
          <rect width="1400" height="1000" fill="url(#g)"/>
          <circle cx="${140 + ((index * 137) % 1100)}" cy="${140 + ((index * 91) % 720)}" r="${90 + (index % 4) * 28}" fill="hsl(${(hue + 180) % 360} 60% 86%)" opacity="0.72"/>
          <path d="M0 ${600 + (index % 5) * 40} Q 420 ${300 + (index % 7) * 45} 760 ${650 + (index % 3) * 50} T 1400 ${520 + (index % 6) * 35}" fill="none" stroke="hsl(${(hue + 30) % 360} 45% 28%)" stroke-width="18" opacity="0.45"/>
        </svg>
      `);
      const buffer = await sharp(svg).jpeg({ quality: 78 }).toBuffer();
      return {
        name: `phase3-${String(index + 1).padStart(2, "0")}.jpg`,
        mimeType: "image/jpeg",
        buffer,
      };
    }),
  );
}

const projectResponse = await fetch(`${apiURL}/v1/projects`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "idempotency-key": `screenshots-${randomUUID()}`,
  },
  body: JSON.stringify({
    templateSlug: "custom-blank-classic",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
  }),
});
if (!projectResponse.ok)
  throw new Error(`Project creation failed: ${await projectResponse.text()}`);
const project = await projectResponse.json();
const guestCookie = projectResponse.headers
  .getSetCookie()
  .map((value) => value.split(";")[0])
  .find((value) => value?.startsWith("luma_guest="));
if (!guestCookie) throw new Error("Missing guest cookie");
const guestToken = decodeURIComponent(guestCookie.slice("luma_guest=".length));

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.addCookies([
  {
    name: "luma_guest",
    value: guestToken,
    domain: new URL(baseURL).hostname,
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
  },
]);
await context.addInitScript(() => localStorage.setItem("luma.cookie-consent", "essential"));
await context.addInitScript(() => {
  const hideDevBadge = () => {
    const style = document.createElement("style");
    style.textContent = "nextjs-portal{display:none!important}";
    document.documentElement.appendChild(style);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hideDevBadge, { once: true });
  } else {
    hideDevBadge();
  }
});
const page = await context.newPage();

async function shot(name, width) {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${outputDir}/${name}-${width}.png`, fullPage: true });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  if (overflow > 1) throw new Error(`${name} overflows at ${width}px by ${overflow}px`);
}

async function allWidths(name, callback) {
  for (const width of widths) {
    if (callback) await callback(width);
    await shot(name, width);
  }
}

// 1. Config
await page.goto(`${baseURL}/start?template=custom-blank-classic`);
await page.getByRole("heading", { name: "Start your Custom — Blank Classic" }).waitFor();
await allWidths("config");

// 2. Empty upload
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${baseURL}/projects/${project.id}/upload`);
await page.getByText("Build the story").waitFor({ timeout: 30_000 });
await page.getByText("0 of 20 added").first().waitFor();
await allWidths("upload-empty");

// 3. Partial upload (5 warnings)
await page.setViewportSize({ width: 1280, height: 900 });
await page.locator('input[type="file"][multiple]').setInputFiles(await photos(5));
await page.getByText("5 of 20 added").first().waitFor({ timeout: 90_000 });
await allWidths("upload-partial");

// 4. Warnings plus a failed photo.
const db = new Client({ connectionString: databaseURL });
await db.connect();
await db.query(
  `insert into photos
    (project_id, original_bucket, original_key, original_filename, original_size_bytes,
     declared_mime_type, state, failure_reason)
   values ($1, 'luma-originals', $2, 'damaged-scan.jpg', 2048, 'image/jpeg', 'failed', $3)`,
  [
    project.id,
    `originals/${project.id}/${randomUUID()}.jpg`,
    "This photo could not be processed. The file may be damaged or incomplete.",
  ],
);
await page.getByText("This photo could not be processed.").waitFor({ timeout: 15_000 });
await allWidths("upload-warnings-failures");

// 5. Add the remaining 15 photos and capture the mode choice.
await page.setViewportSize({ width: 1280, height: 900 });
await page.locator('input[type="file"][multiple]').setInputFiles(await photos(15));
await page.getByText("20 of 20 added").first().waitFor({ timeout: 120_000 });
await page.locator("aside").getByRole("button", { name: "Continue to create" }).click();
await page.getByRole("heading", { name: "How would you like to create?" }).waitFor();
await allWidths("mode-choice");

// 6. My projects with the real project thumbnail and counts.
await page.goto(`${baseURL}/projects`);
await page.getByRole("heading", { name: "My projects" }).waitFor();
await page.getByRole("heading", { name: "Custom — Blank Classic" }).waitFor();
await allWidths("my-projects");

await db.end();
await browser.close();
console.log(`Phase 3 screenshots written to ${outputDir}`);
