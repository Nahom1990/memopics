import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

import type { PhotoBookDocument } from "@photobook/document";

interface Snapshot {
  document: PhotoBookDocument;
  revision: number;
  pending: boolean;
  savedAt: string;
}

async function openProject(page: Page): Promise<string> {
  await page.goto("/start?template=custom-blank-classic");
  await page.getByRole("button", { name: "Continue to photos" }).click();
  await expect(page.getByText("Build the story")).toBeVisible({ timeout: 30_000 });
  const projectId = page.url().match(/\/projects\/([^/]+)\/upload/)?.[1];
  if (!projectId) throw new Error("Project id missing from upload URL");
  return projectId;
}

async function jpegFixture(): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const buffer = await sharp({
    create: {
      width: 1200,
      height: 800,
      channels: 3,
      background: { r: 70, g: 120, b: 104 },
    },
  })
    .jpeg({ quality: 82 })
    .toBuffer();
  return { name: "phase4-editor.jpg", mimeType: "image/jpeg", buffer };
}

async function openBareEditor(page: Page): Promise<string> {
  const projectId = await openProject(page);
  await page.goto(`/projects/${projectId}/editor`);
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await waitForSaved(page, projectId);
  return projectId;
}

async function openEditorWithPhoto(page: Page): Promise<string> {
  const projectId = await openProject(page);
  await page.locator('input[type="file"][multiple]').setInputFiles(await jpegFixture());
  await expect(page.getByText("1 of 20 added").first()).toBeVisible({ timeout: 90_000 });
  await page.goto(`/projects/${projectId}/editor`);
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("application", { name: "Photo book design canvas" })).toBeVisible();
  await waitForSaved(page, projectId);
  return projectId;
}

async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .exclude('[role="application"]')
    .analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
}

async function readSnapshot(page: Page, projectId: string): Promise<Snapshot | null> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  }, `luma:editor:${projectId}`);
}

async function waitForSaved(page: Page, projectId: string): Promise<Snapshot> {
  await expect
    .poll(
      async () => {
        const snapshot = await readSnapshot(page, projectId);
        return Boolean(snapshot && !snapshot.pending);
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  const snapshot = await readSnapshot(page, projectId);
  if (!snapshot) throw new Error(`No local snapshot for ${projectId}`);
  return snapshot;
}

async function forceSave(
  page: Page,
  projectId: string,
  previousRevision: number,
): Promise<Snapshot> {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      async () => {
        const snapshot = await readSnapshot(page, projectId);
        return Boolean(snapshot && !snapshot.pending && snapshot.revision > previousRevision);
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  const snapshot = await readSnapshot(page, projectId);
  if (!snapshot) throw new Error(`No local snapshot for ${projectId}`);
  return snapshot;
}

test.describe("Phase 4 manual editor", () => {
  test("edits, lays out, undoes and restores a server-saved book", async ({ page }) => {
    const projectId = await openEditorWithPhoto(page);
    await expectNoSeriousAxeViolations(page);
    const initial = await waitForSaved(page, projectId);
    const initialFrameCount = initial.document.spreads.flatMap((spread) => spread.pages).length;
    expect(initialFrameCount).toBeGreaterThan(0);

    const photos = page.locator("#editor-panel-images li > button").first();
    await expect(photos).toBeVisible();
    await photos.click();
    let snapshot = await waitForSaved(page, projectId);

    const photoFrames = snapshot.document.spreads
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "photo-frame");
    expect(photoFrames.length).toBeGreaterThan(0);
    const selectedFrame = photoFrames.at(-1)!;
    const originalX = selectedFrame.x;

    await page.keyboard.press("ArrowRight");
    snapshot = await forceSave(page, projectId, snapshot.revision);
    const movedFrame = snapshot.document.spreads
      .flatMap((spread) => spread.elements)
      .find((element) => element.id === selectedFrame.id);
    expect(movedFrame?.x).toBeCloseTo(originalX + 1, 3);

    await page.getByRole("button", { name: "Add text" }).click();
    const textEditor = page.getByLabel("Text", { exact: true });
    await expect(textEditor).toBeVisible();
    await textEditor.fill("ሰላም from Addis");
    snapshot = await forceSave(page, projectId, snapshot.revision);
    expect(
      snapshot.document.spreads
        .flatMap((spread) => spread.elements)
        .some((element) => element.type === "text" && element.content === "ሰላም from Addis"),
    ).toBe(true);

    await page.getByRole("button", { name: "Next page" }).click();
    await page.getByRole("tab", { name: "Layouts" }).click();
    const layout = page.locator("#editor-panel-layouts li > button").first();
    await expect(layout).toBeVisible();
    await layout.click();
    snapshot = await forceSave(page, projectId, snapshot.revision);
    expect(snapshot.document.spreads[1]?.layoutId).toBeTruthy();
    const appliedLayout = snapshot.document.spreads[1]!.layoutId;

    await page.getByRole("button", { name: "Undo" }).click();
    snapshot = await forceSave(page, projectId, snapshot.revision);
    expect(snapshot.document.spreads[1]?.layoutId).toBeUndefined();

    await page.getByRole("button", { name: "Redo" }).click();
    snapshot = await forceSave(page, projectId, snapshot.revision);
    expect(snapshot.document.spreads[1]?.layoutId).toBe(appliedLayout);

    await page.evaluate((key) => window.localStorage.removeItem(key), `luma:editor:${projectId}`);
    await page.reload();
    await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
    const restored = await waitForSaved(page, projectId);
    expect(restored.revision).toBeGreaterThanOrEqual(snapshot.revision);
    expect(restored.document.spreads[1]?.layoutId).toBe(appliedLayout);
    expect(
      restored.document.spreads
        .flatMap((spread) => spread.elements)
        .some((element) => element.type === "text" && element.content === "ሰላም from Addis"),
    ).toBe(true);
    expect(Object.keys(restored.document.assets).length).toBeGreaterThan(0);
  });
});

test("queues edits while offline and syncs them when the connection returns", async ({
  page,
  context,
}) => {
  const projectId = await openBareEditor(page);
  const initial = await waitForSaved(page, projectId);

  await context.setOffline(true);
  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Text", { exact: true }).fill("Offline note");
  await expect(page.getByRole("status").filter({ hasText: "Saved on this device" })).toBeVisible({
    timeout: 10_000,
  });

  await context.setOffline(false);
  await expect
    .poll(async () => (await readSnapshot(page, projectId))?.pending, { timeout: 20_000 })
    .toBe(false);
  const synced = await readSnapshot(page, projectId);
  expect(synced?.revision).toBeGreaterThan(initial.revision);
  expect(
    synced?.document.spreads
      .flatMap((spread) => spread.elements)
      .some((element) => element.type === "text" && element.content === "Offline note"),
  ).toBe(true);

  await page.evaluate((key) => window.localStorage.removeItem(key), `luma:editor:${projectId}`);
  await page.reload();
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  const restored = await waitForSaved(page, projectId);
  expect(
    restored.document.spreads
      .flatMap((spread) => spread.elements)
      .some((element) => element.type === "text" && element.content === "Offline note"),
  ).toBe(true);
});

test("surfaces a stale revision conflict and keeps local changes", async ({ page, context }) => {
  const projectId = await openBareEditor(page);
  const second = await context.newPage();
  await second.goto(`/projects/${projectId}/editor`);
  await expect(second.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await waitForSaved(second, projectId);

  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Text", { exact: true }).fill("First tab");
  await forceSave(page, projectId, (await readSnapshot(page, projectId))!.revision);

  await second.getByRole("button", { name: "Add text" }).click();
  await second.getByLabel("Text", { exact: true }).fill("Second tab");
  await second.getByRole("button", { name: "Save", exact: true }).click();

  await expect(second.getByRole("dialog", { name: "This design changed elsewhere" })).toBeVisible({
    timeout: 20_000,
  });
  await second.getByRole("button", { name: "Keep my changes" }).click();

  await expect
    .poll(async () => (await readSnapshot(second, projectId))?.pending, { timeout: 20_000 })
    .toBe(false);
  const kept = await readSnapshot(second, projectId);
  expect(
    kept?.document.spreads
      .flatMap((spread) => spread.elements)
      .some((element) => element.type === "text" && element.content === "Second tab"),
  ).toBe(true);
  await second.close();
});
