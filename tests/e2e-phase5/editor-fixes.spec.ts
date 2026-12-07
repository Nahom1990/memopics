import { expect, test } from "@playwright/test";

import {
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  forceSave,
  readSnapshot,
  waitForSaved,
} from "./helpers";

test.describe("Phase 5 editor fixes", () => {
  test("targets layouts, offers Ethiopic fonts and edits text inline", async ({ page }) => {
    test.setTimeout(240_000);
    const projectId = await createProjectWithPhotos(page, 2, { pageCount: 60 });

    await page
      .getByRole("button", { name: /Pages 3/ })
      .first()
      .click();
    const canvas = page.getByRole("application", { name: "Photo book design canvas" });
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas has no box");
    await page.mouse.click(box.x + box.width * 0.68, box.y + box.height * 0.5);

    await page.getByRole("tab", { name: "Layouts" }).click();
    await expect(page.getByText(/Applying to:/)).toContainText(/right/i);
    await expectNoSeriousAxeViolations(page);

    const before = await waitForSaved(page, projectId);
    const spreadBefore = before.document.spreads[1]!;
    const leftBefore = spreadBefore.elements.filter(
      (element) => element.type === "photo-frame" && element.x + element.w / 2 < 210,
    );
    await page.locator("#editor-panel-layouts li > button").first().click();
    const after = await forceSave(page, projectId, before.revision);
    const spreadAfter = after.document.spreads[1]!;
    const leftAfter = spreadAfter.elements.filter(
      (element) => element.type === "photo-frame" && element.x + element.w / 2 < 210,
    );
    expect(leftAfter).toEqual(leftBefore);

    await page.getByRole("button", { name: "Add text" }).click();
    await expect(page.getByLabel("Edit text on canvas")).toBeFocused();
    await expect(page.getByText(/fonts/).first()).toContainText(/\d+/);
    const fontCount = Number(
      (
        await page
          .getByText(/\d+ fonts/)
          .first()
          .textContent()
      )?.match(/\d+/)?.[0] ?? 0,
    );
    expect(fontCount).toBeGreaterThanOrEqual(30);
    await page.getByRole("button", { name: "Amharic" }).click();
    await expect(page.getByText("Abyssinica SIL").first()).toBeVisible();
    await expectNoSeriousAxeViolations(page);

    await page.getByLabel("Edit text on canvas").fill("ሰላም ዓለም");
    await page.keyboard.press("Escape");
    const textSnapshot = await waitForSaved(page, projectId);
    const text = textSnapshot.document.spreads
      .flatMap((spread) => spread.elements)
      .find((element) => element.type === "text" && element.content.includes("ሰላም"));
    expect(text).toBeTruthy();
    if (text?.type === "text") expect(text.style.fontFallbackFamily).toBe("Noto Sans Ethiopic");

    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByLabel("Edit text on canvas")).toBeFocused();
    await page.keyboard.press("Escape");
  });

  test("previews every spread and opens a virtualised overview", async ({ page }) => {
    test.setTimeout(240_000);
    const projectId = await createProjectWithPhotos(page, 2, { pageCount: 60 });
    await waitForSaved(page, projectId);

    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const preview = page.getByRole("dialog", { name: /Preview of/ });
    await preview.getByRole("button", { name: "Open the book" }).click();
    await expect(preview.getByText("Front cover").first()).toBeVisible();
    const spread = preview.locator('[style*="aspect-ratio"]').first();
    const spreadBox = await spread.boundingBox();
    expect(spreadBox?.width ?? 0).toBeGreaterThan(300);
    expect(spreadBox?.height ?? 0).toBeGreaterThan(150);
    await expectNoSeriousAxeViolations(page);
    await preview.getByRole("button", { name: "Next spread" }).click();
    await expect(preview.getByText(/Spread 1/).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();

    await page.getByRole("button", { name: "Overview", exact: true }).click();
    const overview = page.getByRole("dialog", { name: "All pages" });
    await expect(overview).toBeVisible();
    await expect(overview.getByRole("grid", { name: "Book pages" })).toBeVisible();
    const cards = overview.getByRole("gridcell");
    expect(await cards.count()).toBeGreaterThan(0);
    expect(await cards.count()).toBeLessThan(31);
    await expect(overview.getByText(/critical|warning|Ready/).first()).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await overview.getByRole("button", { name: "Zoom out" }).click();
    await expect(overview.getByText("3 per row")).toBeVisible();

    const grid = overview.getByRole("grid", { name: "Book pages" });
    await grid.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(overview).toBeHidden();
    await expect(page.getByRole("button", { name: /Pages 1/ }).first()).toBeVisible();
    expect(await readSnapshot(page, projectId)).not.toBeNull();
  });
});
