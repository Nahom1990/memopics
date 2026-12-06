import { expect, test } from "@playwright/test";

import {
  addPhotoToPage,
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  waitForSaved,
} from "./helpers";

test.describe("Phase 5 tablet editor", () => {
  test("keeps the desktop editor usable in landscape and portrait", async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page);
    await addPhotoToPage(page, 0);
    await waitForSaved(page, projectId);

    await expect(page.getByRole("tablist", { name: "Spreads" })).toHaveCount(0);
    await expect(page.locator("#editor-tab-images")).toBeVisible();
    await expect(page.locator("#editor-tab-adjust")).toBeVisible();

    await page.getByRole("tab", { name: "Adjust", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Adjust photo" })).toBeVisible();
    await page.getByRole("button", { name: "Mono", exact: true }).click();
    const snapshot = await waitForSaved(page, projectId);
    expect(
      snapshot.document.spreads
        .flatMap((spread) => spread.elements)
        .some(
          (element) => element.type === "photo-frame" && element.adjustments.presetId === "mono",
        ) ||
        snapshot.document.cover.elements.some(
          (element) => element.type === "photo-frame" && element.adjustments.presetId === "mono",
        ),
    ).toBe(true);
    await expectNoSeriousAxeViolations(page);

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.locator("[data-editor]")).toBeVisible();
    await expect(page.locator("#editor-tab-images")).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Spreads" })).toHaveCount(0);
    await expect(page.locator('[role="application"]')).toBeVisible();
  });
});
