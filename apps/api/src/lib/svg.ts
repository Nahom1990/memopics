const SCRIPT_BLOCK =
  /<\s*(script|foreignObject|iframe|object|embed|audio|video)\b[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_TAG = /<\s*(script|foreignObject|iframe|object|embed|audio|video)\b[^>]*\/?\s*>/gi;
const EVENT_ATTR = /\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const EXTERNAL_REF =
  /\b(?:href|xlink:href|src|url)\s*=\s*("|')\s*(?!#|data:image\/(?:png|jpeg|webp|gif);)[^"']*\1/gi;
const STYLE_EXTERNAL = /url\s*\(\s*(?!#)[^)]*\)/gi;

export interface SvgSanitiseResult {
  svg: string;
  removed: string[];
}

/**
 * Conservative SVG allow-list for template assets. It strips scripts, event
 * handlers, embedded HTML and external references, leaving inline shapes,
 * text and data image references.
 */
export function sanitiseSvg(input: string): SvgSanitiseResult {
  const removed: string[] = [];
  let svg = input.slice(0, 2_000_000);
  const replace = (pattern: RegExp, label: string) => {
    svg = svg.replace(pattern, () => {
      removed.push(label);
      return "";
    });
  };
  replace(SCRIPT_BLOCK, "script element");
  replace(DANGEROUS_TAG, "unsafe element");
  replace(EVENT_ATTR, "event handler");
  replace(EXTERNAL_REF, "external reference");
  replace(STYLE_EXTERNAL, "external style reference");
  if (/<\s*svg\b/i.test(svg) === false) {
    throw new Error("The uploaded file is not an SVG document.");
  }
  return { svg, removed };
}
