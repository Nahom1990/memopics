import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import sharp from "sharp";

import type { PhotoBookDocument } from "@photobook/document";

export interface Snapshot {
  document: PhotoBookDocument;
  revision: number;
  pending: boolean;
  savedAt: string;
}

export async function gradientPhoto(
  index = 0,
  size: { width: number; height: number } = { width: 1800, height: 1200 },
): Promise<Buffer> {
  const hue = (index * 67) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="hsl(${hue}, 64%, 58%)"/>
        <stop offset="0.55" stop-color="hsl(${(hue + 48) % 360}, 52%, 42%)"/>
        <stop offset="1" stop-color="hsl(${(hue + 110) % 360}, 46%, 28%)"/>
      </linearGradient>
      <radialGradient id="r" cx="0.7" cy="0.25" r="0.6">
        <stop offset="0" stop-color="#fff6df" stop-opacity="0.9"/>
        <stop offset="1" stop-color="#fff6df" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${size.width}" height="${size.height}" fill="url(#g)"/>
    <rect width="${size.width}" height="${size.height}" fill="url(#r)"/>
    <circle cx="${size.width * 0.29}" cy="${size.height * 0.6}" r="${size.height * 0.19}" fill="#1d2b26" opacity="0.45"/>
    <rect x="${size.width * 0.58}" y="${size.height * 0.26}" width="${size.height * 0.35}" height="${size.height * 0.35}" rx="32" fill="#f6e7c8" opacity="0.55"/>
    <path d="M0 ${size.height * 0.86} L${size.width} ${size.height * 0.65} L${size.width} ${size.height} L0 ${size.height} Z" fill="#111815" opacity="0.28"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

export async function dismissTour(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog", { name: /Welcome to your book/i });
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.getByRole("button", { name: "Skip tour" }).click();
  }
}

export async function createProjectWithPhotos(
  page: Page,
  photoCount = 1,
  options: {
    dismissTour?: boolean;
    size?: { width: number; height: number };
    sizes?: Array<{ width: number; height: number }>;
    pageCount?: number;
    binding?: "layflat" | "hardcover" | "wireo";
    sizeKey?: string;
    template?: string;
    /** Template documents may intentionally keep a draft page-count mismatch while previewing. */
    skipSaveWait?: boolean;
  } = {},
): Promise<string> {
  await page.addInitScript(() => {
    const hide = () => {
      if (document.getElementById("phase5-hide-dev-overlay")) return;
      const style = document.createElement("style");
      style.id = "phase5-hide-dev-overlay";
      style.textContent = "nextjs-portal{display:none !important}";
      document.head.appendChild(style);
    };
    if (document.head) hide();
    else document.addEventListener("DOMContentLoaded", hide, { once: true });
  });
  await page.goto(`/start?template=${options.template ?? "custom-blank-classic"}`);
  if (options.binding) {
    const labels = {
      layflat: "Lay-flat",
      hardcover: "Classic hardcover",
      wireo: "Wire-O",
    } as const;
    await page.getByRole("radio", { name: labels[options.binding], exact: true }).check();
  }
  if (options.sizeKey) {
    const sizeLabels: Record<string, string> = {
      "20x20": "20 × 20 cm",
      "8x10": "8 × 10 in",
      a5: "A5 portrait",
      "15x25": "15 × 25 cm",
      "20x28": "20 × 28 cm",
      "27x27": "27 × 27 cm",
      "28x20": "28 × 20 cm",
      "25x15": "25 × 15 cm",
      "a5-landscape": "A5 landscape",
      "a4-landscape": "A4 landscape",
      "a3-landscape": "A3 landscape",
      a3: "A3 portrait",
      "40x40": "40 × 40 cm",
      "40x30": "40 × 30 cm",
    };
    const label = sizeLabels[options.sizeKey] ?? options.sizeKey;
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await page.getByRole("radio", { name: new RegExp(`^${escaped}\\b`) }).check({ force: true });
  }
  if (options.pageCount) {
    const pages = page.getByLabel("Page count");
    await pages.fill(String(options.pageCount));
    await pages.blur();
  }
  await page.getByRole("button", { name: "Continue to photos" }).click({ timeout: 30_000 });
  await page.waitForURL(/\/projects\/[^/]+\/upload/, { timeout: 30_000 });
  const projectId = page.url().match(/\/projects\/([^/]+)\/upload/)?.[1];
  if (!projectId) throw new Error("Project id missing from upload URL");
  const files = [];
  for (let index = 0; index < photoCount; index += 1) {
    files.push({
      name: `phase5-${index}.jpg`,
      mimeType: "image/jpeg",
      buffer: await gradientPhoto(index, options.sizes?.[index] ?? options.size),
    });
  }
  await page.locator('input[type="file"][multiple]').setInputFiles(files);
  await expect(page.getByText(`${photoCount} of 20 added`).first()).toBeVisible({
    timeout: 90_000,
  });
  await page.goto(`/projects/${projectId}/editor`);
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  if (options.dismissTour !== false) await dismissTour(page);
  if (!options.skipSaveWait) await waitForSaved(page, projectId);
  return projectId;
}

export async function readSnapshot(page: Page, projectId: string): Promise<Snapshot | null> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  }, `luma:editor:${projectId}`);
}

export async function waitForSaved(page: Page, projectId: string): Promise<Snapshot> {
  await expect
    .poll(
      async () => {
        const snapshot = await readSnapshot(page, projectId);
        return Boolean(snapshot && !snapshot.pending);
      },
      { timeout: 25_000 },
    )
    .toBe(true);
  const snapshot = await readSnapshot(page, projectId);
  if (!snapshot) throw new Error(`No local snapshot for ${projectId}`);
  return snapshot;
}

export async function forceSave(
  page: Page,
  projectId: string,
  previousRevision: number,
): Promise<Snapshot> {
  const save = page.getByRole("button", { name: "Save", exact: true });
  if (await save.count()) {
    await save.first().click();
  }
  await expect
    .poll(
      async () => {
        const snapshot = await readSnapshot(page, projectId);
        return Boolean(snapshot && !snapshot.pending && snapshot.revision > previousRevision);
      },
      { timeout: 25_000 },
    )
    .toBe(true);
  return waitForSaved(page, projectId);
}

export async function allPhotoFrames(snapshot: Snapshot) {
  return [snapshot.document.cover, ...snapshot.document.spreads]
    .flatMap((spread) => spread.elements)
    .filter((element) => element.type === "photo-frame");
}

export async function addPhotoToPage(page: Page, index = 0): Promise<void> {
  await page.getByRole("tab", { name: "Images" }).click();
  const photo = page.locator("#editor-panel-images li > button").nth(index);
  await expect(photo).toBeVisible();
  await photo.click();
}

export async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .exclude('[role="application"]')
    .analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
}
