import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

import { generateTotpCode } from "../../packages/auth/src/two-factor";
import {
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  gradientPhoto,
} from "../e2e-phase5/helpers";

import {
  dragStage,
  openViewer,
  setViewerHook,
  stageCenter,
  viewerMetrics,
  waitForCanvasPaint,
  waitForTransitionDone,
  waitForViewerState,
} from "./helpers";

const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";

async function clickJump(page: Page, dialog: Locator, label: RegExp): Promise<void> {
  await dialog.getByRole("button", { name: /Choose a page, currently/ }).click();
  const popover = page.locator("[data-book-viewer-popover]");
  await expect(popover).toBeVisible();
  await popover.getByRole("button", { name: label }).click();
  await expect(popover).toBeHidden();
}

async function openInstant(
  page: Page,
  options: Parameters<typeof createProjectWithPhotos>[2] = {},
) {
  const projectId = await createProjectWithPhotos(page, 1, {
    pageCount: 12,
    binding: "hardcover",
    ...options,
  });
  await setViewerHook(page, { instant: true });
  const dialog = await openViewer(page);
  return { projectId, dialog };
}

async function pressArrow(page: Page, key: string, count = 1): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press(key);
  }
}

test.describe("shared book viewer · desktop", () => {
  test("navigates every state by controls, keyboard, edge clicks and page jump with focus handling", async ({
    page,
  }) => {
    const { dialog } = await openInstant(page);
    const metrics = await viewerMetrics(page);
    expect(metrics.totalStates).toBeGreaterThan(4);
    const total = metrics.totalStates;
    const totalPages = metrics.totalPages;

    await expect(dialog).toHaveAttribute("role", "dialog");
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("button", { name: "Close preview" })).toBeFocused();
    await expect(dialog.getByRole("button", { name: "Previous spread" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Next spread" })).toBeEnabled();
    await expect(dialog.locator("[data-book-viewer-live]")).toHaveText("Front cover");
    await expect(dialog.locator("[data-book-viewer-page-list] button")).toHaveCount(total);
    await expect(dialog.getByText(`1 of ${total}`, { exact: true })).toBeVisible();
    await expect(dialog.locator("[data-page-face]")).toHaveCount(1);
    await waitForCanvasPaint(dialog);

    await pressArrow(page, "ArrowRight");
    await waitForViewerState(page, "spread-0");
    await expect(dialog.locator("[data-book-viewer-live]")).toHaveText(
      `Pages 1 to 2 of ${totalPages}`,
    );
    await expect(
      dialog.getByRole("button", { name: "Choose a page, currently Pages 1–2" }),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Previous spread" })).toBeEnabled();
    await expect(dialog.locator("[data-page-face]")).toHaveCount(2);

    await pressArrow(page, "PageDown");
    await waitForViewerState(page, "spread-1");
    await pressArrow(page, "PageUp");
    await waitForViewerState(page, "spread-0");

    await pressArrow(page, "End");
    await waitForViewerState(page, "back");
    await expect(dialog.locator("[data-book-viewer-live]")).toHaveText("Back cover");
    await expect(dialog.getByRole("button", { name: "Next spread" })).toBeDisabled();
    await expect(dialog.getByText(`${total} of ${total}`, { exact: true })).toBeVisible();

    await pressArrow(page, "Home");
    await waitForViewerState(page, "front");

    // Space pages forward when focus is on the stage rather than a button.
    const stage = await stageCenter(page);
    await page.mouse.click(stage.x, stage.y);
    await page.keyboard.press("Space");
    await waitForViewerState(page, "spread-0");
    await page.keyboard.press("Shift+Space");
    await waitForViewerState(page, "front");

    // Edge clicks.
    await page.mouse.click(stage.x + stage.width * 0.45, stage.y);
    await waitForViewerState(page, "spread-0");
    await page.mouse.click(stage.x + stage.width * 0.45, stage.y);
    await waitForViewerState(page, "spread-1");
    await page.mouse.click(stage.x - stage.width * 0.45, stage.y);
    await waitForViewerState(page, "spread-0");
    await page.mouse.click(stage.x - stage.width * 0.45, stage.y);
    await waitForViewerState(page, "front");

    // Drag snap-back below the 35% threshold, then drag forward above it.
    const beforeDrag = await viewerMetrics(page);
    await dragStage(page, { fromRatio: 0.58, toRatio: 0.48, steps: 8, durationMs: 400 });
    await waitForViewerState(page, "front");
    expect((await viewerMetrics(page)).stateIndex).toBe(beforeDrag.stateIndex);
    await dragStage(page, { fromRatio: 0.7, toRatio: 0.2, steps: 10, durationMs: 120 });
    await waitForViewerState(page, "spread-0");

    // Jump popover with thumbnails.
    const labelButton = dialog.getByRole("button", { name: /Choose a page, currently/ });
    await labelButton.click();
    const popover = page.locator("[data-book-viewer-popover]");
    await expect(popover).toBeVisible();
    await expect(popover).toHaveAttribute("aria-modal", "true");
    await expect(popover.locator("[data-jump-entry]")).toHaveCount(total);
    await expect(popover.locator("img").first()).toBeVisible();
    await expect(popover.locator('[aria-current="true"]')).toHaveCount(1);
    await popover.getByRole("button", { name: /^Pages 3–4/ }).click();
    await expect(popover).toBeHidden();
    await waitForViewerState(page, "spread-1");
    await expect(labelButton).toBeFocused();

    // Source-order list exposes every state to assistive tech.
    const listButtons = dialog.locator("[data-book-viewer-page-list] button");
    await expect(listButtons.nth(0)).toContainText(/^Front cover —/);
    await expect(listButtons.nth(total - 1)).toContainText(/^Back cover —/);

    // Focus trap keeps Tab inside the dialog.
    await dialog.getByRole("button", { name: "Close preview" }).focus();
    await page.keyboard.press("Shift+Tab");
    expect(
      await page.evaluate(() =>
        Boolean(document.querySelector("[data-book-viewer]")?.contains(document.activeElement)),
      ),
    ).toBe(true);
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() =>
        Boolean(document.querySelector("[data-book-viewer]")?.contains(document.activeElement)),
      ),
    ).toBe(true);
    await dialog.getByRole("button", { name: "Next spread" }).focus();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close preview" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Preview", exact: true })).toBeFocused();
  });

  test("passes axe checks on front, spread and jump popover", async ({ page }) => {
    const { dialog } = await openInstant(page);
    await expectNoSeriousAxeViolations(page);
    await pressArrow(page, "ArrowRight");
    await waitForViewerState(page, "spread-0");
    await expectNoSeriousAxeViolations(page);
    await dialog.getByRole("button", { name: /Choose a page, currently/ }).click();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .exclude('[role="application"]')
      .analyze();
    const blocking = results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    );
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("animates 3D cover/spread flips with offsets and supports interruption", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const projectId = await createProjectWithPhotos(page, 1, {
      pageCount: 12,
      binding: "hardcover",
    });
    expect(projectId).toBeTruthy();
    const dialog = await openViewer(page);
    const initial = await viewerMetrics(page);
    expect(initial.motionMode).toBe("3d");

    const pageWidth = initial.pageWidthPx;
    const pageHeight = initial.pageHeightPx;
    // Trim aspect is square for 20x20; closed cover sits over the right half,
    // shifted left by half a page and centred on stage.
    expect(Math.abs(pageWidth / pageHeight - 1)).toBeLessThan(0.002);
    expect(initial.shiftPx).toBeCloseTo(-pageWidth / 2, 1);
    await expect(dialog).toHaveAttribute("data-transition", "none");
    const frontBox = await dialog.locator('[data-page-role="closed-front"]').boundingBox();
    const stage = await stageCenter(page);
    expect(frontBox).not.toBeNull();
    expect(Math.abs(frontBox!.x + frontBox!.width / 2 - stage.x)).toBeLessThan(4);

    // Opening: 800ms eased cover flip and w/2 translation.
    const openStarted = Date.now();
    await dialog.getByRole("button", { name: "Next spread" }).click();
    await expect(dialog).toHaveAttribute("data-transition", "cover-open");
    await expect(dialog).toHaveAttribute("data-transition-kind", "open");
    await waitForViewerState(page, "spread-0");
    const openId = Number(await dialog.getAttribute("data-transition-id"));
    expect(openId).toBeGreaterThan(0);
    await expect(dialog).toHaveAttribute("data-shift-px", "0");
    const openLeaf = dialog.locator('[data-leaf="cover-open"]');
    await expect(openLeaf).toHaveCount(1);
    const openLeafStyle = await openLeaf.evaluate((element) => {
      const css = getComputedStyle(element);
      return { name: css.animationName, duration: css.animationDuration };
    });
    expect(openLeafStyle.name).toContain("leafOpen");
    expect(parseFloat(openLeafStyle.duration)).toBeCloseTo(0.8, 2);
    const rootTransition = await dialog.locator("[data-book-root]").evaluate((element) => {
      const css = getComputedStyle(element);
      return { property: css.transitionProperty, duration: css.transitionDuration };
    });
    expect(rootTransition.property).toContain("transform");
    expect(parseFloat(rootTransition.duration)).toBeCloseTo(0.8, 2);

    await page.waitForTimeout(250);
    const midLeafTransform = await openLeaf.evaluate(
      (element) => getComputedStyle(element).transform,
    );
    expect(midLeafTransform).not.toBe("none");
    expect(midLeafTransform).not.toContain("matrix3d(-1, 0, 0");
    await waitForTransitionDone(page);
    const openElapsed = Date.now() - openStarted;
    expect(openElapsed).toBeGreaterThan(650);
    expect(openElapsed).toBeLessThan(3000);
    await expect(dialog.locator("[data-leaf]")).toHaveCount(0);

    // Spread flips last 600ms around centre with no translation; interrupt by paging again.
    const spreadStart = Date.now();
    await dialog.getByRole("button", { name: "Next spread" }).click();
    await expect(dialog).toHaveAttribute("data-transition", "spread-forward");
    await expect(dialog).toHaveAttribute("data-shift-px", "0");
    const firstSpreadLeaf = dialog.locator('[data-leaf="spread-forward"]');
    await expect(firstSpreadLeaf).toHaveCount(1);
    const spreadLeafStyle = await firstSpreadLeaf.evaluate((element) => {
      const css = getComputedStyle(element);
      return { name: css.animationName, duration: css.animationDuration };
    });
    expect(spreadLeafStyle.name).toContain("leafForward");
    expect(parseFloat(spreadLeafStyle.duration)).toBeCloseTo(0.6, 2);
    const firstSpreadId = Number(await dialog.getAttribute("data-transition-id"));
    await page.waitForTimeout(180);
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(async () => Number(await dialog.getAttribute("data-transition-id")))
      .toBeGreaterThan(firstSpreadId);
    await waitForViewerState(page, "spread-2");
    await expect(dialog).toHaveAttribute("data-transition", "spread-forward");
    await waitForTransitionDone(page);
    const spreadElapsed = Date.now() - spreadStart;
    expect(spreadElapsed).toBeGreaterThan(600);
    expect(spreadElapsed).toBeLessThan(4000);
    await waitForViewerState(page, "spread-2");

    // Jump back to the first spread, then close the front cover.
    await clickJump(page, dialog, /^Pages 1–2/);
    await waitForTransitionDone(page);
    await waitForViewerState(page, "spread-0");
    await dialog.getByRole("button", { name: "Previous spread" }).click();
    await expect(dialog).toHaveAttribute("data-transition", "cover-close");
    await expect(dialog).toHaveAttribute(
      "data-shift-px",
      String(Math.round((-pageWidth / 2) * 100) / 100),
    );
    const closeLeaf = dialog.locator('[data-leaf="cover-close"]');
    await expect(closeLeaf).toHaveCount(1);
    expect(
      parseFloat(await closeLeaf.evaluate((el) => getComputedStyle(el).animationDuration)),
    ).toBeCloseTo(0.8, 2);
    await waitForTransitionDone(page);
    await waitForViewerState(page, "front");
    const closedBox = await dialog.locator('[data-page-role="closed-front"]').boundingBox();
    expect(closedBox).not.toBeNull();
    expect(Math.abs(closedBox!.x + closedBox!.width / 2 - stage.x)).toBeLessThan(4);

    // Back cover: jump to the last spread, close, then reopen in reverse.
    const lastSpreadIndex = initial.totalStates - 3;
    const firstPageOnLastSpread = lastSpreadIndex * 2 + 1;
    await clickJump(
      page,
      dialog,
      new RegExp(`^Pages ${firstPageOnLastSpread}–${firstPageOnLastSpread + 1}`),
    );
    await waitForTransitionDone(page);
    await waitForViewerState(page, `spread-${lastSpreadIndex}`);
    await dialog.getByRole("button", { name: "Next spread" }).click();
    await expect(dialog).toHaveAttribute("data-transition", "back-close");
    await expect(dialog).toHaveAttribute(
      "data-shift-px",
      String(Math.round((pageWidth / 2) * 100) / 100),
    );
    const backCloseLeaf = dialog.locator('[data-leaf="back-close"]');
    await expect(backCloseLeaf).toHaveCount(1);
    expect(
      parseFloat(await backCloseLeaf.evaluate((el) => getComputedStyle(el).animationDuration)),
    ).toBeCloseTo(0.8, 2);
    const backCloseAnimation = await backCloseLeaf.evaluate(
      (el) => getComputedStyle(el).animationName,
    );
    expect(backCloseAnimation).toContain("leafOpen");
    await waitForTransitionDone(page);
    await waitForViewerState(page, "back");
    const backBox = await dialog.locator('[data-page-role="closed-back"]').boundingBox();
    expect(backBox).not.toBeNull();
    expect(Math.abs(backBox!.x + backBox!.width / 2 - stage.x)).toBeLessThan(4);
    await dialog.getByRole("button", { name: "Previous spread" }).click();
    await expect(dialog).toHaveAttribute("data-transition", "back-open");
    await expect(dialog).toHaveAttribute("data-shift-px", "0");
    const backOpenLeaf = dialog.locator('[data-leaf="back-open"]');
    await expect(backOpenLeaf).toHaveCount(1);
    const backOpenAnimation = await backOpenLeaf.evaluate(
      (el) => getComputedStyle(el).animationName,
    );
    expect(backOpenAnimation).toContain("leafClose");
    await waitForTransitionDone(page);
    await waitForViewerState(page, `spread-${lastSpreadIndex}`);
    await expect(dialog.locator("[data-page-face]")).toHaveCount(2);
  });

  test("prefers-reduced-motion uses a ~150ms crossfade with the same states and controls", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await createProjectWithPhotos(page, 1, { pageCount: 12, binding: "layflat" });
    await setViewerHook(page, { instant: false });
    const dialog = await openViewer(page);
    expect((await viewerMetrics(page)).motionMode).toBe("reduced");
    await expect(dialog).toHaveAttribute("data-motion-mode", "reduced");

    // The reduced crossfade is intentionally fast; capture the style from the
    // DOM mutation itself so a slow CI frame cannot miss the 150ms window.
    const captured = await page.evaluate(
      () =>
        new Promise<{ name: string; duration: string; leafCount: number } | null>((resolve) => {
          const host = document.querySelector("[data-book-viewer]");
          const button = host?.querySelector<HTMLButtonElement>('button[aria-label="Next spread"]');
          if (!host || !button) {
            resolve(null);
            return;
          }
          const observer = new MutationObserver(() => {
            const content = host.querySelector("[data-book-content]");
            if (!content) return;
            const css = getComputedStyle(content);
            if (css.animationName === "none" || css.animationName === "") return;
            observer.disconnect();
            resolve({
              name: css.animationName,
              duration: css.animationDuration,
              leafCount: host.querySelectorAll("[data-leaf]").length,
            });
          });
          observer.observe(host, {
            attributes: true,
            childList: true,
            subtree: true,
          });
          button.click();
          window.setTimeout(() => {
            observer.disconnect();
            resolve(null);
          }, 2000);
        }),
    );
    expect(captured).not.toBeNull();
    expect(captured!.name).toContain("crossfade");
    expect(parseFloat(captured!.duration)).toBeCloseTo(0.15, 2);
    expect(captured!.leafCount).toBe(0);
    await waitForViewerState(page, "spread-0");
    await waitForTransitionDone(page, 2000);
    await expect(dialog.locator("[data-leaf]")).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "Choose a page, currently Pages 1–2" }),
    ).toBeVisible();

    await page.keyboard.press("End");
    await waitForTransitionDone(page, 2000);
    await waitForViewerState(page, "back");
    await expect(dialog.locator("[data-book-viewer-live]")).toHaveText("Back cover");
    await dialog.getByRole("button", { name: /Choose a page, currently/ }).click();
    await expect(page.locator("[data-book-viewer-popover]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-book-viewer-popover]")).toBeHidden();
    await dialog.getByRole("button", { name: "Previous spread" }).click();
    await waitForTransitionDone(page, 2000);
    await expect(dialog).toHaveAttribute("data-viewer-state", /spread-/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("handles 60-page books, jump thumbnails and bounded preloading", async ({ page }) => {
    test.setTimeout(150_000);
    const projectId = await createProjectWithPhotos(page, 2, {
      pageCount: 60,
      binding: "layflat",
    });
    expect(projectId).toBeTruthy();
    await setViewerHook(page, { instant: true });
    const dialog = await openViewer(page);
    const metrics = await viewerMetrics(page);
    expect(metrics.totalPages).toBeGreaterThanOrEqual(60);
    expect(metrics.totalPages).toBeLessThanOrEqual(120);
    const total = metrics.totalStates;
    expect(total).toBeGreaterThanOrEqual(32);

    await dialog.getByRole("button", { name: /Choose a page, currently/ }).click();
    const popover = page.locator("[data-book-viewer-popover]");
    await expect(popover).toBeVisible();
    await expect(popover.locator("[data-jump-entry]")).toHaveCount(total);
    const middleState = Math.floor(total / 2);
    const middleEntry = popover.locator("[data-jump-entry]").nth(middleState);
    const middleLabel = (await middleEntry.innerText()).replace(/\s+/g, " ").trim();
    const middlePage = Number(middleLabel.match(/Pages (\d+)/)?.[1] ?? 1);
    await middleEntry.click();
    await expect(popover).toBeHidden();
    await waitForViewerState(page, `spread-${middleState - 1}`);
    await expect(dialog.getByRole("button", { name: /Choose a page, currently/ })).toContainText(
      `Pages ${middlePage}–${middlePage + 1}`,
    );

    await page.keyboard.press("ArrowRight");
    await waitForViewerState(page, `spread-${middleState}`);
    await page.keyboard.press("ArrowLeft");
    await waitForViewerState(page, `spread-${middleState - 1}`);
    await page.keyboard.press("Home");
    await waitForViewerState(page, "front");
    await page.keyboard.press("End");
    await waitForViewerState(page, "back");
    await page.keyboard.press("ArrowLeft");
    await waitForViewerState(page, `spread-${total - 3}`);

    const after = await viewerMetrics(page);
    expect(after.cacheSize).toBeLessThanOrEqual(after.cacheLimit);
    expect(after.cacheLimit).toBe(24);
    expect(after.imageCacheTotal).toBeLessThanOrEqual(24);
    expect(after.renderedPageFaces).toBe(2);
  });

  test("preloads current ±2 pages and keeps the viewer image cache bounded", async ({ page }) => {
    test.setTimeout(150_000);
    const small = { width: 320, height: 240 };
    const projectId = await createProjectWithPhotos(page, 12, {
      pageCount: 30,
      binding: "wireo",
      size: small,
    });
    expect(projectId).toBeTruthy();
    await setViewerHook(page, { instant: true });
    const dialog = await openViewer(page);
    const metrics = await viewerMetrics(page);
    expect(metrics.pagesPerSpread).toBe(1);
    expect(metrics.totalPages).toBe(30);
    expect(metrics.totalStates).toBe(32);

    // Jump into the populated portion of a wire-o book and wait for the ±2 window.
    const middleSpread = 8;
    await clickJump(page, dialog, new RegExp(`^Page ${middleSpread + 1}\\b`));
    await waitForViewerState(page, `spread-${middleSpread}`);
    await expect
      .poll(async () => (await viewerMetrics(page)).cacheSize, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(4);
    const afterMiddle = await viewerMetrics(page);
    expect(afterMiddle.cacheSize).toBeLessThanOrEqual(afterMiddle.cacheLimit);
    expect(afterMiddle.imageCacheTotal).toBeLessThanOrEqual(afterMiddle.cacheLimit);
    expect(afterMiddle.renderedPageFaces).toBe(1);

    // Walk to the end and back; the LRU cache must stay bounded and evict old pages.
    await page.keyboard.press("End");
    await waitForViewerState(page, "back");
    await page.keyboard.press("ArrowLeft");
    await waitForViewerState(page, `spread-${metrics.totalStates - 3}`);
    await page.keyboard.press("Home");
    await waitForViewerState(page, "front");
    await page.keyboard.press("ArrowRight");
    await waitForViewerState(page, "spread-0");
    await expect
      .poll(async () => (await viewerMetrics(page)).cacheSize, { timeout: 15_000 })
      .toBeLessThanOrEqual(24);
    const afterRun = await viewerMetrics(page);
    expect(afterRun.cacheSize).toBeLessThanOrEqual(24);
    expect(afterRun.imageCacheTotal).toBeLessThanOrEqual(24);
    await waitForCanvasPaint(dialog);
  });

  test("shows a slow-page spinner, then recovers from image errors via refresh-once and Retry", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    // First verify the slow spinner with delayed storage responses.
    await createProjectWithPhotos(page, 1, { pageCount: 12, binding: "hardcover" });
    await setViewerHook(page, { instant: true });
    let delayImages = true;
    await page.route(
      (url) => url.port === "9000",
      async (route) => {
        if (delayImages) await new Promise((resolve) => setTimeout(resolve, 700));
        await route.continue();
      },
    );
    let dialog = await openViewer(page);
    await expect(dialog.getByText("Loading page…")).toBeVisible({ timeout: 3000 });
    await expect(dialog.getByText("Loading page…")).toBeHidden({ timeout: 8000 });
    await waitForCanvasPaint(dialog);
    delayImages = false;
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Now force image failures. The editor refreshes the photo URL once, then
    // exposes a Retry button; after clearing the network fault Retry recovers.
    await page.unroute((url) => url.port === "9000").catch(() => undefined);
    let failImages = true;
    let failedRequests = 0;
    let projectResponses = 0;
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      if (response.request().method() === "GET" && /\/v1\/projects\/[^/]+$/.test(path)) {
        projectResponses += 1;
      }
    });
    await page.route(
      (url) => url.port === "9000",
      async (route) => {
        if (failImages) {
          failedRequests += 1;
          await route.abort("failed");
        } else {
          await route.continue();
        }
      },
    );
    const responsesBefore = projectResponses;
    dialog = await openViewer(page);
    const overlay = dialog.locator("[data-book-viewer-error]");
    await expect(overlay).toBeVisible({ timeout: 15_000 });
    await expect(overlay).toContainText("This page could not load");
    expect(failedRequests).toBeGreaterThan(0);
    // Let the automatic refresh-once fetch settle while storage still fails so
    // Retry is exercised against the failed refreshed URL.
    await expect.poll(() => projectResponses).toBeGreaterThan(responsesBefore);
    await page.waitForTimeout(250);
    await expect(overlay).toBeVisible();
    failImages = false;
    await page.unroute((url) => url.port === "9000").catch(() => undefined);
    await page.waitForTimeout(100);
    await overlay.getByRole("button", { name: "Retry" }).dispatchEvent("click");
    await expect(overlay).toBeHidden({ timeout: 15_000 });
    await waitForCanvasPaint(dialog);
    await expect(dialog.getByRole("button", { name: /Choose a page, currently/ })).toBeVisible();
  });

  test("supports fullscreen enter/exit and exact landscape geometry", async ({ page }) => {
    const { dialog } = await openInstant(page, {
      binding: "hardcover",
      pageCount: 12,
      sizeKey: "a5-landscape",
    });
    const metrics = await viewerMetrics(page);
    expect(Math.abs(metrics.pageWidthPx / metrics.pageHeightPx - 210 / 148)).toBeLessThan(0.002);
    expect(metrics.spreadWidthPx).toBeCloseTo(metrics.pageWidthPx * 2, 1);
    await pressArrow(page, "ArrowRight");
    await waitForViewerState(page, "spread-0");
    const face = dialog.locator("[data-page-face]").first();
    const faceBox = await face.boundingBox();
    expect(faceBox).not.toBeNull();
    expect(Math.abs(faceBox!.width / faceBox!.height - 210 / 148)).toBeLessThan(0.01);

    const fullscreen = dialog.getByRole("button", { name: "Enter fullscreen" });
    await fullscreen.click();
    const exit = dialog.getByRole("button", { name: "Exit fullscreen" });
    await expect(exit).toBeVisible({ timeout: 5000 });
    await expect(exit).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await exit.click();
    await expect(dialog.getByRole("button", { name: "Enter fullscreen" })).toBeVisible({
      timeout: 5000,
    });
    expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("records a frame trace during real open and spread flips", async ({ page }) => {
    test.setTimeout(120_000);
    await createProjectWithPhotos(page, 1, { pageCount: 12, binding: "hardcover" });
    const dialog = await openViewer(page);
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const w = window as unknown as {
        __frameTrace?: {
          frames: number[];
          longTasks: number[];
          running: boolean;
        };
      };
      const trace = { frames: [] as number[], longTasks: [] as number[], running: true };
      w.__frameTrace = trace;
      const loop = (time: number) => {
        if (!trace.running) return;
        trace.frames.push(time);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) trace.longTasks.push(entry.duration);
        });
        observer.observe({ entryTypes: ["longtask"] });
      } catch {
        // Long-task timing is not available in every browser build.
      }
    });
    await dialog.getByRole("button", { name: "Next spread" }).click();
    await waitForTransitionDone(page);
    await page.waitForTimeout(100);
    await dialog.getByRole("button", { name: "Next spread" }).click();
    await waitForTransitionDone(page);
    await page.waitForTimeout(100);
    const trace = await page.evaluate(() => {
      const w = window as unknown as {
        __frameTrace?: { frames: number[]; longTasks: number[]; running: boolean };
        __memory?: { usedJSHeapSize: number; totalJSHeapSize: number };
      };
      const value = w.__frameTrace;
      if (value) value.running = false;
      const withMemory = performance as Performance & {
        memory?: { usedJSHeapSize: number; totalJSHeapSize: number };
      };
      return {
        frames: value?.frames ?? [],
        longTasks: value?.longTasks ?? [],
        memory: withMemory.memory
          ? {
              usedJSHeapSize: withMemory.memory.usedJSHeapSize,
              totalJSHeapSize: withMemory.memory.totalJSHeapSize,
            }
          : null,
      };
    });
    const gaps: number[] = [];
    for (let index = 1; index < trace.frames.length; index += 1) {
      gaps.push(trace.frames[index]! - trace.frames[index - 1]!);
    }
    const sorted = [...gaps].sort((a, b) => a - b);
    const avgGap = gaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, gaps.length);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const maxGap = sorted[sorted.length - 1] ?? 0;
    const durationMs = (trace.frames[trace.frames.length - 1] ?? 0) - (trace.frames[0] ?? 0);
    const summary = {
      scenario: "hardcover 20×20: 800ms cover open + 600ms spread flip",
      durationMs: Math.round(durationMs),
      frameCount: trace.frames.length,
      averageFps: Number((1000 / Math.max(1, avgGap)).toFixed(1)),
      avgGapMs: Number(avgGap.toFixed(2)),
      p95GapMs: Number(p95.toFixed(2)),
      maxGapMs: Number(maxGap.toFixed(2)),
      longTasksMs: trace.longTasks.map((value) => Number(value.toFixed(2))),
      memory: trace.memory,
    };
    mkdirSync("docs/screenshots/book-viewer", { recursive: true });
    writeFileSync(
      "docs/screenshots/book-viewer/frame-trace-desktop.json",
      JSON.stringify({ summary, gapsMs: gaps.map((gap) => Number(gap.toFixed(2))) }, null, 2),
    );
    expect(trace.frames.length).toBeGreaterThan(20);
    expect(summary.averageFps).toBeGreaterThan(15);
    expect(maxGap).toBeLessThan(800);
    expect(summary.longTasksMs.filter((value) => value > 600).length).toBe(0);
  });

  test("records a walkthrough video and stills into docs/screenshots/book-viewer", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const videoDir = "test-results/book-viewer-video";
    mkdirSync(videoDir, { recursive: true });
    mkdirSync("docs/screenshots/book-viewer", { recursive: true });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      recordVideo: { dir: videoDir, size: { width: 1280, height: 900 } },
    });
    const page = await context.newPage();
    await createProjectWithPhotos(page, 1, {
      template: "wanderlight-travel",
      binding: "hardcover",
      sizeKey: "20x20",
      skipSaveWait: true,
    });
    const dialog = await openViewer(page);
    const metrics = await viewerMetrics(page);
    const stage = await stageCenter(page);
    mkdirSync("docs/screenshots/book-viewer", { recursive: true });

    await dialog.screenshot({ path: "docs/screenshots/book-viewer/desktop-front-cover.png" });
    await dialog.getByRole("button", { name: "Next spread" }).click();
    await waitForTransitionDone(page);
    await waitForCanvasPaint(dialog);
    await dialog.screenshot({ path: "docs/screenshots/book-viewer/desktop-first-spread.png" });

    const middleSpread = Math.floor((metrics.totalStates - 2) / 2);
    const middlePage = middleSpread * 2 + 1;
    await clickJump(page, dialog, new RegExp(`^Pages ${middlePage}–${middlePage + 1}`));
    await waitForTransitionDone(page);
    await waitForCanvasPaint(dialog);
    await dialog.screenshot({ path: "docs/screenshots/book-viewer/desktop-middle-spread.png" });

    await dialog.getByRole("button", { name: "Next spread" }).click();
    await waitForTransitionDone(page);
    const lastSpreadIndex = metrics.totalStates - 3;
    const lastPage = lastSpreadIndex * 2 + 1;
    await clickJump(page, dialog, new RegExp(`^Pages ${lastPage}–${lastPage + 1}`));
    await waitForTransitionDone(page);
    await waitForCanvasPaint(dialog);
    await dialog.screenshot({ path: "docs/screenshots/book-viewer/desktop-last-spread.png" });

    await dialog.getByRole("button", { name: "Next spread" }).click();
    await waitForTransitionDone(page);
    await waitForViewerState(page, "back");
    await dialog.screenshot({ path: "docs/screenshots/book-viewer/desktop-back-cover.png" });

    // Exercise page jump in the recording too.
    await dialog.getByRole("button", { name: /Choose a page, currently/ }).click();
    await expect(page.locator("[data-book-viewer-popover]")).toBeVisible();
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    const video = page.video();
    await context.close();
    if (video) {
      const source = await video.path();
      copyFileSync(source, "docs/screenshots/book-viewer/desktop-walkthrough.webm");
    }
    expect(stage.width).toBeGreaterThan(400);
  });

  test("uses the shared viewer for storefront template preview and share links", async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    // Storefront published template flip-through.
    await page.goto("/templates/wanderlight-travel");
    await page.getByRole("button", { name: /Flip through published v/ }).click();
    const storefront = page.getByRole("dialog", { name: /Preview of/ });
    await expect(storefront).toBeVisible({ timeout: 30_000 });
    await expect(storefront).toHaveAttribute("data-viewer-ready", "true", { timeout: 30_000 });
    await expect(storefront).toHaveAttribute("data-viewer-state", "front");
    await waitForCanvasPaint(storefront);
    await page.keyboard.press("ArrowRight");
    await expect(storefront).toHaveAttribute("data-viewer-state", "spread-0");
    await waitForTransitionDone(page);
    await expect(storefront.locator("[data-page-face]")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(storefront).toBeHidden();

    // Editor share link renders the same viewer to a signed-out visitor.
    await createProjectWithPhotos(page, 1, { pageCount: 12, binding: "hardcover" });
    await setViewerHook(page, { instant: true });
    const dialog = await openViewer(page);
    await dialog.getByRole("button", { name: "Share", exact: true }).click();
    const share = page.getByRole("dialog", { name: "Share a read-only preview" });
    await expect(share).toBeVisible();
    await share.getByRole("button", { name: "Create share link" }).click();
    await expect(share.getByText("Your share link is ready.")).toBeVisible({ timeout: 20_000 });
    const shareUrl = await share.getByLabel("Share link").inputValue();
    await share.getByRole("button", { name: "Close", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    const shared = await context.newPage();
    await shared.addInitScript(() => {
      (window as unknown as { __LUMA_BOOK_VIEWER__?: { instant?: boolean } }).__LUMA_BOOK_VIEWER__ =
        { instant: true };
    });
    await shared.goto(shareUrl);
    const sharedDialog = shared.getByRole("dialog", { name: /Preview of/ });
    await expect(sharedDialog).toBeVisible({ timeout: 30_000 });
    await expect(sharedDialog).toHaveAttribute("data-viewer-ready", "true", { timeout: 30_000 });
    await waitForCanvasPaint(sharedDialog);
    await expect(sharedDialog.getByRole("button", { name: "Close preview" })).toBeVisible();
    await expect(shared.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await shared.keyboard.press("ArrowRight");
    await expect(sharedDialog).toHaveAttribute("data-viewer-state", "spread-0");
    await shared.keyboard.press("End");
    await expect(sharedDialog).toHaveAttribute("data-viewer-state", "back");
    await shared.keyboard.press("Escape");
    await expect(sharedDialog).toBeHidden();
    await expect(shared).toHaveURL(new URL("/", shareUrl).toString());
    await shared.close();
  });

  test("previews the selected size variant and draft in the admin template editor", async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    const stamp = Date.now();
    const email = `phase5d-admin-${stamp}@luma.test`;
    const session = randomBytes(32).toString("base64url");
    const client = new Client({ connectionString: databaseURL });
    await client.connect();
    let userId: string | undefined;
    let templateId: string | undefined;
    try {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (email, role, email_verified) VALUES ($1, 'admin', now()) RETURNING id`,
        [email],
      );
      userId = inserted.rows[0]!.id;
      await client.query(
        `INSERT INTO sessions (session_token, user_id, expires, last_seen_at, created_at)
         VALUES ($1, $2, now() + interval '1 hour', now(), now())`,
        [session, userId],
      );
      const cloned = await client.query<{ id: string }>(
        `INSERT INTO templates (
           key, slug, series_id, theme_id, name, description, cover_image_url,
           price_from_minor, currency, status, is_custom, sort_order, tags, gallery,
           available_sizes, available_bindings, offer_auto_adapted_sizes, min_pages,
           max_pages, featured, translation_key, metadata
         )
         SELECT
           $1, $2, series_id, theme_id, $3, description, cover_image_url,
           price_from_minor, currency, 'draft', false, sort_order, tags, gallery,
           available_sizes, available_bindings, offer_auto_adapted_sizes, min_pages,
           max_pages, false, null, metadata
         FROM templates
         WHERE slug = 'wanderlight-travel'
         RETURNING id`,
        [`phase5d-${stamp}`, `phase5d-${stamp}`, "Phase 5D Variant Draft"],
      );
      templateId = cloned.rows[0]!.id;
      const version = await client.query(
        `INSERT INTO template_versions (
           template_id, version, status, document, base_size_id, variants, change_summary
         )
         SELECT
           $1,
           1,
           'draft',
           jsonb_set(
             jsonb_set(
               jsonb_set(tv.document, '{template,id}', to_jsonb($3::text)),
               '{template,name}',
               to_jsonb($2::text)
             ),
             '{projectId}',
             to_jsonb($4::text)
           ),
           tv.base_size_id,
           '{}'::jsonb,
           'Phase 5D isolated variant draft'
         FROM template_versions tv
         JOIN templates t ON t.id = tv.template_id
         WHERE t.slug = 'wanderlight-travel' AND tv.status = 'published'
         LIMIT 1`,
        [templateId, "Phase 5D Variant Draft", templateId, `template:${templateId}`],
      );
      if (version.rowCount !== 1) throw new Error("Template clone version missing");
      await context.addCookies([
        {
          name: "authjs.session-token",
          value: session,
          domain: "localhost",
          path: "/",
        },
      ]);
      await page.goto("/admin");
      await expect(page).toHaveURL(/\/admin\/2fa\/setup$/, { timeout: 30_000 });
      const key = page.locator("code");
      await expect(key).not.toHaveText("Preparing…", { timeout: 30_000 });
      const secret = (await key.innerText()).trim();
      const untilNextWindow = 30_000 - (Date.now() % 30_000);
      if (untilNextWindow < 5_000) await page.waitForTimeout(untilNextWindow + 100);
      await page.getByLabel("Six-digit code").fill(generateTotpCode(secret));
      await page.getByRole("button", { name: "Verify and enable" }).click();
      await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible({
        timeout: 10_000,
      });
      await page.getByRole("link", { name: "Continue to admin" }).click();
      await expect(page).toHaveURL(/\/admin$/);

      await page.goto(`/admin/templates/${templateId}/editor`);
      await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
      await page.getByRole("button", { name: "Size matrix" }).click();
      const matrix = page.getByRole("dialog", { name: "Size variant matrix" });
      await expect(matrix).toBeVisible();
      await matrix.getByRole("button", { name: "Generate all sizes" }).click();
      await expect(matrix.getByText(/Generated \d+ variant/)).toBeVisible({ timeout: 90_000 });
      await matrix.getByRole("button", { name: "Close", exact: true }).click();
      await expect(matrix).toBeHidden();
      const sizeSelect = page.getByLabel("Active template size");
      await expect(sizeSelect.locator('option[value="a5-landscape"]')).toHaveCount(1, {
        timeout: 30_000,
      });
      await sizeSelect.selectOption("a5-landscape");
      await expect(page.getByText(/Editing a5-landscape variant/)).toBeVisible({
        timeout: 30_000,
      });
      await page.getByRole("button", { name: "Preview", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: /Preview of/ });
      await expect(dialog).toBeVisible({ timeout: 30_000 });
      await expect(dialog).toHaveAttribute("data-viewer-ready", "true", { timeout: 30_000 });
      await expect(dialog).toContainText("a5-landscape draft");
      await expect(dialog).toContainText("Template draft · a5-landscape");
      const metrics = await viewerMetrics(page);
      expect(metrics.binding).toBe("layflat");
      expect(Math.abs(metrics.pageWidthPx / metrics.pageHeightPx - 210 / 148)).toBeLessThan(0.01);
      await waitForCanvasPaint(dialog);
      await page.keyboard.press("ArrowRight");
      await waitForTransitionDone(page);
      await expect(dialog.locator("[data-page-face]")).toHaveCount(2);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    } finally {
      if (templateId) await client.query(`DELETE FROM templates WHERE id = $1`, [templateId]);
      if (userId) {
        await client.query(`DELETE FROM project_activity WHERE actor_user_id = $1`, [userId]);
        await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
      }
      await client.end();
    }
  });

  test("loads lazy viewer/chunk without breaking editor initial paint", async ({ page }) => {
    const projectId = await createProjectWithPhotos(page, 1, { pageCount: 12 });
    expect(projectId).toBeTruthy();
    // The viewer module is dynamically imported; the dialog is not mounted yet.
    await expect(page.locator("[data-book-viewer]")).toHaveCount(0);
    await setViewerHook(page, { instant: true });
    const dialog = await openViewer(page);
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});

// Keep an unused helper import referenced so the bundle fixture is not shaken
// out of the spec's TypeScript program during type-checking.
void gradientPhoto;
