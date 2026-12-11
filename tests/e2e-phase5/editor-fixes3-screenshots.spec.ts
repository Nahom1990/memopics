import { test, type Page } from "@playwright/test";

import { createProjectWithPhotos, waitForSaved } from "./helpers";

interface ScreenshotKonvaNode {
  container(): {
    closest(selector: string): Element | null;
    getBoundingClientRect(): DOMRect;
  };
  findOne(selector: string): ScreenshotKonvaNode | null;
  getAbsolutePosition(): { x: number; y: number };
}

async function dragHandle(page: Page, anchor: string, dx: number, dy: number): Promise<void> {
  const point = await page.evaluate((anchor) => {
    const konva = (window as unknown as { Konva?: { stages?: ScreenshotKonvaNode[] } }).Konva;
    const stage = (konva?.stages ?? []).find(
      (entry) => !entry.container().closest('[role="dialog"]'),
    );
    const node = stage?.findOne("Transformer")?.findOne(anchor);
    if (!stage || !node) return null;
    const position = node.getAbsolutePosition();
    const bounds = stage.container().getBoundingClientRect();
    return { x: bounds.left + position.x, y: bounds.top + position.y };
  }, anchor);
  if (!point) throw new Error(`Missing ${anchor}`);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

async function dragGrip(page: Page, grip: string, dx: number, dy: number): Promise<void> {
  const handle = page.getByTestId(`text-grip-${grip}`);
  const box = await handle.boundingBox();
  if (!box) throw new Error(`Missing ${grip}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

async function captureAll(
  page: Page,
  folder: "before" | "after",
  name: string,
  clearSelection: boolean,
): Promise<void> {
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: width === 360 ? 800 : width === 768 ? 1000 : 900 });
    await page.waitForTimeout(500);
    if (clearSelection) await page.keyboard.press("Escape");
    await page.screenshot({
      path: `docs/screenshots/phase-5-fixes-3/${folder}/${width}/${name}-${width}.png`,
      fullPage: false,
    });
  }
}

test("capture phase 5 fix 3 before and after evidence", async ({ page }) => {
  test.setTimeout(300_000);
  const projectId = await createProjectWithPhotos(page, 1, { pageCount: 12, binding: "layflat" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page
    .getByRole("button", { name: /Pages 1/ })
    .first()
    .click();
  await page.getByRole("tab", { name: "Images" }).click();
  await page.locator("#editor-panel-images li > button").first().click();
  await waitForSaved(page, projectId);
  await captureAll(page, "before", "manually-added-photo", false);

  await dragHandle(page, ".bottom-left", -110, 70);
  await waitForSaved(page, projectId);
  await captureAll(page, "after", "manually-added-photo", false);
  await captureAll(page, "before", "shape-over-photo", false);

  await page.getByRole("button", { name: "Add rectangle" }).click();
  await waitForSaved(page, projectId);
  await captureAll(page, "after", "shape-over-photo", false);

  await page.getByRole("button", { name: "Add text" }).click();
  await page
    .getByLabel("Edit text on canvas")
    .fill(
      "Text boxes keep their glyphs while the box grows. A long paragraph wraps inside the box and reveals clipped lines when it is enlarged.",
    );
  await page.keyboard.press("Escape");
  await waitForSaved(page, projectId);
  await captureAll(page, "before", "text-resize", false);
  await captureAll(page, "before", "outline-grips", false);
  await captureAll(page, "before", "toolbar-placement", false);

  await dragGrip(page, "left", -90, 0);
  await waitForSaved(page, projectId);
  await captureAll(page, "after", "text-resize", false);
  await captureAll(page, "after", "outline-grips", false);

  await page.locator('[role="application"]').focus();
  for (let index = 0; index < 16; index += 1) await page.keyboard.press("Shift+ArrowDown");
  await page.waitForTimeout(300);
  await captureAll(page, "after", "toolbar-placement", false);

  void projectId;
});
