#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const catalog = JSON.parse(readFileSync(join(root, "content/catalog.json"), "utf8"));
const outputDirectory = join(root, "apps/web/public/templates");
mkdirSync(outputDirectory, { recursive: true });

const palettes = [
  ["#f6e7d8", "#c66b3d", "#2f4858"],
  ["#e8f0ea", "#5b8c6e", "#1d3b2a"],
  ["#f3e6ef", "#a35c7a", "#3d2333"],
  ["#e6edf5", "#4f6f95", "#1f2e45"],
  ["#f7efd9", "#c7963d", "#4a3717"],
  ["#e9e4f2", "#725e9c", "#2d2545"],
];

function hash(value) {
  return createHash("sha256").update(value).digest();
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function wrapTitle(title) {
  const words = title.split(" ");
  if (words.length <= 3) return [title];
  const midpoint = Math.ceil(words.length / 2);
  return [words.slice(0, midpoint).join(" "), words.slice(midpoint).join(" ")];
}

function makeArt(slug, title, index) {
  const digest = hash(slug);
  const palette = palettes[digest[0] % palettes.length];
  const [background, accent, ink] = palette;
  const cx = 220 + (digest[1] % 360);
  const cy = 280 + (digest[2] % 340);
  const radius = 150 + (digest[3] % 120);
  const rotation = digest[4] % 90;
  const lines = Array.from({ length: 5 }, (_, line) => {
    const y = 120 + line * 62 + (digest[5 + line] % 24);
    return `<path d="M 70 ${y} C 250 ${y - 30}, 530 ${y + 50}, 730 ${y - 10}" fill="none" stroke="${accent}" stroke-opacity="0.22" stroke-width="2"/>`;
  }).join("\n    ");
  const titleLines = wrapTitle(title);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" role="img" aria-label="${escapeXml(title)} — original placeholder cover art">
  <defs>
    <linearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${background}"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0.16"/>
    </linearGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="0.4"/></filter>
  </defs>
  <rect width="800" height="1000" fill="url(#wash)"/>
  <g transform="rotate(${rotation} 400 500)" filter="url(#soft)">
    <circle cx="${cx}" cy="${cy}" r="${radius}" fill="${accent}" fill-opacity="0.82"/>
    <circle cx="${800 - cx / 2}" cy="${cy + 120}" r="${Math.round(radius * 0.55)}" fill="${ink}" fill-opacity="0.13"/>
    <rect x="${120 + (digest[6] % 80)}" y="${560 + (digest[7] % 80)}" width="360" height="2" fill="${ink}" fill-opacity="0.32"/>
  </g>
  ${lines}
  <text x="70" y="92" font-family="system-ui, sans-serif" font-size="18" letter-spacing="5" fill="${ink}" fill-opacity="0.72">LUMA</text>
  <g font-family="Georgia, 'Times New Roman', serif" fill="${ink}">
    ${titleLines.map((line, lineIndex) => `<text x="70" y="${820 + lineIndex * 58}" font-size="44" font-weight="600">${escapeXml(line)}</text>`).join("\n    ")}
  </g>
  <text x="70" y="946" font-family="system-ui, sans-serif" font-size="14" letter-spacing="2" fill="${ink}" fill-opacity="0.55">ORIGINAL PLACEHOLDER ART · ${String(index + 1).padStart(2, "0")}</text>
</svg>
`;
}

let index = 0;
for (const template of catalog.templates) {
  writeFileSync(
    join(outputDirectory, `${template.slug}.svg`),
    makeArt(template.slug, template.name, index++),
  );
}
for (const seriesEntry of catalog.series) {
  writeFileSync(
    join(outputDirectory, `${seriesEntry.slug}-hero.svg`),
    makeArt(`${seriesEntry.slug}-hero`, seriesEntry.name, index++),
  );
}
console.log(`[art] wrote ${index} original placeholder SVGs to apps/web/public/templates`);
