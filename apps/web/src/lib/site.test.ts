import { describe, expect, it } from "vitest";

import { siteConfig } from "./site";

describe("siteConfig", () => {
  it("uses safe placeholder defaults when no owner values are set", () => {
    expect(siteConfig.name.length).toBeGreaterThan(0);
    expect(siteConfig.url).toMatch(/^https?:\/\//);
    expect(siteConfig.apiUrl).toMatch(/^https?:\/\//);
    expect(siteConfig.contactEmail).toContain("@");
  });

  it("hides empty social links", () => {
    expect(siteConfig.socials.every((social) => social.href.length > 0)).toBe(true);
  });
});
