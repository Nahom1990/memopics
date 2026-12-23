import { expect, test } from "@playwright/test";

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

test.describe("shared book viewer · tablet 1024×768", () => {
  test("renders exact portrait wire-o geometry with coil, single-page labels and jump", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    expect(page.viewportSize()).toEqual({ width: 1024, height: 768 });
    await createProjectWithPhotos(page, 1, {
      pageCount: 24,
      binding: "wireo",
      sizeKey: "8x10",
    });
    await setViewerHook(page, { instant: true });
    const dialog = await openViewer(page);
    const metrics = await viewerMetrics(page);
    expect(metrics.binding).toBe("wireo");
    expect(metrics.pagesPerSpread).toBe(1);
    expect(Math.abs(metrics.pageWidthPx / metrics.pageHeightPx - 203.2 / 254)).toBeLessThan(0.002);
    expect(metrics.spreadWidthPx).toBeCloseTo(metrics.pageWidthPx, 1);
    expect(metrics.shiftPx).toBe(0);
    await waitForCanvasPaint(dialog);
    await expect(dialog.locator("[data-coil-layer]").first()).toBeVisible();

    await page.keyboard.press("ArrowRight");
    await waitForViewerState(page, "spread-0");
    await expect(
      dialog.getByRole("button", { name: "Choose a page, currently Page 1" }),
    ).toBeVisible();
    await expect(dialog.locator("[data-page-face]")).toHaveCount(1);
    const face = dialog.locator("[data-page-face]").first();
    const faceBox = await face.boundingBox();
    expect(faceBox).not.toBeNull();
    expect(Math.abs(faceBox!.width / faceBox!.height - 203.2 / 254)).toBeLessThan(0.01);
    const stage = await stageCenter(page);
    expect(faceBox!.x).toBeGreaterThanOrEqual(stage.x - stage.width / 2 - 1);
    expect(faceBox!.x + faceBox!.width).toBeLessThanOrEqual(stage.x + stage.width / 2 + 1);

    // Edge click still works on a tablet viewport.
    await page.mouse.click(stage.x + stage.width * 0.45, stage.y);
    await waitForViewerState(page, "spread-1");
    await expect(
      dialog.getByRole("button", { name: "Choose a page, currently Page 2" }),
    ).toBeVisible();

    await dialog.getByRole("button", { name: /Choose a page, currently/ }).click();
    const popover = page.locator("[data-book-viewer-popover]");
    await expect(popover).toBeVisible();
    await popover.getByRole("button", { name: /^Page 12\b/ }).click();
    await expect(popover).toBeHidden();
    await waitForViewerState(page, "spread-11");
    await expect(
      dialog.getByRole("button", { name: "Choose a page, currently Page 12" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("renders landscape hardcover spread with binding details and tablet fullscreen", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await createProjectWithPhotos(page, 1, {
      pageCount: 24,
      binding: "hardcover",
      sizeKey: "a5-landscape",
    });
    await setViewerHook(page, { instant: true });
    const dialog = await openViewer(page);
    const metrics = await viewerMetrics(page);
    expect(metrics.binding).toBe("hardcover");
    expect(metrics.pagesPerSpread).toBe(2);
    expect(Math.abs(metrics.pageWidthPx / metrics.pageHeightPx - 210 / 148)).toBeLessThan(0.002);
    await waitForCanvasPaint(dialog);
    await expect(dialog.locator("[data-hinge-groove]").first()).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await waitForViewerState(page, "spread-0");
    await expect(dialog.locator("[data-page-face]")).toHaveCount(2);
    await expect(dialog.locator("[data-gutter]").first()).toBeVisible();

    const fullscreen = dialog.getByRole("button", { name: "Enter fullscreen" });
    await fullscreen.click();
    const exit = dialog.getByRole("button", { name: "Exit fullscreen" });
    await expect(exit).toBeVisible({ timeout: 5000 });
    const resized = await viewerMetrics(page);
    expect(resized.pageWidthPx).toBeGreaterThan(0);
    expect(Math.abs(resized.pageWidthPx / resized.pageHeightPx - 210 / 148)).toBeLessThan(0.002);
    await exit.click();
    await expect(dialog.getByRole("button", { name: "Enter fullscreen" })).toBeVisible({
      timeout: 5000,
    });

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.keyboard.press("End");
    await waitForViewerState(page, "back");
    await waitForTransitionDone(page, 2000);
    await expect(dialog).toHaveAttribute("data-viewer-state", "back");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
