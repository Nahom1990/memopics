import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  readSnapshot,
  waitForSaved,
} from "./helpers";

interface KonvaNode {
  container(): { closest(selector: string): Element | null };
  find(selector: string): KonvaNode[];
  findOne(selector: string): KonvaNode | null;
  getClientRect(options?: { relativeTo?: KonvaNode }): {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  getAbsolutePosition(): { x: number; y: number };
  scaleX(): number;
  scaleY(): number;
  visible(value?: boolean): void;
  draw(): void;
}

async function anchorPoint(
  page: Page,
  anchor: ".bottom-right" | ".bottom-left" | ".rotater",
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(
    ({ anchor }) => {
      const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
      const stage = (konva?.stages ?? []).find(
        (entry) => !entry.container().closest('[role="dialog"]'),
      );
      const transformer = stage?.findOne("Transformer");
      const node = transformer?.findOne(anchor);
      if (!stage || !node) return null;
      const position = node.getAbsolutePosition();
      const bounds = stage.container().getBoundingClientRect();
      return { x: bounds.left + position.x, y: bounds.top + position.y };
    },
    { anchor },
  );
  if (!point) throw new Error(`No ${anchor} handle`);
  return point;
}

async function dragHandle(
  page: Page,
  anchor: ".bottom-right" | ".bottom-left" | ".rotater",
  dx: number,
  dy: number,
): Promise<void> {
  const point = await anchorPoint(page, anchor);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
}

async function nodeScale(page: Page, id: string): Promise<{ x: number; y: number }> {
  return page.evaluate((id) => {
    const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
    const stage = (konva?.stages ?? []).find(
      (entry) => !entry.container().closest('[role="dialog"]'),
    );
    const node = stage?.findOne(`#${id}`);
    return node ? { x: node.scaleX(), y: node.scaleY() } : { x: -1, y: -1 };
  }, id);
}

async function overflowMarkerPoint(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
    const stage = (konva?.stages ?? []).find(
      (entry) => !entry.container().closest('[role="dialog"]'),
    );
    const marker = stage?.findOne(".text-overflow-marker");
    if (!stage || !marker) return null;
    const position = marker.getAbsolutePosition();
    const bounds = stage.container().getBoundingClientRect();
    return { x: bounds.left + position.x + 5, y: bounds.top + position.y + 5 };
  });
}

async function hasOverflowTooltip(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
    const stage = (konva?.stages ?? []).find(
      (entry) => !entry.container().closest('[role="dialog"]'),
    );
    return Boolean(stage?.findOne(".text-overflow-tooltip"));
  });
}

async function normalizedBoxes(
  page: Page,
  ids: string[],
  inDialog: boolean,
): Promise<Array<{ id: string; x: number; y: number; w: number; h: number }>> {
  return page.evaluate(
    ({ ids, inDialog }) => {
      const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
      const stages = (konva?.stages ?? []).filter(
        (stage) => Boolean(stage.container().closest('[role="dialog"]')) === inDialog,
      );
      const leftStage = inDialog
        ? stages.find((entry) => {
            const face = entry
              .container()
              .closest("[data-face-role]")
              ?.getAttribute("data-face-role");
            return face?.endsWith("left");
          })
        : undefined;
      const stage = leftStage ?? stages.at(-1);
      if (!stage) return [];
      const raw = ids.flatMap((id) => {
        const node = stage.findOne(`#${id}`);
        if (!node) return [];
        const rect = node.getClientRect({ relativeTo: stage });
        return [{ id, x: rect.x, y: rect.y, w: rect.width, h: rect.height }];
      });
      if (inDialog) {
        const width = (stage as unknown as { width(): number }).width();
        const height = (stage as unknown as { height(): number }).height();
        const role = stage.container().closest("[data-face-role]")?.getAttribute("data-face-role");
        const factor = role?.endsWith("left") || role?.endsWith("right") ? 0.5 : 1;
        if (width < 1 || height < 1) return [];
        return raw.map((box) => ({
          ...box,
          x: (box.x / width) * factor,
          y: box.y / height,
          w: (box.w / width) * factor,
          h: box.h / height,
        }));
      }
      const root = document.querySelector('[role="application"]');
      const trim = root ? JSON.parse((root as HTMLElement).dataset.trimRect ?? "null") : null;
      if (!trim || trim.w < 1) return [];
      return raw.map((box) => ({
        ...box,
        x: (box.x - trim.x) / trim.w,
        y: (box.y - trim.y) / trim.h,
        w: box.w / trim.w,
        h: box.h / trim.h,
      }));
    },
    { ids, inDialog },
  );
}

async function openPreviewAtSpread1(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: /Preview of/ });
  await preview.getByRole("button", { name: "Next spread" }).click();
  await expect(preview.getByRole("button", { name: /currently Page/ })).toBeVisible();
  await expect(preview).toHaveAttribute("data-transition", "none");
  await page.waitForTimeout(150);
  return preview;
}

async function expectParity(page: Page, ids: string[], width: number): Promise<void> {
  const editorBoxes = await normalizedBoxes(page, ids, false);
  expect(editorBoxes).toHaveLength(ids.length);
  const preview = await openPreviewAtSpread1(page);
  const previewBoxes = await normalizedBoxes(page, ids, true);
  expect(previewBoxes).toHaveLength(ids.length);
  for (const box of editorBoxes) {
    const counterpart = previewBoxes.find((entry) => entry.id === box.id);
    expect(counterpart, box.id).toBeDefined();
    expect(Math.abs((box.x - counterpart!.x) * width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((box.y - counterpart!.y) * width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((box.w - counterpart!.w) * width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((box.h - counterpart!.h) * width)).toBeLessThanOrEqual(0.5);
  }
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
}

test("manual photo and shape transforms survive undo, redo, reload and preview", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const projectId = await createProjectWithPhotos(page, 2, { pageCount: 12, binding: "layflat" });
  await page
    .getByRole("button", { name: /Pages 1/ })
    .first()
    .click();
  await page.getByRole("tab", { name: "Images" }).click();
  await page.locator("#editor-panel-images li > button").first().click();
  const beforePhoto = await waitForSaved(page, projectId);
  const photo = beforePhoto.document.spreads[0]!.elements.filter(
    (element) => element.type === "photo-frame",
  ).at(-1)!;

  await dragHandle(page, ".bottom-left", -110, 70);
  const afterPhoto = await waitForSaved(page, projectId);
  const resizedPhoto = afterPhoto.document.spreads[0]!.elements.find(
    (element) => element.id === photo.id,
  )!;
  expect(resizedPhoto.w).toBeGreaterThan(photo.w + 20);
  expect(resizedPhoto.h).toBeGreaterThan(photo.h + 10);
  await expect.poll(() => nodeScale(page, photo.id)).toEqual({ x: 1, y: 1 });

  await dragHandle(page, ".rotater", -80, 40);
  await page.waitForTimeout(800);
  const rotatedPhoto = await waitForSaved(page, projectId);
  const photoRotated = rotatedPhoto.document.spreads[0]!.elements.find(
    (element) => element.id === photo.id,
  )!;
  expect(Math.abs(photoRotated.rotation)).toBeGreaterThan(5);
  expect(photoRotated.w).toBeCloseTo(resizedPhoto.w, 3);
  expect(photoRotated.h).toBeCloseTo(resizedPhoto.h, 3);

  await page.getByRole("button", { name: "Add rectangle" }).click();
  const afterShape = await waitForSaved(page, projectId);
  const shape = afterShape.document.spreads[0]!.elements.find(
    (element) => element.type === "shape",
  )!;
  await dragHandle(page, ".bottom-left", -90, 50);
  const shaped = await waitForSaved(page, projectId);
  const resizedShape = shaped.document.spreads[0]!.elements.find(
    (element) => element.id === shape.id,
  )!;
  expect(resizedShape.w).toBeGreaterThan(shape.w + 20);
  expect(resizedShape.h).toBeGreaterThan(shape.h + 10);
  await expect.poll(() => nodeScale(page, shape.id)).toEqual({ x: 1, y: 1 });

  const ids = [photo.id, shape.id];
  await expectParity(page, ids, 1280);

  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  const undone = await waitForSaved(page, projectId);
  const undoneShape = undone.document.spreads[0]!.elements.find(
    (element) => element.id === shape.id,
  )!;
  expect(undoneShape.w).toBeCloseTo(shape.w, 3);
  await page.keyboard.press("Control+Shift+z");
  await page.waitForTimeout(300);
  const redone = await waitForSaved(page, projectId);
  expect(
    redone.document.spreads[0]!.elements.find((element) => element.id === shape.id)!.w,
  ).toBeCloseTo(resizedShape.w, 3);

  await page.setViewportSize({ width: 768, height: 1000 });
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await expectParity(page, ids, 768);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await expectParity(page, ids, 390);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  const tour = page.getByRole("dialog", { name: /Welcome to your book/i });
  if (await tour.isVisible().catch(() => false)) {
    await tour.getByRole("button", { name: "Skip tour" }).click();
  }
  await page
    .getByRole("button", { name: /Pages 1/ })
    .first()
    .click();
  await waitForSaved(page, projectId);
  await expectParity(page, ids, 1280);
  const reloaded = await readSnapshot(page, projectId);
  expect(
    reloaded?.document.spreads[0]!.elements.find((entry) => entry.id === photo.id)?.w,
  ).toBeCloseTo(photoRotated.w, 3);
});

for (const binding of ["hardcover", "wireo"] as const) {
  test(`manual photo parity at 1280 for ${binding}`, async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page, 1, { pageCount: 12, binding });
    await page
      .getByRole("button", { name: /Pages 1/ })
      .first()
      .click();
    await page.getByRole("tab", { name: "Images" }).click();
    await page.locator("#editor-panel-images li > button").first().click();
    const before = await waitForSaved(page, projectId);
    const photo = before.document.spreads[0]!.elements.filter(
      (element) => element.type === "photo-frame",
    ).at(-1)!;
    await dragHandle(page, ".bottom-left", -110, 70);
    const after = await waitForSaved(page, projectId);
    expect(
      after.document.spreads[0]!.elements.find((element) => element.id === photo.id)!.w,
    ).toBeGreaterThan(photo.w + 10);
    await expect.poll(() => nodeScale(page, photo.id)).toEqual({ x: 1, y: 1 });
    await expectParity(page, [photo.id], 1280);
  });
}

async function dragGrip(page: Page, grip: string, dx: number, dy: number): Promise<void> {
  const handle = page.getByTestId(`text-grip-${grip}`);
  const box = await handle.boundingBox();
  if (!box) throw new Error(`Missing ${grip} grip`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(400);
}

async function textWidth(page: Page, projectId: string, id: string): Promise<number> {
  const snapshot = await readSnapshot(page, projectId);
  const element = snapshot?.document.spreads
    .flatMap((spread) => spread.elements)
    .find((entry) => entry.id === id);
  return element?.w ?? 0;
}

async function textHeight(page: Page, projectId: string, id: string): Promise<number> {
  const snapshot = await readSnapshot(page, projectId);
  const element = snapshot?.document.spreads
    .flatMap((spread) => spread.elements)
    .find((entry) => entry.id === id);
  return element?.h ?? 0;
}

async function textFontSize(page: Page, projectId: string, id: string): Promise<number> {
  const snapshot = await readSnapshot(page, projectId);
  const element = snapshot?.document.spreads
    .flatMap((spread) => spread.elements)
    .find((entry) => entry.id === id);
  return element?.type === "text" ? element.style.fontSizePt : 0;
}

async function textMetrics(page: Page, id: string) {
  return page.evaluate((id) => {
    const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
    const stage = (konva?.stages ?? []).find(
      (entry) => !entry.container().closest('[role="dialog"]'),
    );
    const group = stage?.findOne(`#${id}`);
    const text = group?.find("Text")[0] as unknown as
      { fontSize(): number; height(): number; textArr?: unknown[] } | undefined;
    return {
      fontSize: text?.fontSize() ?? 0,
      height: text?.height() ?? 0,
      lines: text?.textArr?.length ?? 0,
      measureHeight:
        (group?.find("Text")[1] as unknown as { height(): number } | undefined)?.height() ?? 0,
      textCount: group?.find("Text").length ?? 0,
      overflowMarkers: stage?.find(".text-overflow-marker").length ?? 0,
      tooltips: stage?.find(".text-overflow-tooltip").length ?? 0,
    };
  }, id);
}

test("text edge and corner grips, overflow, auto-grow, toolbar and keyboard resize", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const projectId = await createProjectWithPhotos(page, 1, { pageCount: 12 });
  await page
    .getByRole("button", { name: /Pages 1/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Add text" }).click();
  await page
    .getByLabel("Edit text on canvas")
    .fill(
      "A long line of text that must wrap inside its box without stretching any glyphs at all. ".repeat(
        4,
      ),
    );
  await page.keyboard.press("Escape");
  const before = await waitForSaved(page, projectId);
  const text = before.document.spreads[0]!.elements.find((element) => element.type === "text")!;
  if (text.type !== "text") throw new Error("text missing");
  await page.locator('[role="application"]').focus();
  for (let index = 0; index < 12; index += 1) await page.keyboard.press("Shift+ArrowLeft");
  await page.waitForTimeout(400);

  await expect(page.getByTestId("text-transform-overlay")).toBeVisible();
  await expect(page.getByTestId("text-toolbar")).toBeVisible();
  await expect(page.locator('[data-testid^="text-grip-"]')).toHaveCount(8);
  await expect(page.getByTestId("text-toolbar")).toHaveAttribute("data-placement", /above|below/);
  await expect(
    page.getByTestId("text-toolbar").getByRole("checkbox", { name: "Auto-grow height" }),
  ).toBeVisible();
  expect((await textMetrics(page, text.id)).overflowMarkers).toBe(1);
  const marker = await overflowMarkerPoint(page);
  if (!marker) throw new Error("overflow marker missing");
  await page.mouse.move(marker.x, marker.y);
  await expect.poll(() => hasOverflowTooltip(page)).toBe(true);
  await page.mouse.move(marker.x - 120, marker.y - 60);

  const beforeFont = (await textMetrics(page, text.id)).fontSize;
  await dragGrip(page, "right", 80, 0);
  await expect.poll(() => textWidth(page, projectId, text.id)).toBeGreaterThan(text.w + 20);
  const edgeWide = await waitForSaved(page, projectId);
  const wide = edgeWide.document.spreads[0]!.elements.find((element) => element.id === text.id)!;
  if (wide.type !== "text") throw new Error("text missing");
  expect(wide.w).toBeGreaterThan(text.w + 20);
  expect(wide.h).toBeCloseTo(text.h, 3);
  expect(wide.style.fontSizePt).toBeCloseTo(text.style.fontSizePt, 3);
  expect((await textMetrics(page, text.id)).fontSize).toBeCloseTo(beforeFont, 3);

  await dragGrip(page, "bottom", 0, 60);
  await expect.poll(() => textHeight(page, projectId, text.id)).toBeGreaterThan(wide.h + 20);
  const edgeTall = await waitForSaved(page, projectId);
  const tall = edgeTall.document.spreads[0]!.elements.find((element) => element.id === text.id)!;
  if (tall.type !== "text") throw new Error("text missing");
  expect(tall.h).toBeGreaterThan(wide.h + 20);
  expect(tall.w).toBeCloseTo(wide.w, 3);
  expect(tall.style.fontSizePt).toBeCloseTo(wide.style.fontSizePt, 3);

  const ratio = tall.w / tall.h;
  await dragGrip(page, "bottom-right", 70, 50);
  await expect
    .poll(() => textFontSize(page, projectId, text.id))
    .toBeGreaterThan(tall.style.fontSizePt);
  const cornered = await waitForSaved(page, projectId);
  const corner = cornered.document.spreads[0]!.elements.find((element) => element.id === text.id)!;
  if (corner.type !== "text") throw new Error("text missing");
  expect(corner.style.fontSizePt).toBeGreaterThan(tall.style.fontSizePt);
  expect(corner.w / corner.h).toBeCloseTo(ratio, 1);
  await expect.poll(() => textMetrics(page, text.id)).toMatchObject({ overflowMarkers: 0 });

  await dragHandle(page, ".rotater", 60, 40);
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      return (
        snapshot?.document.spreads[0]!.elements.find((entry) => entry.id === text.id)?.rotation ?? 0
      );
    })
    .toBeGreaterThan(5);
  const rotatedSnapshot = await waitForSaved(page, projectId);
  const rotated = rotatedSnapshot.document.spreads[0]!.elements.find(
    (element) => element.id === text.id,
  )!;
  if (rotated.type !== "text") throw new Error("text missing");
  await page.locator('[role="application"]').focus();
  for (let index = 0; index < 10; index += 1) await page.keyboard.press("Shift+ArrowLeft");
  await page.waitForTimeout(400);
  await dragGrip(page, "right", 50, 0);
  await expect.poll(() => textWidth(page, projectId, text.id)).toBeGreaterThan(rotated.w + 10);
  const rotatedWideSnapshot = await waitForSaved(page, projectId);
  const rotatedWide = rotatedWideSnapshot.document.spreads[0]!.elements.find(
    (element) => element.id === text.id,
  )!;
  if (rotatedWide.type !== "text") throw new Error("text missing");
  expect(rotatedWide.rotation).toBeCloseTo(rotated.rotation, 2);
  expect(rotatedWide.style.fontSizePt).toBeCloseTo(rotated.style.fontSizePt, 3);

  await page.locator('[role="application"]').focus();
  const widthBeforeKeys = rotatedWide.w;
  const heightBeforeKeys = rotatedWide.h;
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(() => textWidth(page, projectId, text.id)).toBeCloseTo(widthBeforeKeys + 1, 1);
  const keyWide = await waitForSaved(page, projectId);
  expect(
    keyWide.document.spreads[0]!.elements.find((element) => element.id === text.id)!.w,
  ).toBeCloseTo(widthBeforeKeys + 1, 2);
  await page.keyboard.press("Shift+Alt+ArrowDown");
  await expect
    .poll(() => textHeight(page, projectId, text.id))
    .toBeCloseTo(heightBeforeKeys + 10, 1);
  const keyTall = await waitForSaved(page, projectId);
  expect(
    keyTall.document.spreads[0]!.elements.find((element) => element.id === text.id)!.h,
  ).toBeCloseTo(heightBeforeKeys + 10, 2);

  const autoGrow = page
    .getByTestId("text-toolbar")
    .getByRole("checkbox", { name: "Auto-grow height" });
  await autoGrow.check();
  await expect
    .poll(
      async () => {
        const snapshot = await waitForSaved(page, projectId);
        const element = snapshot.document.spreads[0]!.elements.find(
          (entry) => entry.id === text.id,
        );
        return element?.h ?? 0;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(10);
  await expect.poll(() => textMetrics(page, text.id)).toMatchObject({ overflowMarkers: 0 });
  await autoGrow.uncheck();

  await page.locator('[role="application"]').focus();
  for (let index = 0; index < 16; index += 1) await page.keyboard.press("Shift+ArrowDown");
  await page.waitForTimeout(300);
  await expect(page.getByTestId("text-toolbar")).toHaveAttribute("data-placement", "above");
  for (let index = 0; index < 32; index += 1) await page.keyboard.press("Shift+ArrowUp");
  await page.waitForTimeout(300);
  await expect(page.getByTestId("text-toolbar")).toHaveAttribute("data-placement", "below");

  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: /Preview of/ });
  await expect(preview.locator('[data-testid="text-transform-overlay"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("Amharic text wraps at the Ethiopic separator without stretching", async ({ page }) => {
  test.setTimeout(180_000);
  const projectId = await createProjectWithPhotos(page, 1, { pageCount: 12 });
  await page
    .getByRole("button", { name: /Pages 1/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Edit text on canvas").fill("የእናቴ ታሪክ፡በቤት ውስጥ፡በደስታ እና በፍቅር፡የምናስታውሰው ትዝታ");
  await page.keyboard.press("Escape");
  const before = await waitForSaved(page, projectId);
  const text = before.document.spreads[0]!.elements.find((element) => element.type === "text")!;
  if (text.type !== "text") throw new Error("text missing");
  await page.locator('[role="application"]').focus();
  for (let index = 0; index < 12; index += 1) await page.keyboard.press("Shift+ArrowLeft");
  await page.waitForTimeout(400);
  const metrics = await textMetrics(page, text.id);
  expect(metrics.lines).toBeGreaterThan(1);
  const font = metrics.fontSize;
  await dragGrip(page, "right", 50, 0);
  await expect.poll(() => textWidth(page, projectId, text.id)).toBeGreaterThan(text.w + 10);
  const after = await waitForSaved(page, projectId);
  const resized = after.document.spreads[0]!.elements.find((element) => element.id === text.id)!;
  if (resized.type !== "text") throw new Error("text missing");
  expect(resized.w).toBeGreaterThan(text.w + 10);
  expect(resized.style.fontSizePt).toBeCloseTo(text.style.fontSizePt, 3);
  expect((await textMetrics(page, text.id)).fontSize).toBeCloseTo(font, 3);
  expect((await textMetrics(page, text.id)).lines).toBeGreaterThan(1);
});

test("text outline, grips and toolbar work at 390 px without entering the preview", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const projectId = await createProjectWithPhotos(page, 1, { pageCount: 12 });
  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Edit text on canvas").fill("Resize this text on a phone.");
  await page.keyboard.press("Escape");
  const before = await waitForSaved(page, projectId);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const text = before.document.spreads[0]!.elements.find((element) => element.type === "text")!;
  if (text.type !== "text") throw new Error("text missing");
  await expect(page.getByTestId("text-transform-overlay")).toBeVisible();
  await expect(page.getByTestId("text-toolbar")).toBeVisible();
  await expect(page.getByTestId("text-toolbar")).toHaveAttribute("data-placement", /above|below/);
  const left = await page.getByTestId("text-grip-left").boundingBox();
  const right = await page.getByTestId("text-grip-right").boundingBox();
  expect(left?.width).toBeGreaterThanOrEqual(44);
  expect(left?.height).toBeGreaterThanOrEqual(44);
  expect(right?.width).toBeGreaterThanOrEqual(44);
  await dragGrip(page, "left", -40, 0);
  const after = await waitForSaved(page, projectId);
  expect(
    after.document.spreads[0]!.elements.find((element) => element.id === text.id)!.w,
  ).toBeGreaterThan(text.w + 5);
  await page.screenshot({
    path: "docs/screenshots/phase-5-fixes-3/after/390/text-outline-grips-390.png",
    fullPage: false,
  });
  await expectNoSeriousAxeViolations(page);
});
