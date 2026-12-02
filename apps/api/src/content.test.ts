import { afterEach, describe, expect, it } from "vitest";

import { createTestApp, type TestApp } from "./test-helpers";

const apps: TestApp[] = [];

async function testApp() {
  const app = await createTestApp();
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("content API", () => {
  it("returns brand and currency settings while hiding empty contact and socials", async () => {
    const { app } = await testApp();
    const response = await app.inject({ method: "GET", url: "/v1/content" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toContain("max-age=60");
    const body = response.json();
    expect(body.settings.brand).toMatchObject({
      name: "Luma",
      primarySlogan: "Life, in pages.",
      secondarySlogan: "Moments into memories.",
    });
    expect(body.settings.currency).toMatchObject({ code: "ETB", locale: "en-ET", minorUnit: 2 });
    expect(body.settings.contact).toBeUndefined();
    expect(body.settings.socials).toBeUndefined();
    expect(body.settings.legal).toMatchObject({ reviewStatus: "placeholder" });
    expect(body.faq).toHaveLength(10);
    expect(body.about.title).toContain("photo book");
  });

  it("exposes FAQ, about and settings separately", async () => {
    const { app } = await testApp();
    expect((await app.inject({ url: "/v1/content/faq" })).json().faq).toHaveLength(10);
    expect((await app.inject({ url: "/v1/content/about" })).json().about.values).toHaveLength(3);
    expect((await app.inject({ url: "/v1/content/settings" })).json().settings.brand.name).toBe(
      "Luma",
    );
  });
});
