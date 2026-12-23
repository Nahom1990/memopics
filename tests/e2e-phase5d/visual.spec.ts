import { expect, test, type Locator, type Page } from "@playwright/test";

import { createProjectWithPhotos } from "../e2e-phase5/helpers";

import {
  openViewer,
  setViewerHook,
  viewerMetrics,
  waitForCanvasPaint,
  waitForTransitionDone,
  waitForViewerState,
} from "./helpers";

async function waitForStableScreenshot(page: Page, dialog: Locator) {
  await waitForTransitionDone(page);
  await waitForCanvasPaint(dialog);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await expect
    .poll(
      () =>
        dialog
          .locator("[data-page-face] img")
          .evaluateAll((images) => images.every((image) => (image as HTMLImageElement).complete)),
      { timeout: 10_000 },
    )
    .toBe(true);
  await page.waitForTimeout(180);
}

test.describe("shared book viewer · light-mode visual snapshots", () => {
  for (const binding of ["hardcover", "layflat", "wireo"] as const) {
    test(`${binding} at 20×20 and 8×10: front, first, middle, last and back`, async ({ page }) => {
      test.setTimeout(360_000);
      for (const sizeKey of ["20x20", "8x10"] as const) {
        await createProjectWithPhotos(page, 1, {
          template: sizeKey === "20x20" ? "wanderlight-travel" : "custom-blank-classic",
          binding,
          sizeKey,
          pageCount: sizeKey === "20x20" ? undefined : 24,
          skipSaveWait: true,
        });
        await setViewerHook(page, { instant: true });
        const dialog = await openViewer(page);
        const metrics = await viewerMetrics(page);
        expect(metrics.binding).toBe(binding);
        expect(dialog).toHaveAttribute("data-motion-mode", "instant");
        await waitForCanvasPaint(dialog);
        await waitForStableScreenshot(page, dialog);
        await expect(dialog).toHaveScreenshot(`light-${binding}-${sizeKey}-front.png`);

        const spreadCount = metrics.totalStates - 2;
        const middleIndex = Math.floor(spreadCount / 2);
        await page.keyboard.press("ArrowRight");
        await waitForViewerState(page, "spread-0");
        await waitForStableScreenshot(page, dialog);
        await expect(dialog).toHaveScreenshot(`light-${binding}-${sizeKey}-first.png`);

        for (let index = 0; index < middleIndex; index += 1) {
          await page.keyboard.press("ArrowRight");
        }
        await waitForViewerState(page, `spread-${middleIndex}`);
        await waitForStableScreenshot(page, dialog);
        await expect(dialog).toHaveScreenshot(`light-${binding}-${sizeKey}-middle.png`);

        for (let index = middleIndex; index < spreadCount - 1; index += 1) {
          await page.keyboard.press("ArrowRight");
        }
        await waitForViewerState(page, `spread-${spreadCount - 1}`);
        await waitForStableScreenshot(page, dialog);
        await expect(dialog).toHaveScreenshot(`light-${binding}-${sizeKey}-last.png`);

        await page.keyboard.press("ArrowRight");
        await waitForViewerState(page, "back");
        await waitForStableScreenshot(page, dialog);
        await expect(dialog).toHaveScreenshot(`light-${binding}-${sizeKey}-back.png`);

        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
    });
  }
});
