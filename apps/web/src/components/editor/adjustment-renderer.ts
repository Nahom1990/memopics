"use client";

import {
  adjustmentCacheKey,
  applyAdjustmentsPreview,
  type PhotoAdjustments,
} from "@photobook/document";

export type PreviewQuality = "low" | "full";

export interface RenderAdjustmentOptions {
  /** Longest output edge in CSS pixels. Keep it close to the on-screen size. */
  maxEdge: number;
  quality: PreviewQuality;
}

interface CachedCanvas {
  canvas: HTMLCanvasElement;
  bytes: number;
}

const cache = new Map<string, CachedCanvas>();

/** Keeps the preview cache bounded on phones and low-memory devices. */
function maxCacheBytes(): number {
  if (typeof window === "undefined") return 48 * 1024 * 1024;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const smallScreen = window.matchMedia("(max-width: 767px)").matches;
  if (smallScreen || memory <= 4) return 28 * 1024 * 1024;
  return 72 * 1024 * 1024;
}

function cacheKey(
  source: string,
  adjustments: PhotoAdjustments,
  size: { width: number; height: number },
  quality: PreviewQuality,
): string {
  return `${source}|${adjustmentCacheKey(adjustments)}|${size.width}x${size.height}|${quality}`;
}

function touch(key: string, entry: CachedCanvas): void {
  cache.delete(key);
  cache.set(key, entry);
}

function evict(): void {
  let bytes = 0;
  for (const entry of cache.values()) bytes += entry.bytes;
  const limit = maxCacheBytes();
  while (bytes > limit && cache.size > 1) {
    const oldest = cache.keys().next().value as string | undefined;
    if (!oldest) break;
    const entry = cache.get(oldest);
    if (entry) bytes -= entry.bytes;
    cache.delete(oldest);
  }
}

/** Diagnostics for the performance budget tests and the debug overlay. */
export function previewCacheStats(): { entries: number; bytes: number } {
  let bytes = 0;
  for (const entry of cache.values()) bytes += entry.bytes;
  return { entries: cache.size, bytes };
}

export function clearPreviewCache(): void {
  cache.clear();
}

function targetSize(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const edge = Math.max(96, Math.round(maxEdge));
  const scale = Math.min(1, edge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = (a_position + 1.0) * 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_image;
uniform vec2 u_texel;
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_warmth;
uniform float u_tint;
uniform float u_highlights;
uniform float u_shadows;
uniform float u_sharpness;
uniform float u_vignette;
uniform float u_bw;

vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float smoothstepRange(float edge0, float edge1, float x) {
  float t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

vec3 adjusted(vec2 uv) {
  vec4 sample = texture2D(u_image, uv);
  vec3 color = toLinear(sample.rgb);
  color.r *= 1.0 + 0.32 * u_warmth;
  color.b *= 1.0 - 0.32 * u_warmth;
  color.r *= 1.0 + 0.12 * u_tint;
  color.g *= 1.0 - 0.12 * u_tint;
  color.b *= 1.0 + 0.12 * u_tint;
  color *= pow(2.0, 1.5 * u_brightness);
  float pivot = 0.18;
  color = pivot * pow(max(color / pivot, vec3(0.0)), vec3(pow(2.0, 0.9 * u_contrast)));
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float highlightMask = smoothstepRange(0.45, 1.0, luma);
  float shadowMask = 1.0 - smoothstepRange(0.0, 0.55, luma);
  color *= 1.0 + u_highlights * 0.70 * highlightMask;
  color *= 1.0 + u_shadows * 0.70 * shadowMask;
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(grey + (color - grey) * (1.0 + u_saturation), vec3(grey), u_bw);
  return toSrgb(color);
}

void main() {
  vec3 center = adjusted(v_uv);
  if (u_sharpness > 0.001) {
    vec3 blur =
      adjusted(v_uv + vec2(-u_texel.x, -u_texel.y)) +
      adjusted(v_uv + vec2(0.0, -u_texel.y)) +
      adjusted(v_uv + vec2(u_texel.x, -u_texel.y)) +
      adjusted(v_uv + vec2(-u_texel.x, 0.0)) +
      adjusted(v_uv) +
      adjusted(v_uv + vec2(u_texel.x, 0.0)) +
      adjusted(v_uv + vec2(-u_texel.x, u_texel.y)) +
      adjusted(v_uv + vec2(0.0, u_texel.y)) +
      adjusted(v_uv + vec2(u_texel.x, u_texel.y));
    blur /= 9.0;
    center = clamp(center + (center - blur) * (0.85 * u_sharpness), 0.0, 1.0);
  }
  if (u_vignette > 0.001) {
    float distance = length((v_uv - 0.5) * 2.0) / 1.41421356;
    float falloff = smoothstepRange(0.35, 1.0, min(distance, 1.0)) * u_vignette;
    center *= 1.0 - 0.65 * falloff;
  }
  vec4 source = texture2D(u_image, v_uv);
  gl_FragColor = vec4(center, source.a);
}
`;

interface GlState {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
  texture: WebGLTexture;
  buffer: WebGLBuffer;
}

let glState: GlState | null = null;
let glUnavailable = false;

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("WebGL shader allocation failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "WebGL shader compilation failed");
  }
  return shader;
}

function ensureGl(): GlState | null {
  if (glState) return glState;
  if (glUnavailable || typeof document === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error("WebGL unavailable");
    const program = gl.createProgram();
    if (!program) throw new Error("WebGL program allocation failed");
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? "WebGL link failed");
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(program);
    const names = [
      "u_image",
      "u_texel",
      "u_brightness",
      "u_contrast",
      "u_saturation",
      "u_warmth",
      "u_tint",
      "u_highlights",
      "u_shadows",
      "u_sharpness",
      "u_vignette",
      "u_bw",
    ];
    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) uniforms[name] = gl.getUniformLocation(program, name);
    const texture = gl.createTexture();
    if (!texture) throw new Error("WebGL texture allocation failed");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(uniforms.u_image ?? null, 0);
    glState = { canvas, gl, program, uniforms, texture, buffer };
    return glState;
  } catch {
    glUnavailable = true;
    return null;
  }
}

function renderWebgl(
  image: HTMLImageElement,
  adjustments: PhotoAdjustments,
  size: { width: number; height: number },
): HTMLCanvasElement | null {
  const state = ensureGl();
  if (!state) return null;
  const { gl, canvas } = state;
  try {
    canvas.width = size.width;
    canvas.height = size.height;
    gl.viewport(0, 0, size.width, size.height);
    gl.useProgram(state.program);
    gl.bindTexture(gl.TEXTURE_2D, state.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    const u = state.uniforms;
    gl.uniform2f(u.u_texel ?? null, 1 / size.width, 1 / size.height);
    gl.uniform1f(u.u_brightness ?? null, adjustments.brightness);
    gl.uniform1f(u.u_contrast ?? null, adjustments.contrast);
    gl.uniform1f(u.u_saturation ?? null, adjustments.saturation);
    gl.uniform1f(u.u_warmth ?? null, adjustments.warmth);
    gl.uniform1f(u.u_tint ?? null, adjustments.tint);
    gl.uniform1f(u.u_highlights ?? null, adjustments.highlights);
    gl.uniform1f(u.u_shadows ?? null, adjustments.shadows);
    gl.uniform1f(u.u_sharpness ?? null, adjustments.sharpness);
    gl.uniform1f(u.u_vignette ?? null, adjustments.vignette);
    gl.uniform1f(u.u_bw ?? null, adjustments.blackAndWhite ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.buffer);
    const position = gl.getAttribLocation(state.program, "a_position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const output = document.createElement("canvas");
    output.width = size.width;
    output.height = size.height;
    const ctx = output.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, size.width, size.height);
    return output;
  } catch {
    return null;
  }
}

function renderCanvas2d(
  image: HTMLImageElement,
  adjustments: PhotoAdjustments,
  size: { width: number; height: number },
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return canvas;
  context.drawImage(image, 0, 0, size.width, size.height);
  try {
    const data = context.getImageData(0, 0, size.width, size.height);
    const output = applyAdjustmentsPreview(data.data, size.width, size.height, adjustments);
    const pixels = new Uint8ClampedArray(output.length);
    pixels.set(output);
    context.putImageData(new ImageData(pixels, size.width, size.height), 0, 0);
  } catch {
    // A cross-origin source without CORS headers taints the canvas. Keep the
    // unadjusted image rather than failing the editor; the ADR covers bucket CORS.
  }
  return canvas;
}

/**
 * Renders one adjusted preview into a cached canvas. WebGL is preferred; the
 * Canvas2D path is independent and is covered by the golden tests for the pure
 * reference implementation.
 */
export function renderAdjustedPreview(
  image: HTMLImageElement,
  adjustments: PhotoAdjustments,
  options: RenderAdjustmentOptions,
): HTMLCanvasElement {
  const size = targetSize(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
    options.maxEdge,
  );
  const key = cacheKey(image.currentSrc || image.src, adjustments, size, options.quality);
  const cached = cache.get(key);
  if (cached) {
    touch(key, cached);
    return cached.canvas;
  }
  const canvas = renderWebgl(image, adjustments, size) ?? renderCanvas2d(image, adjustments, size);
  const entry = { canvas, bytes: size.width * size.height * 4 };
  cache.set(key, entry);
  evict();
  return canvas;
}
