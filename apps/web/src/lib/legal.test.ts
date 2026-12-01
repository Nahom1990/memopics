import { describe, expect, it } from "vitest";

import { isLegalSlug, legalPages, legalNotice } from "./legal";

describe("legal content", () => {
  it("exposes the four draft legal pages", () => {
    expect(Object.keys(legalPages)).toEqual(
      expect.arrayContaining(["privacy", "terms", "cookies", "imprint"]),
    );
    expect(legalNotice.toLowerCase()).toContain("draft");
  });

  it("guards unknown slugs", () => {
    expect(isLegalSlug("privacy")).toBe(true);
    expect(isLegalSlug("not-a-page")).toBe(false);
    expect(isLegalSlug("toString")).toBe(false);
  });
});
