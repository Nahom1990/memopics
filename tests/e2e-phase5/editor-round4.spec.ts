import { expect, test, type Page } from "@playwright/test";

import {
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  readSnapshot,
  waitForSaved,
} from "./helpers";

test.setTimeout(240_000);

function frames(document: {
  cover: { elements: Array<{ id: string; type: string }> };
  spreads: Array<{ elements: Array<{ id: string; type: string }> }>;
}) {
  return [document.cover, ...document.spreads]
    .flatMap((spread) => spread.elements)
    .filter((element) => element.type === "photo-frame");
}

async function addImage(page: Page, filename: string): Promise<void> {
  await page.getByRole("tab", { name: "Images" }).click();
  const panel = page.getByRole("tabpanel", { name: "Images" });
  await panel.locator("li").filter({ hasText: filename }).locator("button").first().click();
}

test("Round 4 photo insertion, full photo and customer history", async ({ page }) => {
  const projectId = await createProjectWithPhotos(page, 3, {
    sizes: [
      { width: 3000, height: 2000 },
      { width: 1600, height: 2400 },
      { width: 2000, height: 2000 },
    ],
    pageCount: 20,
  });
  const baseline = await waitForSaved(page, projectId);
  const before = new Set(frames(baseline.document).map((frame) => frame.id));

  await addImage(page, "phase5-2.jpg");
  await waitForSaved(page, projectId);
  await addImage(page, "phase5-1.jpg");
  await waitForSaved(page, projectId);
  await addImage(page, "phase5-0.jpg");
  const withBoth = await waitForSaved(page, projectId);
  const inserted = frames(withBoth.document).filter((frame) => !before.has(frame.id));
  expect(inserted).toHaveLength(3);
  const ratios = inserted.map((frame) => (frame.type === "photo-frame" ? frame.w / frame.h : 0));
  expect(ratios.some((ratio) => Math.abs(ratio - 1.5) < 0.05)).toBe(true);
  expect(ratios.some((ratio) => Math.abs(ratio - 2 / 3) < 0.05)).toBe(true);
  for (const frame of inserted) {
    if (frame.type !== "photo-frame") continue;
    expect(frame.w).toBeLessThanOrEqual(withBoth.document.product.trimWidthMm);
    expect(frame.h).toBeLessThanOrEqual(withBoth.document.product.trimHeightMm);
  }
  const target = inserted.at(-1);
  if (!target || target.type !== "photo-frame") throw new Error("No target photo frame");
  const targetAspect = target.w / target.h;

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "docs/screenshots/round-4/editor-1280.png" });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: "docs/screenshots/round-4/editor-768.png" });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Change the selected portrait's crop, then use the one-step full-photo action.
  const zoom = page.getByRole("slider", { name: "Zoom", exact: true }).first();
  await expect(zoom).toBeVisible();
  await zoom.focus();
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("ArrowRight");
  await expect(zoom).toHaveValue("1.3");
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = frames(snapshot?.document ?? baseline.document).find(
        (entry) => entry.id === target.id,
      );
      return frame?.type === "photo-frame" ? frame.crop.zoom : null;
    })
    .toBeGreaterThan(1);
  await page.getByRole("button", { name: "Show full photo", exact: true }).first().click();
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = frames(snapshot?.document ?? baseline.document).find(
        (entry) => entry.id === target.id,
      );
      return frame?.type === "photo-frame" ? frame.crop.zoom : null;
    })
    .toBe(1);
  const full = await waitForSaved(page, projectId);
  const fullFrame = frames(full.document).find((frame) => frame.id === target.id);
  if (!fullFrame || fullFrame.type !== "photo-frame") throw new Error("Photo disappeared");
  expect(fullFrame.w / fullFrame.h).toBeCloseTo(targetAspect, 2);
  expect(fullFrame.crop.w).toBe(1);

  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = frames(snapshot?.document ?? baseline.document).find(
        (entry) => entry.id === target.id,
      );
      return frame?.type === "photo-frame" ? frame.crop.zoom : null;
    })
    .not.toBe(1);
  await page.keyboard.press("Control+Shift+z");
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      const frame = frames(snapshot?.document ?? baseline.document).find(
        (entry) => entry.id === target.id,
      );
      return frame?.type === "photo-frame" ? frame.crop.zoom : null;
    })
    .toBe(1);
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: "Version history" });
  await expect(history.getByRole("button", { name: /Show full photo/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await waitForSaved(page, projectId);
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeDisabled();
  await expectNoSeriousAxeViolations(page);
});

test("Round 4 cover zones, spine text, preview and phone", async ({ page }) => {
  const projectId = await createProjectWithPhotos(page, 3, {
    sizes: [
      { width: 3000, height: 2000 },
      { width: 1600, height: 2400 },
      { width: 2000, height: 2000 },
    ],
    pageCount: 20,
  });
  await page.getByRole("button", { name: "Cover", exact: true }).click();
  const labels = await page.evaluate(() => {
    const konva = (
      window as unknown as {
        Konva?: { stages?: Array<{ find(selector: string): Array<{ text(): string }> }> };
      }
    ).Konva;
    const stage = (konva?.stages ?? [])[0];
    return (stage?.find("Text") ?? []).map((node) => node.text());
  });
  expect(labels).toEqual(expect.arrayContaining(["BACK COVER", "SPINE", "FRONT COVER"]));

  await addImage(page, "phase5-0.jpg");
  await waitForSaved(page, projectId);
  await page.getByRole("button", { name: "Add spine text", exact: true }).click();
  const withSpine = await waitForSaved(page, projectId);
  const spineText = withSpine.document.cover.elements.find(
    (element) => element.type === "text" && element.rotation === 90,
  );
  expect(spineText?.type === "text" ? spineText.content.trim().length : 0).toBeGreaterThan(0);

  await page.getByRole("tab", { name: "Backgrounds" }).click();
  await page.getByRole("button", { name: "Spine", exact: true }).click();
  await page.getByRole("button", { name: /Use #/ }).first().click();
  const zoned = await waitForSaved(page, projectId);
  expect(zoned.document.cover.coverBackgrounds?.target).toBe("spine");
  expect(zoned.document.cover.coverBackgrounds?.spine).toBeTruthy();
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "docs/screenshots/round-4/after/cover-1280.png" });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: /Preview/ });
  if (await preview.isVisible().catch(() => false)) {
    await page.screenshot({ path: "docs/screenshots/round-4/after/cover-preview-1280.png" });
    await preview.getByRole("button", { name: /Close/ }).first().click();
  }

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: "docs/screenshots/round-4/after/cover-768.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  const coverTab = page.getByRole("tab", { name: "Cover", exact: true });
  if (await coverTab.isVisible().catch(() => false)) await coverTab.click();
  for (const zone of ["Back", "Spine", "Front"]) {
    await expect(page.getByRole("tab", { name: zone, exact: true })).toBeVisible();
  }
  await page.getByRole("tab", { name: "Spine", exact: true }).click();
  await page.screenshot({
    path: "docs/screenshots/round-4/after/cover-phone-390.png",
    fullPage: true,
  });
  await expectNoSeriousAxeViolations(page);
});

test("Round 4 thirty mixed actions undo back to the exact start", async ({ page }) => {
  const projectId = await createProjectWithPhotos(page, 2, { pageCount: 20 });
  const baseline = await waitForSaved(page, projectId);
  const initial = baseline.document;

  for (let count = 0; count < 10; count += 1) {
    await page.getByRole("button", { name: "Add rectangle", exact: true }).click();
  }
  for (let count = 0; count < 10; count += 1) {
    await page.getByRole("button", { name: "Add ellipse", exact: true }).click();
  }
  for (let count = 0; count < 5; count += 1) {
    await page.getByRole("button", { name: "Add line", exact: true }).click();
  }
  await page.getByRole("tab", { name: "Backgrounds" }).click();
  for (let count = 0; count < 5; count += 1) {
    await page.getByRole("button", { name: /Use #/ }).nth(count).click();
  }
  await waitForSaved(page, projectId);
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeEnabled();

  for (let count = 0; count < 30; count += 1) {
    await page.keyboard.press("Control+z");
  }

  await expect(page.getByRole("button", { name: /^Undo/ })).toBeDisabled();
  await expect
    .poll(async () => {
      const snapshot = await readSnapshot(page, projectId);
      if (!snapshot) return null;
      const { revision: _revision, updatedAt: _updatedAt, ...rest } = snapshot.document;
      return rest;
    })
    .toEqual(
      (() => {
        const { revision: _revision, updatedAt: _updatedAt, ...rest } = initial;
        return rest;
      })(),
    );
});

test("Round 4 off-page clipping notices and pre-flight selection", async ({ page }) => {
  const projectId = await createProjectWithPhotos(page, 1, {
    sizes: [{ width: 3000, height: 2000 }],
    pageCount: 20,
  });
  const baseline = await waitForSaved(page, projectId);
  const before = new Set(frames(baseline.document).map((frame) => frame.id));
  await addImage(page, "phase5-0.jpg");
  const inserted = await waitForSaved(page, projectId);
  const target = frames(inserted.document).find((frame) => !before.has(frame.id));
  if (!target) throw new Error("No inserted frame");

  // Move the frame past the left page edge: it is partly off press.
  for (let count = 0; count < 26; count += 1) {
    await page.keyboard.press("Shift+ArrowLeft");
  }
  await expect(page.getByText(/Partly outside the page — \d+% will print\./)).toBeVisible();
  let snapshot = await waitForSaved(page, projectId);
  let frame = frames(snapshot.document).find((entry) => entry.id === target.id);
  expect(frame && "x" in frame ? frame.x : 0).toBeLessThan(0);

  await page.getByRole("button", { name: "Pre-flight", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Before you print" });
  await expect(dialog.getByText(/Part of an element sits outside the printable page/)).toBeVisible({
    timeout: 20_000,
  });
  const partlyCard = dialog
    .getByText(/Part of an element sits outside the printable page/)
    .locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]");
  await partlyCard.getByRole("button", { name: "Show me" }).click();
  await expect(dialog).not.toBeVisible();

  // Move it completely outside; the layer still remains selectable through pre-flight.
  for (let count = 0; count < 11; count += 1) {
    await page.keyboard.press("Shift+ArrowLeft");
  }
  await expect(page.getByText("Completely outside the page and will not print.")).toBeVisible();
  snapshot = await waitForSaved(page, projectId);
  frame = frames(snapshot.document).find((entry) => entry.id === target.id);
  expect(frame && "x" in frame ? frame.x + frame.w : 0).toBeLessThan(0);

  await page.getByRole("button", { name: "Pre-flight", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Before you print" });
  await expect(
    dialog.getByText("An element is completely outside the printable page and will not print."),
  ).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: "docs/screenshots/round-4/clipping-preflight-1280.png" });
  const outsideCard = dialog
    .getByText("An element is completely outside the printable page and will not print.")
    .locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]");
  await outsideCard.getByRole("button", { name: "Show me" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText("Completely outside the page and will not print.")).toBeVisible();
});
