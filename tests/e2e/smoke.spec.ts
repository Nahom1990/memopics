import { expect, test } from "@playwright/test";

test.describe("Public shell", () => {
  test("serves a liveness payload", async ({ request }) => {
    const response = await request.get("/api/health");

    expect(response.ok()).toBeTruthy();
    expect(response.headers()["x-request-id"]).toBeTruthy();
    expect(await response.json()).toMatchObject({ status: "ok", service: "web" });
  });

  test("mobile navigation opens and closes", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only navigation test");
    await page.addInitScript(() => localStorage.setItem("luma.cookie-consent", "essential"));
    await page.goto("/");

    await page.getByRole("button", { name: "Open menu" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("link", { name: "FAQ" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).not.toBeVisible();
  });

  test("header and footer expose the primary links", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("luma.cookie-consent", "essential"));
    await page.goto("/");

    const footer = page.getByRole("contentinfo");
    await expect(footer.getByRole("link", { name: "FAQ" })).toHaveAttribute("href", "/faq");
    await expect(footer.getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/legal/privacy",
    );
    await expect(footer.getByText("Legal pages are drafts pending review.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  });
});
