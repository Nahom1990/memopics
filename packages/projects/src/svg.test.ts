import { describe, expect, it } from "vitest";

import { sanitiseSvg, svgDimensions, svgSanitiserLimits } from "./svg";

const wrapper = (body: string, attrs = 'width="200" height="100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;

describe("SVG sanitiser", () => {
  it("strips scripts, event handlers, foreignObject and external references", () => {
    const result = sanitiseSvg(
      wrapper(
        [
          "<script>alert(1)</script>",
          "<foreignObject><div>html</div></foreignObject>",
          '<rect width="10" height="10" onclick="alert(2)"/>',
          '<image href="https://evil.example/pixel.png" width="10" height="10"/>',
          '<use xlink:href="/external.svg#icon"/>',
        ].join(""),
      ),
    );
    expect(result.svg).not.toMatch(/script|foreignObject|onclick|evil\.example|external\.svg/i);
    expect(result.removed).toContain("script element");
    expect(result.removed).toContain("event handler");
    expect(result.removed).toContain("external reference");
    expect(result.width).toBe(200);
    expect(result.height).toBe(100);
  });

  it("removes style blocks and unsafe CSS while keeping local/data URLs", () => {
    const result = sanitiseSvg(
      wrapper(
        [
          "<style>rect{fill:red}</style>",
          '<rect style="fill:url(https://evil.example/x);stroke:url(#local)" width="10" height="10"/>',
          '<circle style="background:url(data:image/png;base64,AAAA)" r="2"/>',
          '<path d="M0 0" style="@import url(https://evil.example/x.css)"/>',
        ].join(""),
      ),
    );
    expect(result.svg).not.toContain("@import");
    expect(result.svg).not.toContain("evil.example");
    expect(result.svg).toContain("url(#local)");
    expect(result.svg).toContain("data:image/png");
    expect(result.removed).toEqual(
      expect.arrayContaining(["style element", "external style reference", "unsafe CSS"]),
    );
  });

  it("strips doctypes and entities and rejects unsafe protocols", () => {
    const declaration = sanitiseSvg(
      '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg width="10" height="10"/>',
    );
    expect(declaration.svg).not.toMatch(/doctype|entity/i);
    expect(declaration.removed).toContain("document type declaration");
    const unsafe = sanitiseSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="javascript:alert(1)"/></svg>',
    );
    expect(unsafe.svg).not.toMatch(/javascript/i);
    expect(unsafe.removed).toContain("external reference");
  });

  it("derives dimensions from a numeric viewBox and validates limits", () => {
    const result = sanitiseSvg(
      wrapper('<rect width="400" height="300"/>', 'viewBox="0 0 400 300"'),
    );
    expect(result.width).toBe(400);
    expect(result.height).toBe(300);
    expect(svgDimensions('<svg width="80px" height="60px"/>')).toEqual({
      width: 80,
      height: 60,
    });
    expect(svgDimensions('<svg width="auto" height="60"/>')).toBeNull();
    expect(() => sanitiseSvg("<div>not svg</div>")).toThrow(/not an SVG/i);
    expect(() =>
      sanitiseSvg(`<svg width="${svgSanitiserLimits.maxDimension + 1}" height="10"/>`),
    ).toThrow(/too large/i);
  });

  it("rejects non-svg input and oversized documents", () => {
    expect(() => sanitiseSvg("")).toThrow(/not an SVG/i);
    expect(() =>
      sanitiseSvg(
        `<svg width="10" height="10">${"<rect/>".repeat(svgSanitiserLimits.maxBytes)}</svg>`,
      ),
    ).toThrow(/2 MB or smaller/i);
  });
});
