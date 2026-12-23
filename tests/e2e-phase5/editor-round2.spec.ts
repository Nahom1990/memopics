import { expect, test } from "@playwright/test";
import sharp from "sharp";

import {
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  forceSave,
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
  x(): number;
  y(): number;
  width(): number;
  height(): number;
  visible(value?: boolean): boolean;
  draw(): void;
}

test("photo position sliders move, persist and undo as one drag", async ({ page }) => {
  test.setTimeout(180_000);
  const projectId = await createProjectWithPhotos(page, 2);
  await page.getByRole("tab", { name: "Images" }).click();
  await page.locator("#editor-panel-images li > button").first().click();
  const panX = page.getByLabel("Pan across");
  const zoom = page.getByRole("slider", { name: "Zoom", exact: true });
  await expect(panX).toBeVisible();
  await expect(panX).toBeDisabled();
  await zoom.focus();
  for (let step = 0; step < 10; step += 1) await page.keyboard.press("ArrowRight");
  await expect(panX).not.toBeDisabled();

  const canvas = page.locator('[role="application"] canvas').first();
  const beforeShot = await canvas.screenshot();
  const before = await waitForSaved(page, projectId);
  const frameBefore = before.document.spreads[0]?.elements
    .filter((element) => element.type === "photo-frame")
    .at(-1);
  if (frameBefore?.type !== "photo-frame") throw new Error("No photo frame");

  await panX.click({ position: { x: 130, y: 18 } });
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = snapshot?.document.spreads[0]?.elements
        .filter((element) => element.type === "photo-frame")
        .at(-1);
      return frame?.type === "photo-frame" ? frame.crop.panX : null;
    })
    .not.toBe(frameBefore.crop.panX);
  const moved = await waitForSaved(page, projectId);
  const frameMoved = moved.document.spreads[0]?.elements
    .filter((element) => element.type === "photo-frame")
    .at(-1);
  if (frameMoved?.type !== "photo-frame") throw new Error("No moved frame");
  expect(frameMoved.crop.panX).toBeGreaterThan(0.5);
  const afterShot = await canvas.screenshot();

  const beforeImage = await sharp(beforeShot).raw().toBuffer({ resolveWithObject: true });
  const afterImage = await sharp(afterShot).raw().toBuffer({ resolveWithObject: true });
  let changed = 0;
  for (let index = 0; index < beforeImage.data.length; index += 1) {
    if (Math.abs(beforeImage.data[index]! - afterImage.data[index]!) > 8) changed += 1;
  }
  expect(changed).toBeGreaterThan(1000);

  await page.reload();
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await waitForSaved(page, projectId);
  const reloaded = await readSnapshot(page, projectId);
  const frameReloaded = reloaded.document.spreads[0]?.elements
    .filter((element) => element.type === "photo-frame")
    .at(-1);
  expect(frameReloaded?.type === "photo-frame" ? frameReloaded.crop.panX : null).toBeCloseTo(
    frameMoved.crop.panX,
    2,
  );

  await page.getByRole("tab", { name: "Images" }).click();
  await page.locator("#editor-panel-images li > button").first().click();
  await expect(panX).toBeVisible();
  await expect(panX).toBeDisabled();
  await zoom.focus();
  for (let step = 0; step < 10; step += 1) await page.keyboard.press("ArrowRight");
  await expect(panX).not.toBeDisabled();
  await waitForSaved(page, projectId);
  const sliderBox = await panX.boundingBox();
  if (!sliderBox) throw new Error("No slider box");
  const startX = sliderBox.x + sliderBox.width * 0.8;
  const endX = sliderBox.x + sliderBox.width * 0.2;
  const y = sliderBox.y + sliderBox.height / 2;
  const undoBefore = await waitForSaved(page, projectId);
  const frameUndoBefore = undoBefore.document.spreads[0]?.elements
    .filter((element) => element.type === "photo-frame")
    .at(-1);
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(endX, y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = snapshot?.document.spreads[0]?.elements
        .filter((element) => element.type === "photo-frame")
        .at(-1);
      return frame?.type === "photo-frame" ? frame.crop.panX : null;
    })
    .not.toBe(frameUndoBefore?.type === "photo-frame" ? frameUndoBefore.crop.panX : null);
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = snapshot?.document.spreads[0]?.elements
        .filter((element) => element.type === "photo-frame")
        .at(-1);
      return frame?.type === "photo-frame" ? frame.crop.panX : null;
    })
    .toBeCloseTo(frameUndoBefore?.type === "photo-frame" ? frameUndoBefore.crop.panX : 0.5, 1);
  await zoom.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = snapshot?.document.spreads[0]?.elements
        .filter((element) => element.type === "photo-frame")
        .at(-1);
      return frame?.type === "photo-frame" ? frame.crop.zoom : null;
    })
    .toBeGreaterThan(1);
});

test("preview and canvas share one scene at 1280, 768 and 360", async ({ page }) => {
  test.setTimeout(240_000);
  const projectId = await createProjectWithPhotos(page, 3, { pageCount: 12 });
  await page
    .getByRole("button", { name: /Pages 1/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Edit text on canvas").fill("A shared scene");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Edit text on canvas").fill("የእናቴ ታሪክ");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add rectangle" }).click();
  await page.keyboard.press("Escape");
  const snapshot = await waitForSaved(page, projectId);
  const ids = snapshot.document.spreads[0]!.elements.map((element) => element.id);

  await page.getByRole("button", { name: "Guides on" }).click();
  await page.evaluate(() => {
    const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
    for (const stage of konva?.stages ?? []) {
      if (stage.container().closest('[role="dialog"]')) continue;
      for (const selector of [".dpi-badge", ".page-border", ".gutter-guide"]) {
        for (const node of stage.find(selector)) node.visible(false);
      }
      stage.draw();
    }
  });

  async function boxes(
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
        return ids.flatMap((id) => {
          const node = stage.findOne(`#${id}`);
          if (!node) return [];
          const rect = node.getClientRect({ relativeTo: stage });
          return [
            {
              id,
              x: rect.x,
              y: rect.y,
              w: rect.width,
              h: rect.height,
            },
          ];
        });
      },
      { ids, inDialog },
    );
  }

  async function normalizedBoxes(
    inDialog: boolean,
  ): Promise<Array<{ id: string; x: number; y: number; w: number; h: number }>> {
    const raw = await boxes(inDialog);
    if (inDialog) {
      const stage = await page.evaluate(() => {
        const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
        const stages = (konva?.stages ?? []).filter((entry) =>
          entry.container().closest('[role="dialog"]'),
        );
        const left = stages.find((entry) => {
          const face = entry
            .container()
            .closest("[data-face-role]")
            ?.getAttribute("data-face-role");
          return face?.endsWith("left");
        });
        const stage = left ?? stages[0];
        if (!stage) return null;
        const role = stage.container().closest("[data-face-role]")?.getAttribute("data-face-role");
        return {
          width: stage.width(),
          height: stage.height(),
          half: Boolean(role?.endsWith("left") || role?.endsWith("right")),
        };
      });
      if (!stage || stage.width < 1) return [];
      const factor = stage.half ? 0.5 : 1;
      return raw.map((box) => ({
        ...box,
        x: (box.x / stage.width) * factor,
        y: box.y / stage.height,
        w: (box.w / stage.width) * factor,
        h: box.h / stage.height,
      }));
    }
    const trim = await page.evaluate(() => {
      const root = document.querySelector('[role="application"]');
      if (!root) return null;
      const rect = JSON.parse((root as HTMLElement).dataset.trimRect ?? "null");
      const stage = (
        (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva?.stages ?? []
      ).find((entry) => !entry.container().closest('[role="dialog"]'));
      if (!rect || !stage) return null;
      return {
        x: rect.x - stage.x(),
        y: rect.y - stage.y(),
        w: rect.w,
        h: rect.h,
      };
    });
    if (!trim || trim.w < 1) return [];
    return raw.map((box) => ({
      ...box,
      x: (box.x - trim.x) / trim.w,
      y: (box.y - trim.y) / trim.h,
      w: box.w / trim.w,
      h: box.h / trim.h,
    }));
  }

  async function captureEditor(): Promise<Buffer> {
    const clip = await page.evaluate(() => {
      const root = document.querySelector('[role="application"]');
      if (!root) return null;
      const rect = JSON.parse((root as HTMLElement).dataset.trimRect ?? "null");
      const bounds = root.getBoundingClientRect();
      if (!rect) return null;
      return {
        x: Math.round(bounds.left + rect.x),
        y: Math.round(bounds.top + rect.y),
        width: Math.round(rect.w),
        height: Math.round(rect.h),
      };
    });
    if (!clip || clip.width < 1 || clip.height < 1) throw new Error("No editor trim rect");
    return page.screenshot({ clip });
  }

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 768, height: 1000 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    const editorImage = await captureEditor();
    const editorBoxes = await normalizedBoxes(false);
    expect(editorBoxes).toHaveLength(ids.length);

    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const preview = page.getByRole("dialog", { name: /Preview of/ });
    await preview.getByRole("button", { name: "Next spread" }).click();
    await expect(preview.getByRole("button", { name: /currently Pages 1–2/ })).toBeVisible();
    await expect(preview).toHaveAttribute("data-transition", "none");
    await page.waitForTimeout(150);
    const previewBoxes = await normalizedBoxes(true);
    expect(previewBoxes).toHaveLength(ids.length);
    for (const box of editorBoxes) {
      const counterpart = previewBoxes.find((entry) => entry.id === box.id);
      expect(counterpart, box.id).toBeDefined();
      expect(Math.abs((box.x - counterpart!.x) * viewport.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((box.y - counterpart!.y) * viewport.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((box.w - counterpart!.w) * viewport.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((box.h - counterpart!.h) * viewport.width)).toBeLessThanOrEqual(0.5);
    }

    const previewHost = preview.locator("[data-book-root]");
    const previewImage = await previewHost.screenshot();
    const resized = await sharp(editorImage)
      .resize(
        (await sharp(previewImage).metadata()).width,
        (await sharp(previewImage).metadata()).height,
        { fit: "fill" },
      )
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const reference = await sharp(previewImage)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let changed = 0;
    let total = 0;
    for (let index = 0; index < Math.min(resized.data.length, reference.data.length); index += 3) {
      total += 1;
      if (
        Math.abs(resized.data[index]! - reference.data[index]!) > 24 ||
        Math.abs(resized.data[index + 1]! - reference.data[index + 1]!) > 24 ||
        Math.abs(resized.data[index + 2]! - reference.data[index + 2]!) > 24
      ) {
        changed += 1;
      }
    }
    expect(changed / total, `pixel diff at ${viewport.width}`).toBeLessThan(0.12);
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    await page.waitForTimeout(200);
  }
});

test("one-photo spread layouts cross the fold, add captions and warn on hardcover", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const projectId = await createProjectWithPhotos(page, 3, { binding: "hardcover", pageCount: 24 });
  await page
    .getByRole("button", { name: /Pages 3/ })
    .first()
    .click();
  await page.getByRole("tab", { name: "Layouts" }).click();
  const panel = page.getByRole("tabpanel", { name: "Layouts" });
  await panel.getByRole("button", { name: "Spread", exact: true }).click();
  await panel.getByLabel("Filter by photo count").selectOption("1");
  for (const name of [
    "1 photo · Full bleed",
    "1 photo · Inset",
    "1 photo · Panorama with caption",
    "1 photo · Full bleed with overlay",
    "1 photo · Left heavy with caption",
    "1 photo · Right heavy with caption",
  ]) {
    await expect(panel.getByText(name).first()).toBeVisible();
  }
  await expect(panel.getByText(/crosses the centre fold/i)).toBeVisible();
  const fullBleedTitle = await panel
    .locator("li > button")
    .filter({ hasText: "1 photo · Full bleed with overlay" })
    .first()
    .getAttribute("title");
  expect(fullBleedTitle).toMatch(/Best for photos wider than \d+ px/);
  await panel.getByRole("button", { name: "Dismiss" }).click();
  await expect(panel.getByText(/crosses the centre fold/i)).toBeHidden();

  const fullBleed = panel
    .locator("li > button")
    .filter({ hasText: "1 photo · Full bleed with overlay" })
    .first();
  const before = await waitForSaved(page, projectId);
  await fullBleed.click();
  const snapshot = await forceSave(page, projectId, before.revision);

  const spread = snapshot.document.spreads.find((entry) =>
    entry.elements.some((element) => element.type === "text" && element.content === "Your story"),
  );
  expect(spread).toBeDefined();
  const frames = spread!.elements.filter((element) => element.type === "photo-frame");
  const captions = spread!.elements.filter(
    (element) => element.type === "text" && element.content === "Your story",
  );
  expect(frames).toHaveLength(1);
  expect(captions).toHaveLength(1);
  const fold = snapshot.document.product.trimWidthMm;
  const frame = frames[0]!;
  expect(frame.x).toBeLessThan(fold);
  expect(frame.x + frame.w).toBeGreaterThan(fold);
  const gutterGuideCount = await page.evaluate(() => {
    const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
    return (konva?.stages ?? []).reduce(
      (total, stage) => total + stage.find(".gutter-guide").length,
      0,
    );
  });
  expect(gutterGuideCount).toBeGreaterThan(0);

  await page.reload();
  await page.locator("[data-editor]").waitFor();
  await page.getByRole("tab", { name: "Layouts" }).click();
  await page
    .getByRole("tabpanel", { name: "Layouts" })
    .getByRole("button", { name: "Spread", exact: true })
    .click();
  await expect(page.getByText(/crosses the centre fold/i)).toBeHidden();
});

test("Wire-O hides spread layouts", async ({ page }) => {
  test.setTimeout(180_000);
  await createProjectWithPhotos(page, 2, { binding: "wireo", pageCount: 24 });
  await page.getByRole("tab", { name: "Layouts" }).click();
  const panel = page.getByRole("tabpanel", { name: "Layouts" });
  await expect(panel.getByRole("button", { name: "Spread", exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "One page", exact: true })).toBeVisible();
});

test("photo sort and filter controls apply immediately, announce and persist", async ({ page }) => {
  test.setTimeout(180_000);
  await createProjectWithPhotos(page, 5);
  await page.getByRole("tab", { name: "Images" }).click();
  const panel = page.getByRole("tabpanel", { name: "Images" });
  const sort = panel.getByLabel("Sort photos");
  const direction = panel.getByRole("button", { name: "Sort descending" });
  await expect(sort).toHaveValue("added");
  await expect(direction).toBeVisible();

  const filter = panel.getByLabel("Filter photos");
  const optionTexts = await filter.locator("option").allTextContents();
  expect(optionTexts.join(" ")).toContain("All (5)");
  expect(optionTexts.join(" ")).toContain("Unused (");
  expect(optionTexts.join(" ")).toContain("Used (");
  expect(optionTexts.join(" ")).toContain("Warnings (");
  expect(optionTexts.join(" ")).toContain("Portrait (");
  expect(optionTexts.join(" ")).toContain("Landscape (");

  await sort.selectOption("name");
  await expect(panel.getByRole("status")).toContainText("Sorted by File name");
  const namesAsc = await panel.locator("li > button span.sr-only").allTextContents();
  expect(namesAsc.length).toBe(5);
  expect(
    [...namesAsc].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
  ).toEqual(namesAsc);
  await panel.getByRole("button", { name: "Sort ascending" }).click();
  const namesDesc = await panel.locator("li > button span.sr-only").allTextContents();
  expect(namesDesc).toEqual([...namesAsc].reverse());

  const unusedCount = Number(optionTexts.join(" ").match(/Unused \((\d+)\)/)?.[1] ?? 0);
  await filter.selectOption("unused");
  await expect(panel.locator("li")).toHaveCount(unusedCount);
  await panel.getByLabel("Hide used").check();
  await expect(panel.locator("li")).toHaveCount(unusedCount);
  await filter.selectOption("all");
  await expect(panel.locator("li")).toHaveCount(unusedCount);

  await page.reload();
  await page.locator("[data-editor]").waitFor();
  await page.getByRole("tab", { name: "Images" }).click();
  const reloadedPanel = page.getByRole("tabpanel", { name: "Images" });
  await expect(reloadedPanel.getByLabel("Sort photos")).toHaveValue("name");
  await expect(reloadedPanel.getByLabel("Filter photos")).toHaveValue("all");
  await expect(reloadedPanel.getByLabel("Hide used")).not.toBeChecked();
  await expectNoSeriousAxeViolations(page);
});

test("phone editor exposes 44px crop controls without scrolling the page", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const projectId = await createProjectWithPhotos(page, 2);
  await page.getByRole("tab", { name: "Images" }).click();
  const images = page.getByRole("dialog", { name: "Images" });
  await images.locator("li > button").first().click();
  await images.getByRole("button", { name: "Close" }).click();
  await page
    .getByRole("toolbar", { name: "Selection tools" })
    .getByRole("button", { name: "Edit" })
    .click();
  const panX = page.getByLabel("Pan across");
  const panY = page.getByLabel("Pan down");
  const zoom = page.getByRole("slider", { name: "Zoom", exact: true });
  await expect(panX).toBeVisible();
  await expect(panX).toBeDisabled();
  await zoom.focus();
  for (let step = 0; step < 10; step += 1) await page.keyboard.press("ArrowRight");
  await expect(panX).not.toBeDisabled();
  await waitForSaved(page, projectId);
  const box = await panX.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect((await panY.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const before = await waitForSaved(page, projectId);
  const selectedFrameId = await page
    .locator("[data-photo-element-id]")
    .first()
    .getAttribute("data-photo-element-id");
  if (!selectedFrameId) throw new Error("No selected photo frame id");
  const frameBefore = before.document.spreads
    .flatMap((spread) => spread.elements)
    .find((element) => element.id === selectedFrameId);
  expect(frameBefore?.type).toBe("photo-frame");
  await panX.focus();
  await page.keyboard.press("ArrowRight");
  await expect(panX).toHaveAttribute("aria-valuetext", /51%/);
  await panX.blur();
  const after = await forceSave(page, projectId, before.revision);
  const movedFrame = after.document.spreads
    .flatMap((spread) => spread.elements)
    .find((element) => element.id === selectedFrameId);
  expect(movedFrame?.type === "photo-frame" ? movedFrame.crop.panX : 0).toBeGreaterThan(
    frameBefore?.type === "photo-frame" ? frameBefore.crop.panX : 1,
  );
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

  await page.reload();
  await page.locator("[data-editor]").waitFor();
  const reloaded = await waitForSaved(page, projectId);
  const frameReloaded = reloaded.document.spreads
    .flatMap((spread) => spread.elements)
    .find((element) => element.id === selectedFrameId);
  expect(frameReloaded?.type === "photo-frame" ? frameReloaded.crop.panX : null).toBeGreaterThan(
    frameBefore?.type === "photo-frame" ? frameBefore.crop.panX : 1,
  );
});

for (const binding of ["layflat", "wireo"] as const) {
  test(`preview matches canvas for ${binding} binding at three viewports`, async ({ page }) => {
    test.setTimeout(240_000);
    const projectId = await createProjectWithPhotos(page, 2, { binding, pageCount: 24 });
    await page
      .getByRole("button", { name: /Pages 1/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Guides on" }).click();
    const snapshot = await waitForSaved(page, projectId);
    const ids = snapshot.document.spreads[0]!.elements.map((element) => element.id);

    await page.evaluate(() => {
      const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
      for (const stage of konva?.stages ?? []) {
        for (const node of stage.find(".dpi-badge")) node.visible(false);
        for (const node of stage.find(".page-border")) node.visible(false);
        stage.draw();
      }
    });

    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 768, height: 1000 },
      { width: 360, height: 800 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(350);
      await page.keyboard.press("Escape");
      const editorBoxes = await page.evaluate(
        ({ ids }) => {
          const root = document.querySelector('[role="application"]');
          const trim = JSON.parse((root as HTMLElement).dataset.trimRect ?? "null");
          const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
          const stage = (konva?.stages ?? []).find(
            (entry) => !entry.container().closest('[role="dialog"]'),
          );
          if (!trim || !stage) return [];
          return ids.flatMap((id) => {
            const node = stage.findOne(`#${id}`);
            if (!node) return [];
            const rect = node.getClientRect({ relativeTo: stage });
            return [
              {
                id,
                x: (rect.x - (trim.x - stage.x())) / trim.w,
                y: (rect.y - (trim.y - stage.y())) / trim.h,
                w: rect.width / trim.w,
                h: rect.height / trim.h,
              },
            ];
          });
        },
        { ids },
      );

      const clip = await page.evaluate(() => {
        const root = document.querySelector('[role="application"]');
        if (!root) return null;
        const rect = JSON.parse((root as HTMLElement).dataset.trimRect ?? "null");
        const bounds = root.getBoundingClientRect();
        if (!rect) return null;
        return {
          x: Math.round(bounds.left + rect.x),
          y: Math.round(bounds.top + rect.y),
          width: Math.round(rect.w),
          height: Math.round(rect.h),
        };
      });
      if (!clip || clip.width < 1 || clip.height < 1) throw new Error("No editor trim rect");
      const editorImage = await page.screenshot({ clip });

      await page.getByRole("button", { name: "Preview", exact: true }).click();
      const preview = page.getByRole("dialog", { name: /Preview of/ });
      await preview.getByRole("button", { name: "Next spread" }).click();
      await expect(preview.getByRole("button", { name: /currently Page/ })).toBeVisible();
      await expect(preview).toHaveAttribute("data-transition", "none");
      await page.waitForTimeout(150);
      const previewBoxes = await page.evaluate(
        ({ ids }) => {
          const konva = (window as unknown as { Konva?: { stages?: KonvaNode[] } }).Konva;
          const stages = (konva?.stages ?? []).filter((entry) =>
            entry.container().closest('[role="dialog"]'),
          );
          const left = stages.find((entry) => {
            const face = entry
              .container()
              .closest("[data-face-role]")
              ?.getAttribute("data-face-role");
            return face?.endsWith("left");
          });
          const stage = left ?? stages[0];
          if (!stage) return [];
          const role = stage
            .container()
            .closest("[data-face-role]")
            ?.getAttribute("data-face-role");
          const factor = role?.endsWith("left") || role?.endsWith("right") ? 0.5 : 1;
          return ids.flatMap((id) => {
            const node = stage.findOne(`#${id}`);
            if (!node) return [];
            const rect = node.getClientRect({ relativeTo: stage });
            return [
              {
                id,
                x: (rect.x / stage.width()) * factor,
                y: rect.y / stage.height(),
                w: (rect.width / stage.width()) * factor,
                h: rect.height / stage.height(),
              },
            ];
          });
        },
        { ids },
      );
      expect(editorBoxes).toHaveLength(ids.length);
      expect(previewBoxes).toHaveLength(ids.length);
      for (const box of editorBoxes) {
        const counterpart = previewBoxes.find((entry) => entry.id === box.id);
        expect(counterpart, box.id).toBeDefined();
        expect(Math.abs((box.x - counterpart!.x) * viewport.width)).toBeLessThanOrEqual(0.5);
        expect(Math.abs((box.y - counterpart!.y) * viewport.width)).toBeLessThanOrEqual(0.5);
        expect(Math.abs((box.w - counterpart!.w) * viewport.width)).toBeLessThanOrEqual(0.5);
        expect(Math.abs((box.h - counterpart!.h) * viewport.width)).toBeLessThanOrEqual(0.5);
      }
      const previewImage = await preview.locator("[data-book-root]").screenshot();
      const previewMeta = await sharp(previewImage).metadata();
      const resized = await sharp(editorImage)
        .resize(previewMeta.width, previewMeta.height, { fit: "fill" })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const reference = await sharp(previewImage)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let changed = 0;
      let total = 0;
      for (
        let index = 0;
        index < Math.min(resized.data.length, reference.data.length);
        index += 3
      ) {
        total += 1;
        if (
          Math.abs(resized.data[index]! - reference.data[index]!) > 24 ||
          Math.abs(resized.data[index + 1]! - reference.data[index + 1]!) > 24 ||
          Math.abs(resized.data[index + 2]! - reference.data[index + 2]!) > 24
        ) {
          changed += 1;
        }
      }
      expect(changed / total, `pixel diff at ${viewport.width}`).toBeLessThan(0.12);
      await page.keyboard.press("Escape");
      await expect(preview).toBeHidden();
    }
  });
}
