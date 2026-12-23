/* global document, requestAnimationFrame */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html,body{margin:0;background:#f4f1ea;color:#1c1917;font-family:sans-serif}
  .stage{width:1200px;height:600px;position:relative;overflow:hidden;background:#e7e2d8}
</style></head><body>
  <div id="css-stage" class="stage" style="perspective:2400px"></div>
  <canvas id="canvas-stage" class="stage" width="1200" height="600"></canvas>
  <canvas id="gl-stage" class="stage" width="1200" height="600"></canvas>
</body></html>`;

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-precise-memory-info"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 700 } });
await page.setContent(html);

const setup = await page.evaluate(async () => {
  const pagePx = 600;
  function makePage(label, hue) {
    const canvas = document.createElement("canvas");
    canvas.width = pagePx;
    canvas.height = pagePx;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, pagePx, pagePx);
    gradient.addColorStop(0, `hsl(${hue} 54% 48%)`);
    gradient.addColorStop(1, `hsl(${(hue + 42) % 360} 62% 72%)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, pagePx, pagePx);
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    ctx.fillRect(48, 420, 504, 128);
    ctx.fillStyle = "#1c1917";
    ctx.font = "600 44px sans-serif";
    ctx.fillText(label, 76, 474);
    ctx.font = "24px sans-serif";
    ctx.fillText("Animated book viewer spike · 600 px leaf", 76, 516);
    for (let index = 0; index < 6; index += 1) {
      ctx.beginPath();
      ctx.arc(90 + index * 86, 90 + (index % 2) * 34, 28, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${(hue + index * 32) % 360} 70% 80% / 0.7)`;
      ctx.fill();
    }
    return canvas;
  }

  const pages = {
    left0: makePage("Page 2", 205),
    right0: makePage("Page 3", 28),
    left1: makePage("Page 4", 145),
    right1: makePage("Page 5", 285),
  };

  // CSS 3D: DOM leaf with front/back faces and rigid gradients.
  const cssStage = document.getElementById("css-stage");
  const faceStyle = (canvas) =>
    `background-image:url(${canvas.toDataURL("image/png")});background-size:600px 600px;`;
  cssStage.innerHTML = `
    <div style="position:absolute;left:0;top:0;width:600px;height:600px;${faceStyle(pages.left0)}"></div>
    <div style="position:absolute;left:600px;top:0;width:600px;height:600px;${faceStyle(pages.right1)}"></div>
    <div id="css-leaf" style="position:absolute;left:600px;top:0;width:600px;height:600px;transform-origin:left center;transform-style:preserve-3d;will-change:transform">
      <div style="position:absolute;inset:0;backface-visibility:hidden;${faceStyle(pages.right0)}">
        <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(255,255,255,0.06),rgba(28,25,23,0.26))"></div>
      </div>
      <div style="position:absolute;inset:0;backface-visibility:hidden;transform:rotateY(180deg);${faceStyle(pages.left1)}">
        <div style="position:absolute;inset:0;background:linear-gradient(270deg,rgba(255,255,255,0.06),rgba(28,25,23,0.26))"></div>
      </div>
    </div>`;
  const cssLeaf = document.getElementById("css-leaf");

  // Canvas 2D: full spread redraw with horizontally compressed leaf.
  const canvasStage = document.getElementById("canvas-stage");
  const canvasCtx = canvasStage.getContext("2d", { alpha: false });
  function drawCanvas(angle) {
    canvasCtx.drawImage(pages.left0, 0, 0, 600, 600);
    canvasCtx.drawImage(pages.right1, 600, 0, 600, 600);
    const progress = Math.abs(angle) / Math.PI;
    const width = Math.max(0, Math.cos(angle) * 600);
    const source = progress < 0.5 ? pages.right0 : pages.left1;
    const hinge = 600;
    const x = progress < 0.5 ? hinge : hinge - width;
    canvasCtx.drawImage(source, x, 0, width, 600);
    const shade = canvasCtx.createLinearGradient(x, 0, x + width, 0);
    shade.addColorStop(0, "rgba(255,255,255,0.06)");
    shade.addColorStop(1, "rgba(28,25,23,0.26)");
    canvasCtx.fillStyle = shade;
    canvasCtx.fillRect(x, 0, width, 600);
  }

  // WebGL: textured page quads with a vertex-shader leaf rotation.
  const glStage = document.getElementById("gl-stage");
  const gl = glStage.getContext("webgl", { antialias: false, alpha: false });
  if (!gl) throw new Error("WebGL unavailable");
  const vertex = `attribute vec2 aPos;
    varying vec2 vUv;
    uniform float uOrigin;
    uniform float uWidth;
    uniform float uAngle;
    void main() {
      vUv = aPos;
      float localX = aPos.x * uWidth;
      float x = uOrigin + localX * cos(uAngle);
      float z = localX * sin(uAngle);
      float scale = 1800.0 / (1800.0 - z);
      float sx = (x - 600.0) * scale + 600.0;
      float sy = (aPos.y * 600.0 - 300.0) * scale + 300.0;
      gl_Position = vec4(sx / 600.0 - 1.0, 1.0 - sy / 300.0, 0.0, 1.0);
    }`;
  const fragment = `precision mediump float;
    uniform sampler2D uTexture;
    uniform float uShade;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(uTexture, vUv);
      color.rgb *= (1.0 - uShade * 0.28);
      gl_FragColor = color;
    }`;
  function shader(type, source) {
    const shaderObject = gl.createShader(type);
    gl.shaderSource(shaderObject, source);
    gl.compileShader(shaderObject);
    if (!gl.getShaderParameter(shaderObject, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shaderObject) ?? "shader compile failed");
    }
    return shaderObject;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "link failed");
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  const uOrigin = gl.getUniformLocation(program, "uOrigin");
  const uWidth = gl.getUniformLocation(program, "uWidth");
  const uAngle = gl.getUniformLocation(program, "uAngle");
  const uShade = gl.getUniformLocation(program, "uShade");
  const uTexture = gl.getUniformLocation(program, "uTexture");
  function uploadTexture(canvas) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    return texture;
  }
  const textures = {
    left0: uploadTexture(pages.left0),
    right0: uploadTexture(pages.right0),
    left1: uploadTexture(pages.left1),
    right1: uploadTexture(pages.right1),
  };
  gl.viewport(0, 0, 1200, 600);
  gl.activeTexture(gl.TEXTURE0);
  gl.uniform1i(uTexture, 0);
  function drawQuad(texture, origin, angle, shade) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1f(uOrigin, origin);
    gl.uniform1f(uWidth, 600);
    gl.uniform1f(uAngle, angle);
    gl.uniform1f(uShade, shade);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function drawGl(angle) {
    drawQuad(textures.left0, 0, 0, 0);
    drawQuad(textures.right1, 600, 0, 0);
    const progress = Math.abs(angle) / Math.PI;
    if (progress < 0.5) drawQuad(textures.right0, 600, angle, progress * 2);
    else drawQuad(textures.left1, 600, angle, (1 - progress) * 2);
  }

  function measure(mode, cycles = 5, cycleMs = 600) {
    return new Promise((resolveMeasure) => {
      const frames = [];
      const longTasks = [];
      let observer = null;
      try {
        observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) longTasks.push(entry.duration);
        });
        observer.observe({ entryTypes: ["longtask"] });
      } catch {
        observer = null;
      }
      const start = performance.now();
      let frameCount = 0;
      function tick(now) {
        const elapsed = now - start;
        const cycleElapsed = elapsed % cycleMs;
        const angle = -(cycleElapsed / cycleMs) * Math.PI;
        if (mode === "css") {
          cssLeaf.style.transform = `rotateY(${angle}rad)`;
        } else if (mode === "canvas") {
          drawCanvas(angle);
        } else {
          drawGl(angle);
        }
        frames.push(now);
        frameCount += 1;
        if (elapsed < cycles * cycleMs) {
          requestAnimationFrame(tick);
        } else {
          observer?.disconnect();
          if (gl) gl.finish();
          const gaps = [];
          for (let index = 1; index < frames.length; index += 1) {
            gaps.push(frames[index] - frames[index - 1]);
          }
          const sorted = [...gaps].sort((a, b) => a - b);
          const avgGap = gaps.reduce((sum, value) => sum + value, 0) / Math.max(1, gaps.length);
          resolveMeasure({
            frames: frameCount,
            durationMs: Math.round(elapsed),
            averageFps: Number((1000 / Math.max(1, avgGap)).toFixed(1)),
            p95GapMs: Number((sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(2)),
            maxGapMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
            longTasksMs: longTasks.map((value) => Number(value.toFixed(2))),
          });
        }
      }
      requestAnimationFrame(tick);
    });
  }

  const memory = performance.memory
    ? {
        usedJSHeapSize: performance.memory.usedJSHeapSize,
        totalJSHeapSize: performance.memory.totalJSHeapSize,
      }
    : null;

  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const glInfo = {
    vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };

  const css = await measure("css");
  const canvas = await measure("canvas");
  const webgl = await measure("webgl");

  return {
    fixture: {
      pagePx: [600, 600],
      spreadPx: [1200, 600],
      cycles: 5,
      cycleMs: 600,
      pageArt: "600×600 generated photo/text raster, identical asset for each renderer",
      webglTextures: 4,
      estimatedWebglTextureBytes: 4 * 600 * 600 * 4,
      canvasBackingStoreBytes: 1200 * 600 * 4,
      cssFaces: 4,
    },
    css3d: css,
    canvas2d: canvas,
    webgl,
    glInfo,
    memory,
  };
});

const result = {
  generatedAt: new Date().toISOString(),
  browser: await page.evaluate(() => navigator.userAgent),
  spike: setup,
  notes: [
    "Same 1200×600 stage and 600×600 raster pages are used for CSS 3D, Canvas 2D and WebGL.",
    "Each cycle animates one 600 ms leaf flip; five consecutive cycles measure 3 s of rendering.",
    "WebGL here runs on headless Chrome's software renderer if no hardware GPU is exposed; use the result for relative renderer cost, not a production GPU promise.",
    "The shipped viewer uses CSS 3D so it can reuse the existing Konva/DOM SpreadScene without duplicating page rasterization.",
  ],
};

const outDir = resolve(root, "docs/performance");
mkdirSync(outDir, { recursive: true });
writeFileSync(
  resolve(outDir, "phase-5d-book-viewer-spike.json"),
  `${JSON.stringify(result, null, 2)}\n`,
);
console.log(JSON.stringify(result, null, 2));
await browser.close();
