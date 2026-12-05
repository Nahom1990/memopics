import { expect, test, type Page } from "@playwright/test";

async function openProject(page: Page): Promise<string> {
  await page.goto("/start?template=custom-blank-classic");
  await page.getByRole("button", { name: "Continue to photos" }).click();
  await expect(page.getByText("Build the story")).toBeVisible({ timeout: 30_000 });
  const projectId = page.url().match(/\/projects\/([^/]+)\/upload/)?.[1];
  if (!projectId) throw new Error("Project id missing from upload URL");
  return projectId;
}

test.describe("Phase 4 phone editor", () => {
  test("shows the phone notice and a read-only page browser below 768 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const projectId = await openProject(page);
    await page.goto(`/projects/${projectId}/editor`);

    await expect(page.getByRole("heading", { name: "Best on a tablet or computer" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("heading", { name: "Read-only page browser" })).toBeVisible();
    await expect(page.getByText("The phone editor arrives soon.")).toBeVisible();
    await expect(page.getByRole("application", { name: "Photo book design canvas" })).toHaveCount(
      0,
    );
  });
});
