import { fraunces, manrope, notoSansEthiopic, notoSerifEthiopic } from "@/fonts";

const display = `${fraunces.style.fontFamily}, ${notoSerifEthiopic.style.fontFamily}, Georgia, serif`;
const body = `${manrope.style.fontFamily}, ${notoSansEthiopic.style.fontFamily}, system-ui, sans-serif`;

export const editorFontChoices = [
  { id: "Fraunces", label: "Fraunces", css: display },
  { id: "Manrope", label: "Manrope", css: body },
] as const;

export function canvasFontFamily(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("fraunces") || lower.includes("serif")) return display;
  return body;
}

export function canvasFontStyle(input: { italic: boolean; weight: number }): string {
  const parts: string[] = [];
  if (input.italic) parts.push("italic");
  if (input.weight >= 700) parts.push("bold");
  return parts.length > 0 ? parts.join(" ") : "normal";
}
