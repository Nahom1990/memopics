const MAX_SVG_BYTES = 2_000_000;
const MAX_SVG_DIMENSION = 30_000;

const SCRIPT_BLOCK =
  /<\s*(script|foreignObject|iframe|object|embed|audio|video|handler|listener)\b[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_TAG =
  /<\s*(script|foreignObject|iframe|object|embed|audio|video|handler|listener)\b[^>]*\/?\s*>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
const XML_DECLARATION = /<\?xml[\s\S]*?\?>/gi;
const DOCTYPE = /<!doctype[\s\S]*?>/gi;
const ENTITY = /<!entity[\s\S]*?>/gi;
const EVENT_ATTR = /\son[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const HREF_ATTR = /\b(?:href|xlink:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style\s*>/gi;
const STYLE_ATTR = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const CSS_URL = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
const UNSAFE_CSS = /(?:@import|expression\s*\(|javascript\s*:|vbscript\s*:)/i;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif);/i;

export interface SvgSanitiseResult {
  svg: string;
  removed: string[];
  width: number | null;
  height: number | null;
}

export interface SvgDimensions {
  width: number;
  height: number;
}

function safeReference(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith("#") || DATA_IMAGE.test(trimmed);
}

function sanitiseCss(css: string, removed: string[]): string | null {
  if (UNSAFE_CSS.test(css)) {
    removed.push("unsafe CSS");
    return null;
  }
  let unsafe = false;
  const sanitised = css.replace(CSS_URL, (match, double, single, bare) => {
    const value = String(double ?? single ?? bare ?? "");
    if (safeReference(value)) return match;
    unsafe = true;
    return "";
  });
  if (unsafe) removed.push("external style reference");
  return sanitised;
}

/** Parse numeric width/height or viewBox values without trusting the XML. */
export function svgDimensions(input: string): SvgDimensions | null {
  const root = /<svg\b([^>]*)>/i.exec(input)?.[1] ?? "";
  const attr = (name: string) =>
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
      .exec(root)
      ?.slice(1)
      .find(Boolean) ?? null;
  const number = (value: string | null) => {
    if (!value) return null;
    const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s*(?:px)?\s*$/i.exec(value);
    const parsed = match ? Number(match[1]) : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  };
  const width = number(attr("width"));
  const height = number(attr("height"));
  if (width && height) return { width, height };

  const viewBox = attr("viewBox");
  if (viewBox) {
    const values = viewBox
      .trim()
      .split(/[\s,]+/)
      .map((value) => Number(value));
    if (values.length === 4 && values.every((value) => Number.isFinite(value))) {
      const viewWidth = values[2] ?? 0;
      const viewHeight = values[3] ?? 0;
      if (viewWidth > 0 && viewHeight > 0) {
        return { width: viewWidth, height: viewHeight };
      }
    }
  }
  return width && height ? { width, height } : null;
}

/**
 * Conservative SVG sanitiser for template assets. It removes active content,
 * external references and unsafe CSS, then validates the document dimensions.
 * The returned markup is stored and served; raw uploads are never public.
 */
export function sanitiseSvg(input: string): SvgSanitiseResult {
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new Error("The uploaded file is not an SVG document.");
  }
  if (new TextEncoder().encode(input).length > MAX_SVG_BYTES) {
    throw new Error("SVG files must be 2 MB or smaller.");
  }

  const removed: string[] = [];
  let svg = input.replace(/^\uFEFF/, "").trim();
  const replace = (pattern: RegExp, label: string) => {
    svg = svg.replace(pattern, () => {
      removed.push(label);
      return "";
    });
  };

  replace(COMMENT, "XML comment");
  replace(XML_DECLARATION, "XML declaration");
  replace(DOCTYPE, "document type declaration");
  replace(ENTITY, "XML entity declaration");
  replace(SCRIPT_BLOCK, "script element");
  replace(DANGEROUS_TAG, "unsafe element");
  replace(EVENT_ATTR, "event handler");
  replace(STYLE_BLOCK, "style element");

  svg = svg.replace(HREF_ATTR, (match, double, single, bare) => {
    const value = String(double ?? single ?? bare ?? "");
    if (safeReference(value)) return match;
    removed.push("external reference");
    return "";
  });

  svg = svg.replace(STYLE_ATTR, (_match, double, single, bare) => {
    const value = String(double ?? single ?? bare ?? "");
    const cleaned = sanitiseCss(value, removed);
    return cleaned === null ? "" : `style="${cleaned.replaceAll('"', "&quot;")}"`;
  });

  // Remove CSS in style elements too, even though style elements themselves
  // are dropped above; this catches malformed/nested style payloads.
  svg = svg.replace(CSS_URL, (match, double, single, bare) => {
    const value = String(double ?? single ?? bare ?? "");
    if (safeReference(value)) return match;
    removed.push("external style reference");
    return "";
  });
  svg = svg.replace(UNSAFE_CSS, () => {
    removed.push("unsafe CSS");
    return "";
  });

  if (/<\s*svg\b/i.test(svg) === false) {
    throw new Error("The uploaded file is not an SVG document.");
  }
  if (/<!\s*(?:doctype|entity)\b/i.test(svg)) {
    throw new Error("SVG document type declarations and entities are not allowed.");
  }
  if (
    /\b(?:href|xlink:href|src)\s*=\s*(?:"|')?\s*(?:javascript|vbscript|file|data:text\/html)/i.test(
      svg,
    )
  ) {
    throw new Error("SVG contains an unsafe reference.");
  }

  const dimensions = svgDimensions(svg);
  if (!dimensions) {
    throw new Error("SVG must have a numeric width and height or a numeric viewBox.");
  }
  if (dimensions.width > MAX_SVG_DIMENSION || dimensions.height > MAX_SVG_DIMENSION) {
    throw new Error("SVG dimensions are too large to process safely.");
  }

  return { svg, removed, width: dimensions.width, height: dimensions.height };
}

export const svgSanitiserLimits = {
  maxBytes: MAX_SVG_BYTES,
  maxDimension: MAX_SVG_DIMENSION,
} as const;
