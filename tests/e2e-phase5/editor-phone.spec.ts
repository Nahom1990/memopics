import { expect, test, type Page } from "@playwright/test";

import {
  allPhotoFrames,
  createProjectWithPhotos,
  expectNoSeriousAxeViolations,
  readSnapshot,
  waitForSaved,
} from "./helpers";

async function waitForPhotoFrame(page: Page, projectId: string) {
  await expect
    .poll(
      async () => {
        const snapshot = await readSnapshot(page, projectId);
        if (!snapshot) return false;
        return (await allPhotoFrames(snapshot)).length > 0;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
}

test.describe("Phase 5 phone editor", () => {
  test("completes the core path at 390x844 and 360x640", async ({ page }) => {
    test.setTimeout(240_000);
    const projectId = await createProjectWithPhotos(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator("[data-editor]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Preview", exact: true })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Spreads" })).toBeVisible();

    const tablist = page.getByRole("tablist", { name: "Design tools" });
    const tabBoxes = await tablist.getByRole("tab").evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
    );
    expect(tabBoxes.length).toBe(5);
    for (const box of tabBoxes) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    await page.getByRole("tab", { name: "Images", exact: true }).click();
    const images = page.getByRole("dialog", { name: "Images" });
    await expect(images).toBeVisible();
    await images.locator("li > button").first().click();
    await images.getByRole("button", { name: "Close", exact: true }).click();
    await expect(images).toBeHidden();
    await waitForPhotoFrame(page, projectId);

    const toolbar = page.getByRole("toolbar", { name: "Selection tools" });
    await expect(toolbar).toBeVisible();
    const toolbarBoxes = await toolbar.getByRole("button").evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
    );
    for (const box of toolbarBoxes) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    await page.getByRole("tab", { name: "Adjust", exact: true }).click();
    const adjust = page.getByRole("dialog", { name: "Adjust" });
    await expect(adjust).toBeVisible();
    const straighten = adjust.getByRole("slider", { name: /Straighten/i });
    await straighten.focus();
    await page.keyboard.press("End");
    await expect(straighten).toHaveValue("15");
    await expectNoSeriousAxeViolations(page);
    await adjust.getByRole("button", { name: "Close", exact: true }).click();

    const snapshot = await waitForSaved(page, projectId);
    expect((await allPhotoFrames(snapshot)).some((frame) => frame.crop.straighten === 15)).toBe(
      true,
    );

    await page.getByRole("tab", { name: "More", exact: true }).click();
    const more = page.getByRole("dialog", { name: "More" });
    await expect(more).toBeVisible();
    await expect(more.getByRole("button", { name: "Pre-flight", exact: true })).toBeVisible();
    await expect(more.getByRole("button", { name: /Keyboard shortcuts/ })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    const pagesBefore = (await waitForSaved(page, projectId)).document.spreads.length;
    await more.getByRole("button", { name: "Add page", exact: true }).click();
    await expect
      .poll(async () => (await waitForSaved(page, projectId)).document.spreads.length, {
        timeout: 20_000,
      })
      .toBe(pagesBefore + 1);

    await page.getByRole("tab", { name: "Cover", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Cover", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await page.setViewportSize({ width: 360, height: 640 });
    await expect(page.locator("[data-editor]")).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Spreads" })).toBeVisible();
    await page.getByRole("tab", { name: "Images", exact: true }).click();
    const smallImages = page.getByRole("dialog", { name: "Images" });
    await expect(smallImages).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await smallImages.getByRole("button", { name: "Close", exact: true }).click();
  });
});
