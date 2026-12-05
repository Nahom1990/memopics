/* global window, document, Image, requestAnimationFrame */
import { createRequire } from "node:module";
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const konvaRoot = dirname(
  require.resolve("konva/package.json", { paths: [join(root, "apps/web")] }),
);
const konvaPath = join(konvaRoot, "konva.min.js");
const konvaSource = readFileSync(konvaPath, "utf8");
const reactKonvaRoot = dirname(
  require.resolve("react-konva/package.json", { paths: [join(root, "apps/web")] }),
);

function gzipBytes(value) {
  return gzipSync(Buffer.isBuffer(value) ? value : Buffer.from(value)).byteLength;
}

function dirFiles(path) {
  const files = [];
  for (const entry of readdirSync(path)) {
    const full = join(path, entry);
    const info = statSync(full);
    if (info.isDirectory()) files.push(...dirFiles(full));
    else if (entry.endsWith(".js")) files.push(full);
  }
  return files;
}

const dataUrls = Array.from({ length: 40 }, (_, index) => {
  const hue = (index * 37) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="hsl(${hue} 55% 52%)"/><circle cx="${120 + (index % 5) * 90}" cy="240" r="90" fill="hsl(${(hue + 40) % 360} 60% 76%)"/><text x="30" y="450" font-family="sans-serif" font-size="42" fill="white">Photo ${index + 1}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
});

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html,body{margin:0;background:#171310;color:#f5efe8;font-family:sans-serif}
  .bench{display:grid;grid-template-columns:1200px 1200px;gap:24px;padding:24px}
  .stage{width:1200px;height:800px;background:#fffaf4;position:relative}
  svg{display:block;width:1200px;height:800px;background:#fffaf4}
</style></head><body>
<div class="bench">
  <div><h2>Konva</h2><div id="konva" class="stage"></div></div>
  <div><h2>SVG</h2><div class="stage"><svg id="svg" viewBox="0 0 1200 800"><g id="svg-scene"></g></svg></div></div>
</div>
</body></html>`;

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 2500, height: 900 }, hasTouch: true });
await page.setContent(html);
await page.addScriptTag({ content: konvaSource });

const setup = await page.evaluate(async (urls) => {
  const Konva = window.Konva;
  const images = await Promise.all(
    urls.map(
      (src) =>
        new Promise((resolveImage, reject) => {
          const image = new Image();
          image.onload = () => resolveImage(image);
          image.onerror = reject;
          image.src = src;
        }),
    ),
  );

  const stage = new Konva.Stage({ container: "konva", width: 1200, height: 800 });
  const layer = new Konva.Layer();
  stage.add(layer);
  const nodes = [];
  for (let index = 0; index < 40; index += 1) {
    const x = (index % 8) * 145 + 20;
    const y = Math.floor(index / 8) * 150 + 20;
    const node = new Konva.Image({
      image: images[index],
      x,
      y,
      width: 130,
      height: 130,
      draggable: true,
    });
    nodes.push(node);
    layer.add(node);
    const label = new Konva.Text({
      x: x + 4,
      y: y + 110,
      text: `Photo ${index + 1}`,
      fontSize: 13,
      fill: "#ffffff",
    });
    layer.add(label);
  }
  layer.draw();

  const svgScene = document.getElementById("svg-scene");
  const svgNodes = [];
  for (let index = 0; index < 40; index += 1) {
    const x = (index % 8) * 145 + 20;
    const y = Math.floor(index / 8) * 150 + 20;
    const image = document.createElementNS("http://www.w3.org/2000/svg", "image");
    image.setAttribute("href", urls[index]);
    image.setAttribute("x", String(x));
    image.setAttribute("y", String(y));
    image.setAttribute("width", "130");
    image.setAttribute("height", "130");
    svgScene.appendChild(image);
    svgNodes.push(image);
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", String(x + 4));
    text.setAttribute("y", String(y + 124));
    text.setAttribute("font-size", "13");
    text.setAttribute("fill", "white");
    text.textContent = `Photo ${index + 1}`;
    svgScene.appendChild(text);
  }

  window.__konvaStage = stage;
  window.__konvaNodes = nodes;
  return { nodes: nodes.length, svgNodes: svgNodes.length };
}, dataUrls);

async function measure(scene, mode) {
  return page.evaluate(
    async ({ scene, mode }) => {
      const start = performance.now();
      let frames = 0;
      let last = start;
      const deltas = [];
      const konvaStage = window.__konvaStage ?? null;
      const konvaNodes = window.__konvaNodes ?? [];
      const svgScene = document.getElementById("svg-scene");
      const svgImage = svgScene.querySelector("image");
      return await new Promise((resolveMeasure) => {
        function tick(time) {
          frames += 1;
          if (deltas.length > 0 || frames > 1) {
            const delta = time - last;
            if (delta > 0) deltas.push(delta);
          }
          last = time;
          const elapsed = time - start;
          const phase = Math.sin(elapsed / 280);
          if (scene === "konva") {
            if (!konvaStage) return resolveMeasure({ error: "missing Konva stage" });
            if (mode === "zoom") {
              konvaStage.scale({ x: 0.88 + 0.16 * phase, y: 0.88 + 0.16 * phase });
              konvaStage.position({ x: 40 * phase, y: 20 * phase });
            } else if (konvaNodes[0]) {
              konvaNodes[0].x(20 + 90 * phase);
              konvaNodes[0].y(20 + 50 * phase);
              konvaNodes[0].rotation(6 * phase);
            }
            konvaStage.batchDraw();
          } else if (mode === "zoom") {
            svgScene.setAttribute(
              "transform",
              `translate(${40 * phase} ${20 * phase}) scale(${0.88 + 0.16 * phase})`,
            );
          } else if (svgImage) {
            svgImage.setAttribute("x", String(20 + 90 * phase));
            svgImage.setAttribute("y", String(20 + 50 * phase));
          }
          if (elapsed < 2000) requestAnimationFrame(tick);
          else {
            const sorted = [...deltas].sort((a, b) => a - b);
            resolveMeasure({
              frames,
              seconds: elapsed / 1000,
              fps: frames / (elapsed / 1000),
              p95FrameMs: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
            });
          }
        }
        requestAnimationFrame(tick);
      });
    },
    { scene, mode },
  );
}

const drag = await measure("konva", "drag");
const zoom = await measure("konva", "zoom");
const svgDrag = await measure("svg", "drag");
const svgZoom = await measure("svg", "zoom");

const hit = await page.evaluate(() => {
  const stage = window.__konvaStage;
  const start = performance.now();
  let hits = 0;
  for (let index = 0; index < 3000; index += 1) {
    const x = (index * 53) % 1180;
    const y = (index * 97) % 780;
    if (stage.getIntersection({ x, y })) hits += 1;
  }
  const konvaMs = performance.now() - start;
  const svgStart = performance.now();
  let svgHits = 0;
  for (let index = 0; index < 3000; index += 1) {
    const x = (index * 53) % 1180;
    const y = (index * 97) % 780;
    if (document.elementFromPoint(x + 1224, y)) svgHits += 1;
  }
  return { konvaMs, svgMs: performance.now() - svgStart, konvaHits: hits, svgHits };
});

const text = await page.evaluate(async () => {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 120;
  const context = canvas.getContext("2d");
  context.font = '32px "Noto Sans Ethiopic", "Noto Sans", sans-serif';
  const metrics = context.measureText("ሰላም ዓለም — Luma photobooks");
  context.fillStyle = "#111";
  context.fillText("ሰላም ዓለም — Luma photobooks", 8, 60);
  const image = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let painted = 0;
  for (let index = 3; index < image.length; index += 4) if (image[index] > 0) painted += 1;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "text");
  svg.setAttribute("font-family", "Noto Sans Ethiopic, sans-serif");
  svg.setAttribute("font-size", "32");
  svg.textContent = "ሰላም ዓለም — Luma photobooks";
  document.getElementById("svg").appendChild(svg);
  const box = svg.getBBox();
  return {
    canvasWidthPx: Math.round(metrics.width * 100) / 100,
    canvasPaintedPixels: painted,
    svgWidthPx: Math.round(box.width * 100) / 100,
    svgHeightPx: Math.round(box.height * 100) / 100,
    pointerEvents: "PointerEvent" in window,
    touchPoints: navigator.maxTouchPoints,
  };
});

const result = {
  generatedAt: new Date().toISOString(),
  browser: await page.evaluate(() => navigator.userAgent),
  fixture: "40-photo spread, 1200 × 800 CSS px, 40 image nodes + 40 labels",
  setup,
  konva: {
    drag,
    zoom,
    hitTestMsFor3000: hit.konvaMs,
    hitTestHits: hit.konvaHits,
    bundleGzipBytes:
      gzipBytes(konvaSource) +
      gzipBytes(
        dirFiles(reactKonvaRoot)
          .map((file) => readFileSync(file, "utf8"))
          .join("\n"),
      ),
    bundleRawBytes:
      Buffer.byteLength(konvaSource) +
      dirFiles(reactKonvaRoot).reduce((sum, file) => sum + statSync(file).size, 0),
    pointerEvents: text.pointerEvents,
    maxTouchPoints: text.touchPoints,
  },
  svg: {
    drag: svgDrag,
    zoom: svgZoom,
    hitTestMsFor3000: hit.svgMs,
    hitTestHits: hit.svgHits,
    bundleGzipBytes: 0,
    bundleRawBytes: 0,
  },
  text: {
    canvasWidthPx: text.canvasWidthPx,
    canvasPaintedPixels: text.canvasPaintedPixels,
    svgWidthPx: text.svgWidthPx,
    svgHeightPx: text.svgHeightPx,
  },
  notes: [
    "Konva measured with the UMD build plus the react-konva package; SVG measured with zero framework bytes.",
    "FPS is requestAnimationFrame throughput during a continuous drag or zoom, not a synthetic CPU score.",
    "The SVG hit test uses elementFromPoint in a second viewport column.",
  ],
};

const outDir = resolve(root, "docs/performance");
mkdirSync(outDir, { recursive: true });
writeFileSync(
  resolve(outDir, "phase-4a-canvas-spike.json"),
  `${JSON.stringify(result, null, 2)}\n`,
);
console.log(JSON.stringify(result, null, 2));
await browser.close();
