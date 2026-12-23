import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";

import {
  dismissTour,
  expectNoSeriousAxeViolations,
  readSnapshot,
  waitForSaved,
} from "../e2e-phase5/helpers";

const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";

interface ApiPhoto {
  id: string;
  filename: string;
  previewUrl: string | null;
  thumbUrl: string | null;
  width: number;
  height: number;
}

interface ApiProject {
  photos: ApiPhoto[];
}

interface TrimRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function fetchProjectPhotos(page: Page, projectId: string): Promise<ApiPhoto[]> {
  const response = await page.request.get(`${apiURL}/v1/projects/${projectId}`);
  if (!response.ok()) return [];
  const data = (await response.json()) as ApiProject;
  return data.photos;
}

async function sharpPhoto(index: number, width: number, height = width): Promise<Buffer> {
  const hue = (index * 83 + 17) % 360;
  const backgrounds = [
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#050505"/><stop offset="1" stop-color="#fafafa"/></linearGradient>`,
    `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fafafa"/><stop offset="1" stop-color="#050505"/></linearGradient>`,
    `<radialGradient id="bg" cx="0.5" cy="0.5" r="0.7"><stop offset="0" stop-color="#fafafa"/><stop offset="1" stop-color="#050505"/></radialGradient>`,
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fafafa"/><stop offset="0.5" stop-color="#555555"/><stop offset="1" stop-color="#050505"/></linearGradient>`,
  ];
  const tile = 18 + index * 4;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>${backgrounds[index % backgrounds.length]}
      <pattern id="tex" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse">
        <rect width="${tile}" height="${tile}" fill="#000"/>
        <rect width="${tile / 2}" height="${tile / 2}" fill="#fff"/>
        <rect x="${tile / 2}" y="${tile / 2}" width="${tile / 2}" height="${tile / 2}" fill="#fff"/>
      </pattern>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#bg)"/>
    <rect width="${width}" height="${height}" fill="url(#tex)" opacity="0.5"/>
    <circle cx="${width * (0.25 + 0.15 * index)}" cy="${height * (0.3 + 0.1 * index)}" r="${Math.min(width, height) * 0.16}" fill="hsl(${hue},70%,55%)" opacity="0.55"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

async function createReadyProject(
  page: Page,
  sizes: Array<{ width: number; height: number }>,
  pageCount = 20,
): Promise<{ projectId: string; photos: ApiPhoto[] }> {
  await page.addInitScript(() => {
    const hide = () => {
      if (document.getElementById("phase5c-hover-hide-dev-overlay")) return;
      const style = document.createElement("style");
      style.id = "phase5c-hover-hide-dev-overlay";
      style.textContent = "nextjs-portal{display:none !important}";
      document.head.appendChild(style);
    };
    if (document.head) hide();
    else document.addEventListener("DOMContentLoaded", hide, { once: true });
  });
  await page.goto("/start?template=custom-blank-classic");
  await page.getByLabel("Page count").fill(String(pageCount));
  await page.getByLabel("Page count").blur();
  await page.getByRole("button", { name: "Continue to photos" }).click({ timeout: 30_000 });
  await page.waitForURL(/\/projects\/[^/]+\/upload/, { timeout: 30_000 });
  const projectId = page.url().match(/\/projects\/([^/]+)\/upload/)?.[1];
  if (!projectId) throw new Error("Project id missing from upload URL");
  const files = [];
  for (let index = 0; index < sizes.length; index += 1) {
    files.push({
      name: `phase5-${index}.jpg`,
      mimeType: "image/jpeg",
      buffer: await sharpPhoto(index, sizes[index]!.width, sizes[index]!.height),
    });
  }
  await page.locator('input[type="file"][multiple]').setInputFiles(files);
  await expect(page.getByText(`${sizes.length} of 20 added`).first()).toBeVisible({
    timeout: 90_000,
  });
  await expect
    .poll(
      async () => {
        const photos = await fetchProjectPhotos(page, projectId);
        return photos.filter((photo) => photo.previewUrl && photo.thumbUrl).length;
      },
      { timeout: 90_000 },
    )
    .toBe(sizes.length);
  await page.goto(`/projects/${projectId}/editor`);
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await dismissTour(page);
  await waitForSaved(page, projectId);
  const sortSelect = page.locator("#editor-panel-images select").first();
  if ((await sortSelect.count()) > 0) await sortSelect.selectOption("name");
  return { projectId, photos: await fetchProjectPhotos(page, projectId) };
}

function previewTriggers(page: Page) {
  return page.locator("[data-photo-preview-trigger]");
}

function card(page: Page) {
  return page.locator("#photo-hover-preview-card");
}

async function readTrimRect(page: Page): Promise<TrimRect> {
  const raw = await page.locator("[data-trim-rect]").getAttribute("data-trim-rect");
  if (!raw) throw new Error("Canvas trim rect missing");
  return JSON.parse(raw) as TrimRect;
}

async function dragCanvas(page: Page, dx: number, dy: number) {
  const container = page.locator("[data-trim-rect]");
  const box = await container.boundingBox();
  if (!box) throw new Error("Canvas box missing");
  const startX = box.x + box.width * 0.55;
  const startY = box.y + box.height * 0.62;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx / 2, startY + dy / 2, { steps: 3 });
  await page.mouse.move(startX + dx, startY + dy, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(25);
}

type CdpSession = Awaited<ReturnType<BrowserContext["newCDPSession"]>>;

async function touchDrag(
  cdp: CdpSession,
  start: { x: number; y: number },
  end: { x: number; y: number },
) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: start.x, y: start.y, id: 1 }],
  });
  for (let step = 1; step <= 4; step += 1) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: start.x + ((end.x - start.x) * step) / 4,
          y: start.y + ((end.y - start.y) * step) / 4,
          id: 1,
        },
      ],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test.describe("desktop hover preview and pan tool", () => {
  test("preview states, placement, accessibility, retry and pan behaviour", async ({ page }) => {
    test.setTimeout(240_000);
    const { projectId, photos } = await createReadyProject(
      page,
      [
        { width: 4000, height: 4000 },
        { width: 1800, height: 1800 },
        { width: 2000, height: 1300 },
        { width: 800, height: 800 },
      ],
      60,
    );
    const snapshotBefore = await waitForSaved(page, projectId);
    const photo0 = photos.find((photo) => photo.filename === "phase5-0.jpg");
    const photo1 = photos.find((photo) => photo.filename === "phase5-1.jpg");
    if (!photo0 || !photo1) throw new Error("Uploaded photo metadata missing");
    const sizeLabel = snapshotBefore.document.product.sizeLabel ?? "20 × 20 cm";
    const initialUsage = [snapshotBefore.document.cover, ...snapshotBefore.document.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "photo-frame" && element.photoId === photo0.id).length;
    const triggers = previewTriggers(page);
    const preview = card(page);
    await expect(triggers).toHaveCount(4);
    await expect(preview).toBeHidden();

    await page.screenshot({ path: "docs/screenshots/hover-and-pan/pan-before-1280.png" });

    // Hover delay, filename, largest preview derivative, quality, metadata and placement.
    await triggers.nth(0).hover();
    await expect(preview).toBeVisible({ timeout: 4_000 });
    await expect(preview).toContainText("phase5-0.jpg");
    await expect(preview).toContainText("Outstanding");
    await expect(preview).toContainText("4000 × 4000 px");
    await expect(preview).not.toContainText(/gps|latitude|longitude/i);
    const previewImage = preview.locator('img[alt^="Photo preview:"]');
    await expect(previewImage).toHaveAttribute("src", /preview\.webp/);
    await expect(previewImage).toHaveClass(/opacity-100/);
    const cardBox = await preview.boundingBox();
    const panelBox = await page.locator("#editor-panel-images").boundingBox();
    expect(cardBox && panelBox).toBeTruthy();
    if (!cardBox || !panelBox) throw new Error("Preview placement boxes missing");
    expect(cardBox.x).toBeGreaterThanOrEqual(panelBox.x + panelBox.width - 0.5);
    expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(1280 - 11.5);
    expect(cardBox.y).toBeGreaterThanOrEqual(11.5);
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(900 - 11.5);
    expect(cardBox.width).toBeGreaterThanOrEqual(220);
    await page.screenshot({ path: "docs/screenshots/hover-and-pan/preview-1280.png" });

    // Moving between thumbnails updates the existing card without re-opening it.
    await triggers.nth(1).hover();
    await expect(preview).toContainText("phase5-1.jpg", { timeout: 400 });
    await expect(preview).toContainText("Good");
    await expect(preview).toBeVisible();
    await triggers.nth(2).hover();
    await expect(preview).toContainText("phase5-2.jpg", { timeout: 400 });
    const fairBadge = preview.locator('[aria-label^="Fair:"]');
    await expect(fairBadge).toBeVisible();
    await expect(fairBadge).toHaveAttribute("title", new RegExp(`resolution.*${sizeLabel}`, "i"));
    await triggers.nth(3).hover();
    await expect(preview).toContainText("phase5-3.jpg", { timeout: 400 });
    const lowBadge = preview.locator('[aria-label^="Low:"]');
    await expect(lowBadge).toBeVisible();
    await expect(lowBadge).toHaveAttribute("title", `Low resolution for ${sizeLabel}`);

    // Sweeping quickly across the tray does not fire preview requests for every card.
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();
    const requested: string[] = [];
    await page.route(/preview\.webp/, async (route) => {
      requested.push(route.request().url());
      await route.continue();
    });
    for (let index = 0; index < 4; index += 1) {
      await triggers.nth(index).hover();
    }
    await page.waitForTimeout(80);
    await expect(preview).toBeHidden();
    expect(requested.length).toBe(0);
    await page.unroute(/preview\.webp/);

    // Drag start, scroll, dialog and panel close all hide immediately.
    await triggers.nth(0).hover();
    await expect(preview).toBeVisible();
    await page.evaluate(() => {
      const trigger = document.querySelector("[data-photo-preview-trigger]");
      if (!trigger) throw new Error("trigger missing");
      trigger.dispatchEvent(
        new DragEvent("dragstart", {
          bubbles: true,
          cancelable: true,
          dataTransfer: new DataTransfer(),
        }),
      );
    });
    await expect(preview).toBeHidden();

    await page.mouse.move(20, 20);
    await triggers.nth(0).hover();
    await expect(preview).toBeVisible();
    await page
      .locator("#editor-panel-images .overflow-y-auto")
      .first()
      .evaluate((element) => element.dispatchEvent(new Event("scroll")));
    await expect(preview).toBeHidden();

    // Keyboard focus shows the same preview and connects it with aria-describedby.
    await triggers.nth(0).focus();
    const describedBy = await triggers.nth(0).getAttribute("aria-describedby");
    expect(describedBy).toBe("photo-hover-preview-card");
    await expect(preview).toBeVisible();
    await expect(preview).toContainText("phase5-0.jpg");
    await expect(preview).toContainText("Outstanding");
    await expectNoSeriousAxeViolations(page);
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    await expect(triggers.nth(0)).not.toHaveAttribute("aria-describedby", /.+/);

    // Opening a dialog suppresses the preview.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await triggers.nth(0).focus();
    await expect(preview).toBeVisible();
    await page
      .getByRole("button", { name: "Change book size" })
      .evaluate((element: HTMLButtonElement) => element.click());
    await expect(page.getByRole("dialog", { name: "Change book size" })).toBeVisible();
    await expect(preview).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Change book size" })).toBeHidden();

    // Closing the Images panel by switching tabs unmounts and hides the preview.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await triggers.nth(0).focus();
    await expect(preview).toBeVisible();
    await page.getByRole("tab", { name: "Layouts" }).click();
    await expect(preview).toBeHidden();
    await page.getByRole("tab", { name: "Images" }).click();
    await expect(triggers).toHaveCount(4);

    // Clicking a thumbnail still adds the photo, and the card reflects its usage.
    await triggers.nth(0).click();
    await expect
      .poll(async () => (await readSnapshot(page, projectId))?.revision ?? 0)
      .toBeGreaterThan(snapshotBefore.revision);
    await waitForSaved(page, projectId);
    await page.mouse.move(20, 20);
    await triggers.nth(0).hover();
    await expect(preview).toBeVisible();
    await expect(preview).toContainText(`Used ${initialUsage + 1} times`);
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();

    // Viewport clamps: bottom edge at a short desktop height, and top/bottom on a tiny one.
    await page.setViewportSize({ width: 1280, height: 460 });
    await triggers.nth(3).scrollIntoViewIfNeeded();
    await triggers.nth(3).hover();
    await expect(preview).toBeVisible();
    const clampedBottom = await preview.boundingBox();
    expect(clampedBottom).toBeTruthy();
    if (clampedBottom) {
      expect(clampedBottom.y).toBeGreaterThanOrEqual(11.5);
      expect(clampedBottom.y + clampedBottom.height).toBeLessThanOrEqual(460 - 11.5);
    }
    await page.screenshot({ path: "docs/screenshots/hover-and-pan/preview-clamped-1280.png" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();

    // Expired signed URL: fail once, refresh through the project API, recover automatically.
    await page.route(/preview\.webp/, async (route) => {
      const url = route.request().url();
      if (url.includes(`${photo0.id}/preview.webp`)) {
        await new Promise((resolve) => setTimeout(resolve, 1100));
        await route.abort().catch(() => undefined);
        return;
      }
      await route.continue().catch(() => undefined);
    });
    await triggers.nth(0).hover();
    await expect(preview).toBeVisible();
    await expect(previewImage).toHaveClass(/opacity-100/, { timeout: 15_000 });
    const refreshedSrc = await previewImage.getAttribute("src");
    expect(refreshedSrc).toContain(`${photo0.id}/preview.webp`);
    expect(refreshedSrc).not.toBe(photo0.previewUrl);
    await page.waitForTimeout(100);
    await page.unroute(/preview\.webp/);

    // Manual retry after the one automatic refresh also failed. Reload first so
    // the in-memory preview cache starts empty and exercises the network failure.
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();
    await page.reload();
    await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
    await dismissTour(page);
    await waitForSaved(page, projectId);
    await expect(triggers).toHaveCount(4);
    let failPhotoOne = true;
    await page.route(/preview\.webp/, async (route) => {
      if (failPhotoOne && route.request().url().includes(`${photo1.id}/preview.webp`)) {
        await new Promise((resolve) => setTimeout(resolve, 1100));
        await route.abort().catch(() => undefined);
        return;
      }
      await route.continue().catch(() => undefined);
    });
    await triggers.nth(1).hover();
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("button", { name: "Retry preview" })).toBeVisible({
      timeout: 15_000,
    });
    failPhotoOne = false;
    await preview.getByRole("button", { name: "Retry preview" }).click();
    await expect(preview.locator('img[alt^="Photo preview:"]')).toHaveClass(/opacity-100/, {
      timeout: 10_000,
    });
    await page.unroute(/preview\.webp/);
    await page.waitForTimeout(120);
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();

    // Pan tool toggle, cursor, panning in all four directions, no document mutation.
    const container = page.locator("[data-trim-rect]");
    const panButtons = page.getByRole("button", { name: "Pan (H)" });
    await expect(panButtons.first()).toBeVisible();
    await panButtons.last().click();
    await expect(panButtons.first()).toHaveAttribute("aria-pressed", "true");
    await expect(panButtons.last()).toHaveAttribute("aria-pressed", "true");
    await expect(container).toHaveCSS("cursor", "grab");
    const beforePan = await readTrimRect(page);
    const snapshotBeforePan = await readSnapshot(page, projectId);
    if (!snapshotBeforePan) throw new Error("snapshot missing before pan");
    const undoBeforePan = await page.getByRole("button", { name: /^Undo/ }).isEnabled();

    const box = await container.boundingBox();
    if (!box) throw new Error("canvas box missing");
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.62);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.55 + 30, box.y + box.height * 0.62 + 20, {
      steps: 3,
    });
    await expect(container).toHaveCSS("cursor", "grabbing");
    await page.mouse.move(box.x + box.width * 0.55 + 110, box.y + box.height * 0.62 + 70, {
      steps: 4,
    });
    await page.mouse.up();
    await expect(container).toHaveCSS("cursor", "grab");
    const rightDown = await readTrimRect(page);
    expect(rightDown.x).toBeGreaterThan(beforePan.x + 60);
    expect(rightDown.y).toBeGreaterThan(beforePan.y + 30);

    await dragCanvas(page, -160, 0);
    const left = await readTrimRect(page);
    expect(left.x).toBeLessThan(rightDown.x - 80);
    await dragCanvas(page, 0, -150);
    const up = await readTrimRect(page);
    expect(up.y).toBeLessThan(left.y - 50);
    await dragCanvas(page, 0, 110);
    const down = await readTrimRect(page);
    expect(down.y).toBeGreaterThan(up.y + 30);
    await dragCanvas(page, 160, 0);
    const right = await readTrimRect(page);
    expect(right.x).toBeGreaterThan(left.x + 80);

    // No selection or element move, no undo entries, no autosave.
    const snapshotAfterPan = await readSnapshot(page, projectId);
    expect(snapshotAfterPan?.revision).toBe(snapshotBeforePan.revision);
    expect(snapshotAfterPan?.pending).toBe(false);
    expect(snapshotAfterPan?.document).toEqual(snapshotBeforePan.document);
    expect(await page.getByRole("button", { name: /^Undo/ }).isEnabled()).toBe(undoBeforePan);

    // H toggles; Escape exits; choosing another tool exits.
    await page.keyboard.press("h");
    await expect(panButtons.first()).toHaveAttribute("aria-pressed", "false");
    await expect(container).not.toHaveCSS("cursor", "grab");
    await page.keyboard.press("h");
    await expect(panButtons.first()).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(panButtons.first()).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("h");
    await page.getByRole("button", { name: "Open photo tray" }).click();
    await expect(panButtons.first()).toHaveAttribute("aria-pressed", "false");

    // Holding Space temporarily pans and returns to the previous state on release.
    const panStateBeforeSpace = await panButtons.first().getAttribute("aria-pressed");
    await page.keyboard.down("Space");
    await expect(container).toHaveCSS("cursor", "grab");
    const spaceBefore = await readTrimRect(page);
    await dragCanvas(page, 70, 40);
    const spaceAfter = await readTrimRect(page);
    expect(spaceAfter.x).toBeGreaterThan(spaceBefore.x + 30);
    await page.keyboard.up("Space");
    await expect(container).not.toHaveCSS("cursor", "grab");
    await expect(panButtons.first()).toHaveAttribute(
      "aria-pressed",
      panStateBeforeSpace ?? "false",
    );

    // Fit to screen resets zoom and pan.
    await page.keyboard.press("0");
    const fitted = await readTrimRect(page);
    expect(Math.abs(fitted.x - beforePan.x)).toBeLessThan(1.5);
    expect(Math.abs(fitted.y - beforePan.y)).toBeLessThan(1.5);
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(page.getByRole("button", { name: /110% — Fit to screen/ })).toBeVisible();
    await page.getByRole("button", { name: /% — Fit to screen/ }).click();
    const fittedAgain = await readTrimRect(page);
    expect(Math.abs(fittedAgain.x - beforePan.x)).toBeLessThan(1.5);
    expect(Math.abs(fittedAgain.y - beforePan.y)).toBeLessThan(1.5);

    // Zoom keeps the content point under the cursor fixed.
    const zoomPoint = { x: box.x + box.width * 0.64, y: box.y + box.height * 0.55 };
    const fractionBefore = {
      x: (zoomPoint.x - box.x - fittedAgain.x) / fittedAgain.w,
      y: (zoomPoint.y - box.y - fittedAgain.y) / fittedAgain.h,
    };
    await page.mouse.move(zoomPoint.x, zoomPoint.y);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -180);
    await page.keyboard.up("Control");
    await expect
      .poll(async () => (await readTrimRect(page)).w)
      .toBeGreaterThan(fittedAgain.w * 1.15);
    const zoomed = await readTrimRect(page);
    const fractionAfter = {
      x: (zoomPoint.x - box.x - zoomed.x) / zoomed.w,
      y: (zoomPoint.y - box.y - zoomed.y) / zoomed.h,
    };
    expect(Math.abs(fractionAfter.x - fractionBefore.x)).toBeLessThan(0.015);
    expect(Math.abs(fractionAfter.y - fractionBefore.y)).toBeLessThan(0.015);
    await page.keyboard.press("0");
    await expect.poll(async () => (await readTrimRect(page)).w).toBeCloseTo(fittedAgain.w, 0);

    // Clamping keeps at least part of the page on screen when dragged past the edges.
    await panButtons.last().click();
    await expect(panButtons.last()).toHaveAttribute("aria-pressed", "true");
    for (let step = 0; step < 8; step += 1) {
      await dragCanvas(page, 300, 0);
      await dragCanvas(page, 0, 250);
    }
    const clampedMax = await readTrimRect(page);
    // Positive pan clamps when the page's left/top edge reaches the viewport margin.
    expect(clampedMax.x).toBeGreaterThan(box.width - 100);
    expect(clampedMax.x).toBeLessThan(box.width - 20);
    expect(clampedMax.y).toBeGreaterThan(box.height - 100);
    expect(clampedMax.y).toBeLessThan(box.height - 20);
    for (let step = 0; step < 8; step += 1) {
      await dragCanvas(page, -300, 0);
      await dragCanvas(page, 0, -250);
    }
    const clampedMin = await readTrimRect(page);
    // Negative pan clamps when the page's right/bottom edge reaches the margin.
    expect(clampedMin.x + clampedMin.w).toBeGreaterThan(20);
    expect(clampedMin.x + clampedMin.w).toBeLessThan(100);
    expect(clampedMin.y + clampedMin.h).toBeGreaterThan(20);
    expect(clampedMin.y + clampedMin.h).toBeLessThan(100);

    // Overview grid pans with the same hand tool and does not open cards.
    await page.keyboard.press("0");
    await dragCanvas(page, 90, 60);
    await page.keyboard.press("h");
    await expect(panButtons.first()).toHaveAttribute("aria-pressed", "false");
    await page.screenshot({ path: "docs/screenshots/hover-and-pan/pan-after-1280.png" });
    await page.getByRole("button", { name: "Overview" }).click();
    const overview = page.getByRole("dialog", { name: "All pages" });
    await expect(overview).toBeVisible();
    await overview.getByRole("button", { name: "Pan (H)" }).click();
    await expect(overview.getByRole("button", { name: "Pan (H)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const grid = overview.locator('[role="grid"]');
    await expect(grid).toHaveCSS("cursor", "grab");
    const gridBox = await grid.boundingBox();
    if (!gridBox) throw new Error("overview grid missing");
    const scrollBefore = await grid.evaluate((element) => element.scrollTop);
    await page.mouse.move(gridBox.x + gridBox.width / 2, gridBox.y + gridBox.height * 0.75);
    await page.mouse.down();
    await page.mouse.move(gridBox.x + gridBox.width / 2, gridBox.y + gridBox.height * 0.2, {
      steps: 5,
    });
    await page.mouse.up();
    await expect
      .poll(() => grid.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(scrollBefore);
    await expect(overview).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await overview.getByRole("button", { name: "Back to editor" }).click();
    await expect(overview).toBeHidden();

    // Quality is recomputed against the new book size after a size change.
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();
    await triggers.nth(2).hover();
    await expect(preview).toContainText("phase5-2.jpg");
    await expect(preview.locator('[aria-label^="Fair:"]')).toBeVisible();
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();
    await page.getByRole("button", { name: /Change book size/ }).click();
    const sizeDialog = page.getByRole("dialog", { name: "Change book size" });
    await expect(sizeDialog).toBeVisible();
    await sizeDialog.getByRole("radio", { name: /A5 landscape/ }).check();
    await expect(sizeDialog.getByText(/Template variant|Geometric adaptation/)).toBeVisible({
      timeout: 45_000,
    });
    await sizeDialog.getByRole("button", { name: "Apply size change" }).click();
    await expect(sizeDialog).toBeHidden({ timeout: 45_000 });
    await expect
      .poll(async () => (await readSnapshot(page, projectId))?.document.product.size)
      .toBe("a5-landscape");
    await waitForSaved(page, projectId);
    await triggers.nth(2).hover();
    await expect(preview).toBeVisible();
    await expect(preview).toContainText("phase5-2.jpg");
    await expect(preview.locator('[aria-label="Good"]')).toBeVisible();
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();
  });

  test("keeps preview sweeps smooth and coalesces requests with 220 photos", async ({ page }) => {
    test.setTimeout(240_000);
    const { projectId, photos } = await createReadyProject(page, [{ width: 1200, height: 1200 }]);
    const original = photos[0];
    if (!original) throw new Error("uploaded photo missing");
    const client = new Client({
      connectionString:
        process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma",
    });
    await client.connect();
    try {
      await client.query(
        `WITH inserted AS (
           INSERT INTO photos (
             project_id, original_bucket, original_key, original_filename,
             original_size_bytes, declared_mime_type, detected_mime_type, state,
             width, height, captured_at, exif, blur_score, exposure,
             dominant_colors, dpi, warnings, face_boxes, processed_at
           )
           SELECT
             project_id, original_bucket, original_key || '-perf-' || g,
             'phase5-perf-' || lpad(g::text, 3, '0') || '.jpg',
             original_size_bytes, declared_mime_type, detected_mime_type, state,
             width, height, captured_at, exif, blur_score, exposure,
             dominant_colors, dpi, warnings, face_boxes, processed_at
           FROM photos CROSS JOIN generate_series(1, 220) AS g
           WHERE photos.id = $1
           RETURNING id
         )
         INSERT INTO photo_derivatives (
           photo_id, kind, bucket, object_key, mime_type, width, height, size_bytes
         )
         SELECT inserted.id, d.kind, d.bucket, d.object_key, d.mime_type, d.width, d.height, d.size_bytes
         FROM inserted CROSS JOIN photo_derivatives d
         WHERE d.photo_id = $1`,
        [original.id],
      );
    } finally {
      await client.end();
    }

    await page.reload();
    await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
    await dismissTour(page);
    await waitForSaved(page, projectId);
    const triggers = previewTriggers(page);
    await expect(triggers).toHaveCount(221, { timeout: 60_000 });
    const preview = card(page);
    await triggers.first().hover();
    await expect(preview).toBeVisible({ timeout: 4_000 });
    await expect(preview.locator('img[alt^="Photo preview:"]')).toHaveClass(/opacity-100/, {
      timeout: 10_000,
    });
    const requested: string[] = [];
    await page.route(/preview\.webp/, async (route) => {
      requested.push(route.request().url());
      await route.continue();
    });

    const sweepStart = Date.now();
    const result = await page.evaluate(async () => {
      const nodes = Array.from(
        document.querySelectorAll<HTMLElement>("[data-photo-preview-trigger]"),
      );
      const frames: number[] = [];
      const visible = nodes.slice(0, 4);
      const hover = (node: Element) =>
        node.dispatchEvent(
          new PointerEvent("pointerover", {
            bubbles: true,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            relatedTarget: null,
          }),
        );
      // Warm up React's render/commit path before measuring sustained switches.
      for (let step = 0; step < 30; step += 1) {
        const node = visible[step % visible.length];
        if (!node) throw new Error("missing visible thumbnail");
        hover(node);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      let last = performance.now();
      for (let step = 0; step < 360; step += 1) {
        const node = visible[step % visible.length];
        if (!node) throw new Error("missing visible thumbnail");
        hover(node);
        await new Promise<void>((resolve) =>
          requestAnimationFrame((now) => {
            frames.push(now - last);
            last = now;
            resolve();
          }),
        );
      }
      const lastName =
        visible.at(-1)?.querySelector(".sr-only")?.textContent ?? "phase5-perf-003.jpg";
      return { count: nodes.length, frames, lastName };
    });
    const sweepMs = Date.now() - sweepStart;
    const requestsAfterSweep = requested.length;
    const intervals = result.frames;
    const sorted = [...intervals].sort((left, right) => left - right);
    const p90 = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const avg = intervals.reduce((sum, value) => sum + value, 0) / Math.max(1, intervals.length);
    const sweepFps = 1000 / Math.max(1, avg);
    console.warn(
      `PHASE5C_PHOTO_SWEEP photos=${result.count} switches=${intervals.length} sweepMs=${sweepMs} avg=${avg.toFixed(1)}ms p90=${p90.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${Math.max(...intervals).toFixed(1)}ms fps=${sweepFps.toFixed(1)} slow=${intervals.filter((value) => value > 20).length} requestsDuring=${requestsAfterSweep} requestsAfterSettle=${requested.length}`,
    );
    expect(result.count).toBe(221);
    expect(p90).toBeLessThan(20);
    expect(sweepFps).toBeGreaterThan(55);
    await expect(preview).toContainText(result.lastName);
    expect(requestsAfterSweep).toBe(0);
    await page.waitForTimeout(150);
    expect(requested.length).toBeLessThanOrEqual(2);
    await page.unroute(/preview\.webp/);
    await page.mouse.move(20, 20);
    await expect(preview).toBeHidden();
  });

  test.describe("tablet touch", () => {
    test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

    test("tablet hover placement, touch pan, empty-canvas pan and pinch zoom", async ({
      page,
      context,
    }) => {
      test.setTimeout(240_000);
      const { projectId } = await createReadyProject(page, [
        { width: 4000, height: 4000 },
        { width: 1800, height: 1800 },
      ]);
      const triggers = previewTriggers(page);
      const preview = card(page);
      await expect(triggers).toHaveCount(2);
      await page.screenshot({ path: "docs/screenshots/hover-and-pan/pan-before-768.png" });

      await triggers.nth(0).hover();
      await expect(preview).toBeVisible({ timeout: 4_000 });
      await expect(preview).toContainText("phase5-0.jpg");
      await expect(preview).toContainText("Outstanding");
      const cardBox = await preview.boundingBox();
      const panelBox = await page.locator("#editor-panel-images").boundingBox();
      expect(cardBox && panelBox).toBeTruthy();
      if (cardBox && panelBox) {
        expect(cardBox.x).toBeGreaterThanOrEqual(panelBox.x + panelBox.width - 0.5);
        expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(768 - 11.5);
        expect(cardBox.y).toBeGreaterThanOrEqual(11.5);
        expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(1024 - 11.5);
      }
      await page.screenshot({ path: "docs/screenshots/hover-and-pan/preview-768.png" });
      await page.keyboard.press("Escape");
      await expect(preview).toBeHidden();

      const container = page.locator("[data-trim-rect]");
      const panButton = page.getByRole("button", { name: "Pan (H)" }).first();
      const fit = await readTrimRect(page);
      const snapshotBefore = await waitForSaved(page, projectId);
      if (!snapshotBefore) throw new Error("tablet snapshot missing");
      const box = await container.boundingBox();
      if (!box) throw new Error("tablet canvas missing");
      const cdp = await context.newCDPSession(page);

      // Pan with the hand tool active over the page content; no selection/move/dirty state.
      await page.keyboard.press("h");
      await expect(panButton).toHaveAttribute("aria-pressed", "true");
      await expect(container).toHaveCSS("cursor", "grab");
      const center = { x: box.x + box.width * 0.58, y: box.y + box.height * 0.56 };
      await touchDrag(cdp, center, { x: center.x + 92, y: center.y + 64 });
      await expect.poll(async () => (await readTrimRect(page)).x).toBeGreaterThan(fit.x + 55);
      const pannedActive = await readTrimRect(page);
      expect(pannedActive.y).toBeGreaterThan(fit.y + 35);
      const snapshotAfterTouchPan = await readSnapshot(page, projectId);
      expect(snapshotAfterTouchPan?.revision).toBe(snapshotBefore.revision);
      expect(snapshotAfterTouchPan?.document).toEqual(snapshotBefore.document);
      await page.screenshot({ path: "docs/screenshots/hover-and-pan/pan-after-768.png" });

      // With the hand tool off, a one-finger drag that starts on empty canvas still pans.
      await page.keyboard.press("h");
      await expect(panButton).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("0");
      await expect.poll(async () => Math.abs((await readTrimRect(page)).x - fit.x)).toBeLessThan(2);
      const emptyStart = { x: box.x + 18, y: box.y + 18 };
      await touchDrag(cdp, emptyStart, { x: emptyStart.x + 70, y: emptyStart.y + 46 });
      await expect.poll(async () => (await readTrimRect(page)).x).toBeGreaterThan(fit.x + 40);
      expect((await readTrimRect(page)).y).toBeGreaterThan(fit.y + 25);
      expect((await readSnapshot(page, projectId))?.revision).toBe(snapshotBefore.revision);

      // Two-finger pinch zooms around the midpoint while also panning with the gesture.
      await page.keyboard.press("0");
      await expect.poll(async () => Math.abs((await readTrimRect(page)).w - fit.w)).toBeLessThan(2);
      const pinchCenter = { x: box.x + box.width * 0.52, y: box.y + box.height * 0.5 };
      const firstStart = { x: pinchCenter.x - 45, y: pinchCenter.y, id: 1 };
      const secondStart = { x: pinchCenter.x + 45, y: pinchCenter.y, id: 2 };
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [firstStart, secondStart],
      });
      for (let step = 1; step <= 4; step += 1) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            {
              x: pinchCenter.x - 45 - step * 12,
              y: pinchCenter.y + step * 40,
              id: 1,
            },
            {
              x: pinchCenter.x + 45 + step * 14,
              y: pinchCenter.y + step * 40,
              id: 2,
            },
          ],
        });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(async () => (await readTrimRect(page)).w).toBeGreaterThan(fit.w * 1.4);
      const pinched = await readTrimRect(page);
      expect(pinched.y).toBeGreaterThan(fit.y + 20);
      expect((await readSnapshot(page, projectId))?.revision).toBe(snapshotBefore.revision);
      await expectNoSeriousAxeViolations(page);
    });
  });

  test.describe("phone touch", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("phone long-press overlay, unchanged tap, hand toggle and screen-reader axe", async ({
      page,
      context,
    }) => {
      test.setTimeout(240_000);
      const { projectId } = await createReadyProject(page, [{ width: 4000, height: 4000 }]);
      const snapshotBefore = await waitForSaved(page, projectId);
      await page.screenshot({ path: "docs/screenshots/hover-and-pan/pan-before-390.png" });

      await page.getByRole("tab", { name: "Images" }).tap();
      const imagesSheet = page.getByRole("dialog", { name: "Images" });
      await expect(imagesSheet).toBeVisible();
      const trigger = imagesSheet.locator("[data-photo-preview-trigger]").first();
      await expect(trigger).toContainText("phase5-0.jpg");
      const triggerBox = await trigger.boundingBox();
      if (!triggerBox) throw new Error("phone thumbnail missing");
      const cdp = await context.newCDPSession(page);
      const touchX = triggerBox.x + triggerBox.width / 2;
      const touchY = triggerBox.y + triggerBox.height / 2;
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: touchX, y: touchY, id: 1 }],
      });
      await page.waitForTimeout(460);
      const overlay = page.locator("#photo-hover-preview-overlay");
      await expect(overlay).toBeVisible({ timeout: 2_000 });
      const mobilePreview = overlay.getByRole("dialog", {
        name: "Photo preview: phase5-0.jpg",
      });
      await expect(mobilePreview).toBeVisible();
      await expect(mobilePreview).toContainText("phase5-0.jpg");
      await expect(mobilePreview).toContainText("Outstanding");
      await expect(mobilePreview).toContainText("4000 × 4000 px");
      await expect(mobilePreview).not.toContainText(/gps|latitude|longitude/i);
      await expect(mobilePreview.locator('img[alt^="Photo preview:"]')).toHaveClass(/opacity-100/, {
        timeout: 10_000,
      });
      const overlayBox = await mobilePreview.boundingBox();
      expect(overlayBox).toBeTruthy();
      if (overlayBox) {
        expect(overlayBox.width).toBeGreaterThanOrEqual(380);
        expect(overlayBox.y + overlayBox.height).toBeLessThanOrEqual(844);
        expect(overlayBox.y + overlayBox.height).toBeGreaterThan(500);
      }
      await page.screenshot({ path: "docs/screenshots/hover-and-pan/phone-long-press-390.png" });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(overlay).toBeVisible();
      await expectNoSeriousAxeViolations(page);
      await mobilePreview.getByRole("button", { name: "Close", exact: true }).tap();
      await expect(overlay).toBeHidden();

      // A normal tap after the long press still adds the photo (unchanged tap behaviour).
      await trigger.tap();
      await expect
        .poll(async () => (await readSnapshot(page, projectId))?.revision ?? 0)
        .toBeGreaterThan(snapshotBefore?.revision ?? 0);
      await expect(overlay).toBeHidden();
      await waitForSaved(page, projectId);
      await imagesSheet.getByRole("button", { name: "Close", exact: true }).tap();
      await expect(imagesSheet).toBeHidden();

      // Phone hand toggle pans over page content with touch and never edits the document.
      const snapshotAfterAdd = await waitForSaved(page, projectId);
      if (!snapshotAfterAdd) throw new Error("phone snapshot missing");
      const container = page.locator("[data-trim-rect]");
      const beforePan = await readTrimRect(page);
      const panButton = page.getByRole("button", { name: "Pan (H)" });
      await expect(panButton).toBeVisible();
      await panButton.tap();
      await expect(panButton).toHaveAttribute("aria-pressed", "true");
      await expect(container).toHaveCSS("cursor", "grab");
      const box = await container.boundingBox();
      if (!box) throw new Error("phone canvas missing");
      const start = { x: box.x + box.width * 0.52, y: box.y + box.height * 0.55 };
      await touchDrag(cdp, start, { x: start.x + 64, y: start.y + 52 });
      await expect.poll(async () => (await readTrimRect(page)).x).toBeGreaterThan(beforePan.x + 35);
      const panned = await readTrimRect(page);
      expect(panned.y).toBeGreaterThan(beforePan.y + 25);
      const snapshotAfterPan = await readSnapshot(page, projectId);
      expect(snapshotAfterPan?.revision).toBe(snapshotAfterAdd.revision);
      expect(snapshotAfterPan?.document).toEqual(snapshotAfterAdd.document);
      await page.screenshot({ path: "docs/screenshots/hover-and-pan/phone-pan-after-390.png" });
      await expectNoSeriousAxeViolations(page);
    });
  });
});
