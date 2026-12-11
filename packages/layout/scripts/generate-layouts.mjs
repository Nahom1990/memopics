import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const output = join(here, "..", "src", "layouts.json");

const M = 0.055;
const G = 0.018;

function rect(x, y, w, h) {
  const rx = round(x);
  const ry = round(y);
  const rw = rx + round(w) > 1 ? round(1 - rx) : round(w);
  const rh = ry + round(h) > 1 ? round(1 - ry) : round(h);
  return { x: rx, y: ry, w: rw, h: rh };
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

function grid(n, columns, { x = M, y = M, w = 1 - M * 2, h = 1 - M * 2 } = {}) {
  const rows = Math.ceil(n / columns);
  const cellW = (w - G * (columns - 1)) / columns;
  const cellH = (h - G * (rows - 1)) / rows;
  return Array.from({ length: n }, (_, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    return rect(x + col * (cellW + G), y + row * (cellH + G), cellW, cellH);
  });
}

function heroTop(n, columns = 2) {
  const hero = rect(M, M, 1 - M * 2, 0.46);
  const rest = grid(n - 1, columns, { x: M, y: 0.54, w: 1 - M * 2, h: 1 - M - 0.54 });
  return [hero, ...rest];
}

function onePage(n, variant) {
  if (n === 1) {
    if (variant === 0) return [rect(0, 0, 1, 1)];
    if (variant === 1) return [rect(M, M, 1 - M * 2, 1 - M * 2)];
    if (variant === 2) return [rect(0.17, 0.17, 0.66, 0.66)];
    return [rect(M, 0.18, 1 - M * 2, 0.64)];
  }
  if (n === 2) {
    if (variant === 0) return [rect(0, 0, 0.5, 1), rect(0.5, 0, 0.5, 1)];
    if (variant === 1) return [rect(0, 0, 1, 0.5), rect(0, 0.5, 1, 0.5)];
    if (variant === 2) return [rect(M, M, 0.55, 1 - M * 2), rect(0.625, M, 0.32, 1 - M * 2)];
    return [rect(M, M, 0.44, 0.44), rect(0.52, 0.52, 0.44, 0.44)];
  }
  if (n === 3) {
    if (variant === 0) return grid(3, 3);
    if (variant === 1) return [rect(0, 0, 0.5, 1), ...grid(2, 1, { x: 0.5, y: 0, w: 0.5, h: 1 })];
    if (variant === 2) return heroTop(3, 2);
    return [rect(M, M, 0.6, 0.6), rect(0.68, M, 0.27, 0.29), rect(0.68, 0.36, 0.27, 0.29)];
  }
  if (n === 4) {
    if (variant === 0) return grid(4, 2);
    if (variant === 1) return grid(4, 4);
    if (variant === 2)
      return [rect(0, 0, 0.56, 1), ...grid(3, 1, { x: 0.56, y: 0, w: 0.44, h: 1 })];
    return [
      rect(M, M, 0.44, 0.44),
      rect(0.52, M, 0.44, 0.44),
      rect(M, 0.52, 0.44, 0.44),
      rect(0.52, 0.52, 0.44, 0.44),
    ];
  }
  const columns = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(n))));
  if (variant === 1) return heroTop(n, columns);
  if (variant === 2) return grid(n, 2);
  if (variant === 3) {
    return grid(n, columns, { x: 0, y: 0, w: 1, h: 1 });
  }
  return grid(n, columns);
}

function spread(n, variant) {
  const x0 = 0.035;
  const y0 = 0.06;
  const w = 0.93;
  const h = 0.88;
  if (variant === 0)
    return grid(n, Math.min(4, Math.max(2, Math.ceil(n / 2))), { x: x0, y: y0, w, h });
  if (variant === 1) {
    const hero = rect(x0, y0, w, h * 0.48);
    return [
      hero,
      ...grid(n - 1, Math.min(4, Math.max(2, Math.ceil((n - 1) / 2))), {
        x: x0,
        y: y0 + h * 0.52,
        w,
        h: h * 0.48,
      }),
    ];
  }
  if (variant === 2) {
    const left = Math.ceil(n / 2);
    const right = n - left;
    return [
      ...grid(left, 1, { x: x0, y: y0, w: 0.44, h }),
      ...grid(right, 1, { x: 0.53, y: y0, w: 0.44, h }),
    ];
  }
  const columns = Math.min(5, Math.max(2, Math.ceil(n / 2)));
  return grid(n, columns, { x: 0, y: 0, w: 1, h: 1 });
}

function cover(variant) {
  if (variant === 0) return [rect(0, 0, 1, 1)];
  if (variant === 1) return [rect(M, M, 1 - M * 2, 1 - M * 2)];
  if (variant === 2) return [rect(0, 0, 1, 0.62), rect(M, 0.68, 1 - M * 2, 0.24)];
  if (variant === 3)
    return [rect(0, 0, 0.62, 1), rect(0.66, M, 0.28, 0.28), rect(0.66, 0.36, 0.28, 0.28)];
  if (variant === 4) return [rect(0.12, 0.12, 0.76, 0.76)];
  return [rect(0, 0, 0.5, 1), rect(0.5, 0, 0.5, 1)];
}

const layouts = [];

for (let n = 1; n <= 10; n += 1) {
  for (let variant = 0; variant < 4; variant += 1) {
    layouts.push({
      id: `one-${n}-${variant + 1}`,
      kind: "one-page",
      name:
        n === 1
          ? ["Full page", "Quiet inset", "Square note", "Wide margin"][variant]
          : `${n} photo${n === 1 ? "" : "s"} · ${["Grid", "Hero", "Columns", "Mosaic"][variant]}`,
      photoCount: n,
      orientation:
        n === 1 ? "any" : variant === 1 ? "landscape" : variant === 2 ? "portrait" : "mixed",
      tags: ["one-page", `photos-${n}`, ["grid", "hero", "columns", "mosaic"][variant]],
      frames: onePage(n, variant),
    });
  }
}

layouts.push({
  id: "spread-1-1",
  kind: "spread",
  name: "1 photo · Full bleed",
  photoCount: 1,
  orientation: "mixed",
  tags: ["spread", "photos-1", "bleed"],
  frames: [rect(0, 0, 1, 1)],
});
layouts.push({
  id: "spread-1-2",
  kind: "spread",
  name: "1 photo · Inset",
  photoCount: 1,
  orientation: "mixed",
  tags: ["spread", "photos-1", "inset"],
  frames: [rect(0.035, 0.06, 0.93, 0.88)],
});
layouts.push({
  id: "spread-1-3",
  kind: "spread",
  name: "1 photo · Panorama with caption",
  photoCount: 1,
  orientation: "landscape",
  tags: ["spread", "photos-1", "panorama", "caption"],
  frames: [rect(0.035, 0.07, 0.93, 0.56)],
  textSlots: [
    {
      ...rect(0.12, 0.7, 0.76, 0.16),
      content: "Add a caption",
      style: { fontSizePt: 16, align: "center", verticalAlign: "middle" },
    },
  ],
});
layouts.push({
  id: "spread-1-4",
  kind: "spread",
  name: "1 photo · Full bleed with overlay",
  photoCount: 1,
  orientation: "mixed",
  tags: ["spread", "photos-1", "bleed", "overlay", "caption"],
  frames: [rect(0, 0, 1, 1)],
  textSlots: [
    {
      ...rect(0.08, 0.7, 0.84, 0.18),
      content: "Your story",
      style: {
        fontSizePt: 28,
        weight: 700,
        color: "#fffaf4",
        align: "left",
        verticalAlign: "bottom",
        shadow: true,
      },
    },
  ],
});
layouts.push({
  id: "spread-1-5",
  kind: "spread",
  name: "1 photo · Left heavy with caption",
  photoCount: 1,
  orientation: "portrait",
  tags: ["spread", "photos-1", "left-heavy", "caption"],
  frames: [rect(0, 0, 0.62, 1)],
  textSlots: [
    {
      ...rect(0.68, 0.16, 0.26, 0.42),
      content: "Your story",
      style: { fontSizePt: 20, weight: 600, align: "left", verticalAlign: "top" },
    },
  ],
});
layouts.push({
  id: "spread-1-6",
  kind: "spread",
  name: "1 photo · Right heavy with caption",
  photoCount: 1,
  orientation: "portrait",
  tags: ["spread", "photos-1", "right-heavy", "caption"],
  frames: [rect(0.38, 0, 0.62, 1)],
  textSlots: [
    {
      ...rect(0.06, 0.16, 0.26, 0.42),
      content: "Your story",
      style: { fontSizePt: 20, weight: 600, align: "left", verticalAlign: "top" },
    },
  ],
});

for (let n = 2; n <= 11; n += 1) {
  for (let variant = 0; variant < 4; variant += 1) {
    layouts.push({
      id: `spread-${n}-${variant + 1}`,
      kind: "spread",
      name: `${n} photos · ${["Even grid", "Panorama", "Two columns", "Full bleed"][variant]}`,
      photoCount: n,
      orientation: variant === 1 ? "landscape" : variant === 2 ? "portrait" : "mixed",
      tags: ["spread", `photos-${n}`, ["grid", "panorama", "columns", "bleed"][variant]],
      frames: spread(n, variant),
    });
  }
}

for (let variant = 0; variant < 6; variant += 1) {
  layouts.push({
    id: `cover-front-${variant + 1}`,
    kind: "cover",
    target: "front",
    name: `Front cover · ${["Full bleed", "Inset", "Title band", "Side note", "Quiet square", "Split"][variant]}`,
    photoCount: variant === 3 ? 3 : variant === 2 || variant === 5 ? 2 : 1,
    orientation: "mixed",
    tags: ["cover", "front", ["bleed", "inset", "band", "side", "square", "split"][variant]],
    frames: cover(variant),
  });
  layouts.push({
    id: `cover-back-${variant + 1}`,
    kind: "cover",
    target: "back",
    name: `Back cover · ${["Full bleed", "Inset", "Note band", "Side note", "Quiet square", "Split"][variant]}`,
    photoCount: variant === 3 ? 3 : variant === 2 || variant === 5 ? 2 : 1,
    orientation: "mixed",
    tags: ["cover", "back", ["bleed", "inset", "band", "side", "square", "split"][variant]],
    frames: cover(variant),
  });
}

const unique = new Set(layouts.map((layout) => layout.id));
if (unique.size !== layouts.length) throw new Error("Duplicate layout ids");
if (layouts.filter((layout) => layout.kind === "one-page").length < 40)
  throw new Error("Need 40 one-page layouts");
if (layouts.filter((layout) => layout.kind === "spread").length < 40)
  throw new Error("Need 40 spread layouts");
if (layouts.filter((layout) => layout.kind === "cover").length !== 12)
  throw new Error("Need 12 cover layouts");

await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify({ version: 1, layouts }, null, 2)}\n`, "utf8");
console.log(`Wrote ${layouts.length} layouts to ${output}`);
