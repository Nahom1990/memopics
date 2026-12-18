import type { PhotoBookDocument } from "@photobook/document";

export type EditorFontCategory =
  "Serif" | "Sans" | "Display" | "Handwriting" | "Monospace" | "Ethiopic";

export interface EditorFont {
  id: string;
  label: string;
  category: EditorFontCategory;
  /** Public WOFF2 file. Null means the family is supplied by next/font/local. */
  file: string | null;
  /** CSS family name used by @font-face and canvas. */
  cssFamily: string;
  licence: string;
  source: string;
  scripts: Array<"latin" | "ethiopic">;
}

const OFL = "SIL Open Font License 1.1";
const APACHE = "Apache License 2.0";

function googleFont(
  id: string,
  label: string,
  category: EditorFontCategory,
  slug: string,
  licence = OFL,
  directory = "ofl",
): EditorFont {
  return {
    id,
    label,
    category,
    file: `/fonts/editor/${slug}.woff2`,
    cssFamily: label,
    licence,
    source: `https://github.com/google/fonts/tree/main/${directory}/${slug}`,
    scripts: ["latin"],
  };
}

function ethiopicFont(
  id: string,
  label: string,
  slug: string,
  source: string,
  licence = OFL,
): EditorFont {
  return {
    id,
    label,
    category: "Ethiopic",
    file: `/fonts/editor/${slug}.woff2`,
    cssFamily: label,
    licence,
    source,
    scripts: ["ethiopic", "latin"],
  };
}

export const editorFonts: EditorFont[] = [
  {
    id: "Fraunces",
    label: "Fraunces",
    category: "Serif",
    file: null,
    cssFamily: "var(--font-fraunces)",
    licence: OFL,
    source: "https://github.com/undercasetype/Fraunces",
    scripts: ["latin"],
  },
  {
    id: "Manrope",
    label: "Manrope",
    category: "Sans",
    file: null,
    cssFamily: "var(--font-manrope)",
    licence: OFL,
    source: "https://github.com/sharanda/manrope",
    scripts: ["latin"],
  },
  googleFont("Playfair Display", "Playfair Display", "Serif", "playfair-display"),
  googleFont("Lora", "Lora", "Serif", "lora"),
  googleFont("Libre Baskerville", "Libre Baskerville", "Serif", "libre-baskerville"),
  googleFont("Crimson Pro", "Crimson Pro", "Serif", "crimson-pro"),
  googleFont("EB Garamond", "EB Garamond", "Serif", "eb-garamond"),
  googleFont("Cormorant Garamond", "Cormorant Garamond", "Serif", "cormorant-garamond"),
  googleFont("Source Serif 4", "Source Serif 4", "Serif", "source-serif-4"),
  googleFont("Merriweather", "Merriweather", "Serif", "merriweather"),
  googleFont("Inter", "Inter", "Sans", "inter"),
  googleFont("Work Sans", "Work Sans", "Sans", "work-sans"),
  googleFont("DM Sans", "DM Sans", "Sans", "dm-sans"),
  googleFont("Plus Jakarta Sans", "Plus Jakarta Sans", "Sans", "plus-jakarta-sans"),
  googleFont("Montserrat", "Montserrat", "Sans", "montserrat"),
  googleFont("Raleway", "Raleway", "Sans", "raleway"),
  googleFont("Nunito Sans", "Nunito Sans", "Sans", "nunito-sans"),
  googleFont("Archivo", "Archivo", "Sans", "archivo"),
  googleFont("Bebas Neue", "Bebas Neue", "Display", "bebas-neue"),
  googleFont("Oswald", "Oswald", "Display", "oswald"),
  googleFont("Anton", "Anton", "Display", "anton"),
  googleFont("Abril Fatface", "Abril Fatface", "Display", "abril-fatface"),
  googleFont("Righteous", "Righteous", "Display", "righteous"),
  googleFont("Archivo Black", "Archivo Black", "Display", "archivo-black"),
  googleFont("DM Serif Display", "DM Serif Display", "Display", "dm-serif-display"),
  googleFont("Caveat", "Caveat", "Handwriting", "caveat"),
  googleFont("Dancing Script", "Dancing Script", "Handwriting", "dancing-script"),
  googleFont("Pacifico", "Pacifico", "Handwriting", "pacifico"),
  googleFont("Great Vibes", "Great Vibes", "Handwriting", "great-vibes"),
  googleFont("Satisfy", "Satisfy", "Handwriting", "satisfy", APACHE, "apache"),
  googleFont("Kalam", "Kalam", "Handwriting", "kalam"),
  googleFont("Parisienne", "Parisienne", "Handwriting", "parisienne"),
  googleFont("IBM Plex Mono", "IBM Plex Mono", "Monospace", "ibm-plex-mono"),
  googleFont("JetBrains Mono", "JetBrains Mono", "Monospace", "jetbrains-mono"),
  googleFont("Space Mono", "Space Mono", "Monospace", "space-mono"),
  googleFont("Courier Prime", "Courier Prime", "Monospace", "courier-prime"),
  googleFont("Special Elite", "Special Elite", "Monospace", "special-elite", APACHE, "apache"),
  googleFont("Cutive Mono", "Cutive Mono", "Monospace", "cutive-mono"),
  {
    id: "Noto Sans Ethiopic",
    label: "Noto Sans Ethiopic",
    category: "Ethiopic",
    file: null,
    cssFamily: "var(--font-noto-sans-ethiopic)",
    licence: OFL,
    source: "https://github.com/notofonts/ethiopic",
    scripts: ["ethiopic", "latin"],
  },
  {
    id: "Noto Serif Ethiopic",
    label: "Noto Serif Ethiopic",
    category: "Ethiopic",
    file: null,
    cssFamily: "var(--font-noto-serif-ethiopic)",
    licence: OFL,
    source: "https://github.com/notofonts/ethiopic",
    scripts: ["ethiopic", "latin"],
  },
  ethiopicFont(
    "Abyssinica SIL",
    "Abyssinica SIL",
    "abyssinica-sil",
    "https://github.com/google/fonts/tree/main/ofl/abyssinicasil",
  ),
  ethiopicFont("Brana", "Brana", "brana", "https://github.com/raeytype/brana"),
  ethiopicFont(
    "Hibur Mono",
    "Hibur Mono",
    "hibur-mono",
    "https://github.com/typehabesha/hiburmono",
  ),
  ethiopicFont(
    "Ethiopia Jiret",
    "Ethiopia Jiret",
    "waldba-jiret",
    "https://github.com/raeytype/waldba-font-collection",
  ),
  ethiopicFont(
    "Ethiopic Hiwua",
    "Ethiopic Hiwua",
    "waldba-hiwua",
    "https://github.com/raeytype/waldba-font-collection",
  ),
  ethiopicFont(
    "Ethiopic Yebse",
    "Ethiopic Yebse",
    "waldba-yebse",
    "https://github.com/raeytype/waldba-font-collection",
  ),
  ethiopicFont(
    "Ethiopic Zelan",
    "Ethiopic Zelan",
    "waldba-zelan",
    "https://github.com/raeytype/waldba-font-collection",
  ),
  ethiopicFont(
    "Ethiopic Wookianos",
    "Ethiopic Wookianos",
    "waldba-wookianos",
    "https://github.com/raeytype/waldba-font-collection",
  ),
];

export const editorFontCategories: EditorFontCategory[] = [
  "Serif",
  "Sans",
  "Display",
  "Handwriting",
  "Monospace",
  "Ethiopic",
];

export const ethiopicFonts = editorFonts.filter((font) => font.scripts.includes("ethiopic"));
export const latinOnlyFonts = editorFonts.filter((font) => !font.scripts.includes("ethiopic"));

export function fontById(id: string | null | undefined): EditorFont | undefined {
  if (!id) return undefined;
  return editorFonts.find((font) => font.id === id || font.label === id);
}

function quoted(name: string): string {
  if (name.startsWith("var(")) return name;
  return name.includes(",") ? name : `"${name}"`;
}

export function fontCssFamily(id: string | null | undefined): string {
  return fontById(id)?.cssFamily ?? quoted(id ?? "Manrope");
}

export function fontCssStack(
  id: string | null | undefined,
  fallbackFamily?: string | null,
): string {
  const font = fontById(id);
  const fallback = fontById(fallbackFamily);
  const primary = font?.cssFamily ?? id ?? "Manrope";
  const ethiopic = fallback?.cssFamily ?? "var(--font-noto-sans-ethiopic)";
  const serif = font?.category === "Serif" || font?.category === "Display";
  return [
    primary.startsWith("var(") || primary.startsWith('"') ? primary : quoted(primary),
    ethiopic,
    serif ? "var(--font-noto-serif-ethiopic)" : "var(--font-noto-sans-ethiopic)",
    serif ? "Georgia" : "system-ui",
    serif ? "serif" : "sans-serif",
  ].join(", ");
}

/**
 * Canvas 2D does not resolve CSS custom properties in its `font` string. A
 * stack containing `var(--font-...)` makes the whole assignment invalid and the
 * browser silently keeps the previous/default font size. Resolve the variables
 * to the concrete family names that next/font installs before handing the stack
 * to Konva, and fall back to the known family label in tests or before styles
 * have loaded.
 */
function canvasFamily(cssFamily: string, label: string): string {
  if (!cssFamily.startsWith("var(")) return quoted(cssFamily);
  if (typeof document === "undefined") return quoted(label);
  const variable = cssFamily.match(/^var\((--[^)]+)\)$/)?.[1];
  if (!variable) return quoted(label);
  const resolved = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return resolved || quoted(label);
}

export function canvasFontFamily(name: string, fallbackFamily?: string | null): string {
  const font = fontById(name);
  const fallback = fontById(fallbackFamily);
  const primary = font ? canvasFamily(font.cssFamily, font.label) : quoted(name ?? "Manrope");
  const ethiopic = fallback
    ? canvasFamily(fallback.cssFamily, fallback.label)
    : quoted("Noto Sans Ethiopic");
  const serif = font?.category === "Serif" || font?.category === "Display";
  return [
    primary,
    ethiopic,
    serif ? quoted("Noto Serif Ethiopic") : quoted("Noto Sans Ethiopic"),
    serif ? "Georgia" : "system-ui",
    serif ? "serif" : "sans-serif",
  ].join(", ");
}

export function canvasPrimaryFontFamily(name: string): string {
  const font = fontById(name);
  if (font) return canvasFamily(font.cssFamily, font.label);
  return quoted(name);
}

export function canvasFontStyle(input: { italic: boolean; weight: number }): string {
  const parts: string[] = [];
  if (input.italic) parts.push("italic");
  if (input.weight >= 700) parts.push("bold");
  return parts.length > 0 ? parts.join(" ") : "normal";
}

export function containsEthiopic(text: string): boolean {
  return /[\u1200-\u137F\u1380-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/.test(text);
}

export function isEthiopicFont(id: string | null | undefined): boolean {
  return Boolean(fontById(id)?.scripts.includes("ethiopic"));
}

export const recommendedEthiopicFont = "Noto Sans Ethiopic";

export function documentFontFamilies(document: PhotoBookDocument): string[] {
  const families = new Set<string>();
  const add = (name: string | null | undefined) => {
    const trimmed = name?.trim();
    if (trimmed) families.add(trimmed);
  };
  add(document.theme.fontPairing.display);
  add(document.theme.fontPairing.body);
  add(document.theme.fontPairing.ethiopic);
  for (const style of Object.values(document.theme.textStyles ?? {})) {
    add(style?.fontFamily);
    add(style?.fontFallbackFamily);
  }
  for (const spread of [document.cover, ...document.spreads]) {
    for (const element of spread.elements) {
      if (element.type !== "text") continue;
      add(element.style.fontFamily);
      add(element.style.fontFallbackFamily);
    }
  }
  return [...families];
}

export function editorFontFaceCss(fonts: readonly EditorFont[] = editorFonts): string {
  return fonts
    .filter((font): font is EditorFont & { file: string } => Boolean(font.file))
    .map(
      (font) =>
        `@font-face{font-family:${quoted(font.cssFamily)};src:url("${font.file}") format("woff2");font-style:normal;font-weight:400;font-display:swap;}`,
    )
    .join("\n");
}

export function documentFontFaceCss(document: PhotoBookDocument): string {
  const fonts = new Map<string, EditorFont>();
  for (const family of documentFontFamilies(document)) {
    const font = fontById(family);
    if (font?.file) fonts.set(font.id, font);
  }
  return editorFontFaceCss([...fonts.values()]);
}

/** Resolves the primary font faces used by a document before canvas painting. */
export async function loadDocumentFonts(document: PhotoBookDocument): Promise<void> {
  if (typeof globalThis.document === "undefined" || !globalThis.document.fonts) return;
  const faces = globalThis.document.fonts;
  await Promise.all(
    documentFontFamilies(document).map(async (family) => {
      const font = fontById(family);
      if (!font) return;
      try {
        await faces.load(`16px ${canvasPrimaryFontFamily(font.id)}`, "BESbswy ሰላም ዓለም");
      } catch {
        // Keep the document's CSS fallback stack if a preview font cannot load.
      }
    }),
  );
  await faces.ready;
}

export const editorFontPreviewText = "The quick brown fox · 123";
export const ethiopicFontPreviewText = "ሰላም ዓለም · አማርኛ";
