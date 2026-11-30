import { describe, expect, it } from "vitest";

import preset from "../tailwind-preset";
import { tokens } from "./tokens";

describe("design tokens", () => {
  it("exposes the brand palette and motion scale", () => {
    expect(tokens.colors.brand[700]).toBe("#943d22");
    expect(tokens.transitionDuration.base).toBe("200ms");
  });

  it("feeds the Tailwind preset", () => {
    expect(preset.theme?.extend?.colors).toEqual(tokens.colors);
    expect(preset.theme?.extend?.screens).toMatchObject({ xs: "360px", "2xl": "1536px" });
  });
});
