import { expect, test, type Page } from "@playwright/test";

import {
  addPhotoToPage,
  allPhotoFrames,
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  forceSave,
  waitForSaved,
} from "./helpers";

async function saveAndSnapshot(page: Page, projectId: string, revision: number) {
  return forceSave(page, projectId, revision);
}

test.describe("Phase 5 desktop editor", () => {
  test("adjusts, crops and applies a look to the whole book", async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page);
    await addPhotoToPage(page, 0);
    await addPhotoToPage(page, 0);
    let snapshot = await waitForSaved(page, projectId);

    await page.getByRole("tab", { name: "Adjust", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Adjust photo" })).toBeVisible();

    await page.getByRole("button", { name: "Warm film", exact: true }).click();
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    let frames = await allPhotoFrames(snapshot);
    expect(frames.length).toBeGreaterThanOrEqual(1);
    expect(frames.some((frame) => frame.adjustments.presetId === "warm-film")).toBe(true);

    await page.getByRole("button", { name: "Whole book", exact: true }).click();
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    frames = await allPhotoFrames(snapshot);
    for (const frame of frames) {
      expect(frame.adjustments.presetId).toBe("warm-film");
      expect(frame.adjustments.warmth).toBeCloseTo(0.28, 3);
    }

    await expect(page.getByText(/\b\d+ DPI\b/).first()).toBeVisible();

    const straighten = page.getByRole("slider", { name: /Straighten/i });
    await straighten.focus();
    await page.keyboard.press("End");
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    frames = await allPhotoFrames(snapshot);
    expect(frames.some((frame) => frame.crop.straighten === 15)).toBe(true);

    await page.getByRole("button", { name: "Flip horizontal", exact: true }).click();
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    frames = await allPhotoFrames(snapshot);
    expect(frames.some((frame) => frame.crop.flipX)).toBe(true);

    await page.getByRole("button", { name: "Show full photo", exact: true }).first().click();
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    frames = await allPhotoFrames(snapshot);
    expect(
      frames.some((frame) => {
        const asset = snapshot.document.assets[frame.photoId];
        if (!asset) return false;
        const frameAspect = frame.w / Math.max(0.01, frame.h);
        const assetAspect = asset.widthPx / Math.max(1, asset.heightPx);
        return (
          frame.crop.w === 1 &&
          frame.crop.h === 1 &&
          frame.crop.zoom === 1 &&
          frame.crop.straighten === 0 &&
          !frame.crop.flipX &&
          !frame.crop.flipY &&
          Math.abs(frameAspect - assetAspect) < 0.03
        );
      }),
    ).toBe(true);

    await expectNoSeriousAxeViolations(page);
  });

  test("pre-flight lists issues, jumps to them and blocks the order", async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page, 1, {
      size: { width: 520, height: 360 },
    });
    await addPhotoToPage(page, 0);
    await waitForSaved(page, projectId);

    await page.getByRole("button", { name: "Pre-flight", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Before you print" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/critical|warning|Good to know/i).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(dialog.getByRole("button", { name: "Order", exact: true })).toBeDisabled();
    await expectNoSeriousAxeViolations(page);

    const jump = dialog.getByRole("button", { name: "Show me", exact: true }).first();
    if (await jump.isVisible().catch(() => false)) {
      await jump.click();
      await expect(dialog).toBeHidden();
    } else {
      await page.keyboard.press("Escape");
    }
  });

  test("previews spreads, opens a share link and revokes it", async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page);
    await addPhotoToPage(page, 0);
    await waitForSaved(page, projectId);

    await page.getByRole("button", { name: "Preview", exact: true }).click();
    let preview = page.getByRole("dialog", { name: /Preview of/ });
    await expect(preview).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await expect(preview.getByRole("button", { name: "Open the book" })).toBeVisible();
    await preview.getByRole("button", { name: "Open the book" }).click();
    await expect(preview.getByText("Front cover").first()).toBeVisible();
    const next = preview.getByRole("button", { name: "Next spread" });
    if (await next.isEnabled()) {
      await next.click();
      await expect(preview.getByText(/Spread 1/).first()).toBeVisible();
    }
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();

    await page.getByRole("button", { name: "Preview", exact: true }).click();
    preview = page.getByRole("dialog", { name: /Preview of/ });
    await preview.getByRole("button", { name: "Share", exact: true }).click();
    const share = page.getByRole("dialog", { name: "Share a read-only preview" });
    await expect(share).toBeVisible();
    await expect(share.getByText("Share links are not enabled")).toHaveCount(0);
    await share.getByRole("button", { name: "Create share link" }).click();
    await expect(share.getByText("Your share link is ready.")).toBeVisible({ timeout: 20_000 });
    const shareUrl = await share.getByLabel("Share link").inputValue();
    expect(shareUrl).toMatch(/\/share\/[A-Za-z0-9_-]{20,}/);
    await expectNoSeriousAxeViolations(page);

    const shared = await page.context().newPage();
    await shared.goto(shareUrl);
    await expect(shared.getByRole("button", { name: "Open the book" })).toBeVisible({
      timeout: 20_000,
    });
    const robots = await shared.locator('meta[name="robots"]').getAttribute("content");
    expect(robots).toContain("noindex");

    await share.getByRole("button", { name: "Revoke link" }).click();
    await expect(share.getByText("Revoked", { exact: true })).toBeVisible({ timeout: 20_000 });
    await shared.reload();
    await expect(shared.getByText("This link is not available")).toBeVisible({ timeout: 20_000 });
    await shared.close();
  });

  test("names milestones and undoes an accent palette change", async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page);
    await addPhotoToPage(page, 0);
    const initial = await waitForSaved(page, projectId);
    const initialAccents = [...initial.document.theme.accentColors];

    await page.getByRole("button", { name: "History", exact: true }).click();
    const history = page.getByRole("dialog", { name: "Version history" });
    await expect(history).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await history.getByLabel("Milestone name").fill("Sent to Mum");
    await history.getByRole("button", { name: "Save", exact: true }).click();
    await expect(history.getByRole("button", { name: /Sent to Mum/ }).first()).toBeVisible();
    await history
      .getByRole("button", { name: /Sent to Mum/ })
      .first()
      .click();
    await page.keyboard.press("Escape");
    await expect(history).toBeHidden();
    let snapshot = await saveAndSnapshot(page, projectId, initial.revision);
    expect(
      snapshot.document.milestones.some((milestone) => milestone.label === "Sent to Mum"),
    ).toBe(true);

    await page.getByRole("tab", { name: "Templates", exact: true }).click();
    await page.getByRole("button", { name: /Use the Bold contrast accent palette/i }).click();
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    expect(snapshot.document.theme.accentColors).not.toEqual(initialAccents);

    await page.getByRole("button", { name: /^Undo/ }).click();
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    expect(snapshot.document.theme.accentColors).toEqual(initialAccents);
  });

  test("can delete a project's usage history from settings", async ({ page }) => {
    test.setTimeout(180_000);
    await createProjectWithPhotos(page);
    await page.getByRole("button", { name: "Project settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Project settings" });
    await expect(settings).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await settings.getByRole("button", { name: "Delete usage history", exact: true }).click();
    await expect(settings.getByText("Deleted", { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
  });

  test("onboarding is skippable and shortcuts are keyboard accessible", async ({ page }) => {
    test.setTimeout(180_000);
    await createProjectWithPhotos(page, 1, { dismissTour: false });
    const tour = page.getByRole("dialog", { name: /Welcome to your book/i });
    await expect(tour).toBeVisible({ timeout: 20_000 });
    await expectNoSeriousAxeViolations(page);
    await tour.getByRole("button", { name: "Skip tour" }).click();
    await expect(tour).toBeHidden();
    await page.reload();
    await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("dialog", { name: /Welcome to your book/i })).toBeHidden();

    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Shift+Slash");
    const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(shortcuts).toBeVisible();
    await expect(shortcuts.getByText(/Undo/).first()).toBeVisible();
    await expect(shortcuts.getByRole("columnheader").nth(1)).toHaveText(/macOS|Windows/);
    await expectNoSeriousAxeViolations(page);
    await page.keyboard.press("Escape");
    await expect(shortcuts).toBeHidden();
  });

  test("keyboard-only edits and panel navigation work", async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page);
    await addPhotoToPage(page, 0);
    let snapshot = await waitForSaved(page, projectId);
    const before = await allPhotoFrames(snapshot);
    const target = before.at(-1)!;
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ArrowRight");
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    const moved = (await allPhotoFrames(snapshot)).find((frame) => frame.id === target.id);
    expect(moved?.x).toBeCloseTo(target.x + 1, 2);
    await page.keyboard.press("Control+z");
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    expect((await allPhotoFrames(snapshot)).find((frame) => frame.id === target.id)?.x).toBeCloseTo(
      target.x,
      2,
    );
    await page.keyboard.press("Control+Shift+z");
    snapshot = await saveAndSnapshot(page, projectId, snapshot.revision);
    expect((await allPhotoFrames(snapshot)).find((frame) => frame.id === target.id)?.x).toBeCloseTo(
      target.x + 1,
      2,
    );

    await page.locator("#editor-tab-images").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("#editor-tab-templates")).toHaveAttribute("aria-selected", "true");
  });
});
