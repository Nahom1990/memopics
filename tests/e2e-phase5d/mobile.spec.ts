import { expect, test, type Page } from "@playwright/test";

import { createProjectWithPhotos } from "../e2e-phase5/helpers";

import {
  openViewer,
  setViewerHook,
  stageCenter,
  viewerMetrics,
  waitForCanvasPaint,
  waitForTransitionDone,
  waitForViewerState,
} from "./helpers";

async function touchDrag(
  page: Page,
  points: Array<{ x: number; y: number }>,
  durationMs = 160,
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const first = points[0]!;
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: first.x, y: first.y, id: 1 }],
  });
  const steps = 10;
  for (let step = 1; step <= steps; step += 1) {
    const point =
      points[Math.min(points.length - 1, Math.floor((step / steps) * (points.length - 1)))]!;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: point.x, y: point.y, id: 1 }],
    });
    await page.waitForTimeout(durationMs / steps);
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

async function swipeHorizontal(
  page: Page,
  fromRatio: number,
  toRatio: number,
  durationMs = 160,
): Promise<void> {
  const stage = await stageCenter(page);
  const startX = stage.x + stage.width * (fromRatio - 0.5);
  const endX = stage.x + stage.width * (toRatio - 0.5);
  const points = Array.from({ length: 11 }, (_, index) => ({
    x: startX + ((endX - startX) * index) / 10,
    y: stage.y,
  }));
  await touchDrag(page, points, durationMs);
}

async function pinch(page: Page, startRadius: number, endRadius: number): Promise<void> {
  const stage = await stageCenter(page);
  const session = await page.context().newCDPSession(page);
  const y = stage.y;
  const point = (radius: number) => [
    { x: stage.x - radius, y, id: 1 },
    { x: stage.x + radius, y, id: 2 },
  ];
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: point(startRadius),
  });
  const steps = 8;
  for (let step = 1; step <= steps; step += 1) {
    const radius = startRadius + ((endRadius - startRadius) * step) / steps;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(radius),
    });
    await page.waitForTimeout(25);
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

test.describe("shared book viewer · 390px touch", () => {
  test("supports one-time rotate hint, touch swipes, cover/back drag, jump and zoom/pan", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    expect(page.viewportSize()).toEqual({ width: 390, height: 844 });
    await createProjectWithPhotos(page, 1, { pageCount: 12, binding: "hardcover" });
    await setViewerHook(page, { instant: true });
    let dialog = await openViewer(page);
    await waitForCanvasPaint(dialog);
    await expect(
      dialog.getByText("Turn your phone sideways to see the whole spread."),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Dismiss hint" }).tap();
    await expect(
      dialog.getByText("Turn your phone sideways to see the whole spread."),
    ).toBeHidden();

    // Swipe left to open/advance, swipe right to reverse.
    await swipeHorizontal(page, 0.82, 0.22, 150);
    await waitForViewerState(page, "spread-0");
    await swipeHorizontal(page, 0.18, 0.82, 150);
    await waitForViewerState(page, "front");

    // Small slow drag snaps back; 35%+ drag advances even slowly.
    await swipeHorizontal(page, 0.57, 0.47, 700);
    await waitForViewerState(page, "front");
    await swipeHorizontal(page, 0.78, 0.28, 500);
    await waitForViewerState(page, "spread-0");

    // Cover drag works in both directions; back cover drag returns to last spread.
    await swipeHorizontal(page, 0.18, 0.78, 500);
    await waitForViewerState(page, "front");
    await swipeHorizontal(page, 0.78, 0.18, 150);
    await waitForViewerState(page, "spread-0");

    // Touch page-jump popover.
    await page.waitForTimeout(300);
    await dialog.getByRole("button", { name: /Choose a page, currently/ }).tap();
    const popover = page.locator("[data-book-viewer-popover]");
    await expect(popover).toBeVisible();
    await expect(popover.locator("[data-jump-entry]")).toHaveCount(
      (await viewerMetrics(page)).totalStates,
    );
    await popover.getByRole("button", { name: /^Back cover\b/ }).tap();
    await expect(popover).toBeHidden();
    await waitForViewerState(page, "back");
    await swipeHorizontal(page, 0.2, 0.8, 150);
    await waitForViewerState(page, "spread-11");
    await expect(dialog.locator("[data-page-face]")).toHaveCount(2);

    // Double-tap zoom and pan without changing page.
    await page.keyboard.press("Home");
    await waitForViewerState(page, "front");
    const stage = await stageCenter(page);
    await page.touchscreen.tap(stage.x, stage.y);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(stage.x, stage.y);
    const zoomLayer = dialog.locator("[data-zoom-layer]");
    await expect
      .poll(async () => Number(await zoomLayer.getAttribute("data-zoom")))
      .toBeGreaterThan(1.5);
    const resetZoom = dialog.getByRole("button", { name: "Reset zoom" });
    await expect(resetZoom).toBeEnabled();
    const beforePan = await zoomLayer.getAttribute("style");
    await touchDrag(
      page,
      Array.from({ length: 6 }, (_, index) => ({
        x: stage.x - 20 + index * 16,
        y: stage.y - 10 + index * 8,
      })),
      220,
    );
    await expect.poll(async () => zoomLayer.getAttribute("style")).not.toBe(beforePan);
    await waitForViewerState(page, "front");
    await resetZoom.tap();
    await expect(zoomLayer).toHaveAttribute("data-zoom", "1");
    await expect(resetZoom).toBeDisabled();

    // Pinch zoom.
    await pinch(page, 28, 86);
    await expect
      .poll(async () => Number(await zoomLayer.getAttribute("data-zoom")))
      .toBeGreaterThan(1.5);
    await expect(resetZoom).toBeEnabled();
    await resetZoom.tap();
    await expect(zoomLayer).toHaveAttribute("data-zoom", "1");

    // Close/reopen: hint is one-time and the viewer stays usable at 390px.
    await dialog.getByRole("button", { name: "Close preview" }).tap();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Preview", exact: true }).tap();
    dialog = page.getByRole("dialog", { name: /Preview of/ });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toHaveAttribute("data-viewer-ready", "true", { timeout: 30_000 });
    await expect(dialog.getByText("Turn your phone sideways to see the whole spread.")).toHaveCount(
      0,
    );
    await expect(dialog.getByRole("button", { name: "Previous spread" })).toBeDisabled();
    const rootBox = await dialog.boundingBox();
    expect(rootBox).not.toBeNull();
    expect(rootBox!.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.keyboard.press("ArrowRight");
    await waitForViewerState(page, "spread-0");
    await waitForTransitionDone(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("retains reduced-motion controls at 390px", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await createProjectWithPhotos(page, 1, { pageCount: 12, binding: "wireo" });
    await setViewerHook(page, { instant: false });
    const dialog = await openViewer(page);
    await expect(dialog).toHaveAttribute("data-motion-mode", "reduced");
    await swipeHorizontal(page, 0.8, 0.25, 180);
    await expect(dialog).toHaveAttribute("data-viewer-state", "spread-0");
    await waitForTransitionDone(page, 2000);
    await expect(dialog.locator("[data-leaf]")).toHaveCount(0);
    await expect(dialog).toHaveAttribute("data-pages-per-spread", "1");
    await expect(dialog.locator("[data-page-face]")).toHaveCount(1);
    await page.keyboard.press("End");
    await waitForTransitionDone(page, 2000);
    await waitForViewerState(page, "back");
    await page.keyboard.press("Home");
    await waitForTransitionDone(page, 2000);
    await waitForViewerState(page, "front");
  });
});
