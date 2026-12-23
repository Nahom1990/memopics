import { createTemplateDocument } from "@photobook/document";
import { describe, expect, it } from "vitest";

import {
  canvasFontFamily,
  containsEthiopic,
  documentFontFaceCss,
  documentFontFamilies,
  editorFontCategories,
  editorFontFaceCss,
  editorFonts,
  ethiopicFonts,
  fontById,
  fontCssStack,
  isEthiopicFont,
  recommendedEthiopicFont,
} from "./editor-fonts";

describe("editor font catalogue", () => {
  it("offers at least 30 families in style groups and at least 8 Ethiopic families", () => {
    expect(editorFonts.length).toBeGreaterThanOrEqual(30);
    expect(ethiopicFonts.length).toBeGreaterThanOrEqual(8);
    expect(new Set(editorFonts.map((font) => font.category))).toEqual(
      new Set(editorFontCategories),
    );
    for (const font of editorFonts) {
      expect(font.licence.length).toBeGreaterThan(0);
      expect(font.source).toMatch(/^https:\/\//);
      expect(font.file === null || font.file.endsWith(".woff2")).toBe(true);
    }
  });

  it("detects Ge'ez and provides an Ethiopic fallback stack", () => {
    expect(containsEthiopic("ሰላም ዓለም")).toBe(true);
    expect(containsEthiopic("Hello")).toBe(false);
    expect(isEthiopicFont("Noto Sans Ethiopic")).toBe(true);
    expect(isEthiopicFont("Inter")).toBe(false);
    expect(recommendedEthiopicFont).toBe("Noto Sans Ethiopic");
    const stack = fontCssStack("Inter", recommendedEthiopicFont);
    expect(stack).toContain('"Inter"');
    expect(stack).toContain("var(--font-noto-sans-ethiopic)");
    expect(fontCssStack("Manrope", recommendedEthiopicFont)).toContain("var(--font-manrope)");
    expect(fontCssStack("Manrope", recommendedEthiopicFont)).not.toContain('"var(--font-manrope)"');
  });

  it("provides canvas-safe stacks without unresolved CSS variables", () => {
    const stack = canvasFontFamily("Manrope", recommendedEthiopicFont);
    expect(stack).not.toContain("var(");
    expect(stack).toContain('"Manrope"');
    expect(stack).toContain('"Noto Sans Ethiopic"');
  });

  it("builds preview font faces only for families used by the document", () => {
    const document = createTemplateDocument({
      templateId: "018f0000-0000-7000-8000-000000000002",
      name: "Font preview check",
      config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
      now: "2026-12-11T09:00:00.000Z",
    });
    expect(documentFontFamilies(document)).toContain("Fraunces");
    expect(documentFontFaceCss(document)).not.toContain("/fonts/editor/inter.woff2");
    const title = document.cover.elements.find((element) => element.type === "text");
    if (!title || title.type !== "text") throw new Error("Missing title fixture");
    title.style.fontFamily = "Playfair Display";
    const css = documentFontFaceCss(document);
    expect(css).toContain('font-family:"Playfair Display"');
    expect(css).toContain("/fonts/editor/playfair-display.woff2");
    expect(css).not.toContain("/fonts/editor/inter.woff2");
  });

  it("injects editor-only @font-face rules for self-hosted files", () => {
    const css = editorFontFaceCss();
    expect(css).toContain('font-family:"Inter"');
    expect(css).toContain("/fonts/editor/inter.woff2");
    expect(css).toContain('font-family:"Abyssinica SIL"');
    expect(css).not.toContain("Fraunces");
    expect(fontById("Inter")?.label).toBe("Inter");
  });
});
