import { expect, type Locator, type Page } from "@playwright/test";

export interface ViewerMetrics {
  state: string;
  transition: string;
  motionMode: "3d" | "reduced" | "instant";
  binding: "layflat" | "hardcover" | "wireo";
  pagesPerSpread: number;
  totalPages: number;
  totalStates: number;
  stateIndex: number;
  pageWidthPx: number;
  pageHeightPx: number;
  spreadWidthPx: number;
  shiftPx: number;
  shiftMm: number;
  cacheSize: number;
  cacheLimit: number;
  imageCacheTotal: number;
  renderedPageFaces: number;
}

export async function setViewerHook(
  page: Page,
  hook: {
    instant?: boolean;
    durations?: Partial<Record<"open" | "close" | "spread" | "jump" | "reduced", number>>;
  },
): Promise<void> {
  await page.evaluate((value) => {
    window.__LUMA_BOOK_VIEWER__ = {
      ...(window.__LUMA_BOOK_VIEWER__ ?? {}),
      ...value,
    };
  }, hook);
}

export async function openViewer(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /Preview of/ });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toHaveAttribute("data-viewer-ready", "true", { timeout: 30_000 });
  await expect(dialog.locator("[data-book-viewer-skeleton]")).toHaveCount(0);
  return dialog;
}

export async function viewerMetrics(page: Page): Promise<ViewerMetrics> {
  const metrics = await page.evaluate(() => window.__LUMA_BOOK_VIEWER__?.getMetrics?.());
  if (!metrics) throw new Error("Book viewer test hook metrics are unavailable");
  return metrics as ViewerMetrics;
}

export async function waitForViewerState(
  page: Page,
  state: string,
  timeout = 10_000,
): Promise<void> {
  const dialog = page.locator("[data-book-viewer]");
  await expect(dialog).toHaveAttribute("data-viewer-state", state, { timeout });
}

export async function waitForTransitionDone(page: Page, timeout = 10_000): Promise<void> {
  const dialog = page.locator("[data-book-viewer]");
  await expect(dialog).toHaveAttribute("data-transition", "none", { timeout });
  await expect(dialog).toHaveAttribute("data-transition-id", "0", { timeout });
}

export async function waitForCanvasPaint(dialog: Locator, timeout = 15_000): Promise<void> {
  await expect
    .poll(
      async () =>
        dialog.locator("[data-page-face] canvas").evaluateAll((canvases) => {
          return canvases.filter((canvas) => {
            const element = canvas as HTMLCanvasElement;
            if (element.width < 2 || element.height < 2) return false;
            const context = element.getContext("2d");
            if (!context) return false;
            const sample = context.getImageData(
              0,
              0,
              Math.min(element.width, 64),
              Math.min(element.height, 64),
            ).data;
            for (let index = 3; index < sample.length; index += 4) {
              if (sample[index] !== 0) return true;
            }
            return false;
          }).length;
        }),
      { timeout },
    )
    .toBeGreaterThan(0);
}

export async function activeLabel(dialog: Locator): Promise<string> {
  const button = dialog.getByRole("button", { name: /Choose a page, currently/ });
  const name = (await button.getAttribute("aria-label")) ?? "";
  return name.replace("Choose a page, currently ", "");
}

export async function stageCenter(
  page: Page,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator("[data-book-viewer-stage]").boundingBox();
  if (!box) throw new Error("Book viewer stage is not visible");
  return {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    width: box.width,
    height: box.height,
  };
}

export async function dragStage(
  page: Page,
  options: { fromRatio?: number; toRatio?: number; steps?: number; durationMs?: number },
): Promise<void> {
  const stage = await stageCenter(page);
  const fromRatio = options.fromRatio ?? 0.65;
  const toRatio = options.toRatio ?? 0.25;
  const startX = stage.x + stage.width * (fromRatio - 0.5);
  const endX = stage.x + stage.width * (toRatio - 0.5);
  const y = stage.y;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  const steps = options.steps ?? 12;
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    await page.mouse.move(startX + (endX - startX) * progress, y);
    if (options.durationMs) {
      await page.waitForTimeout(options.durationMs / steps);
    }
  }
  await page.mouse.up();
}
