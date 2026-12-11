# Photo adjustment specification (v1.0.0)

Status: **version 1.0.0**, Phase 5. Executable reference:
`packages/document/src/adjustments.ts` (`ADJUSTMENT_SPEC_VERSION`). Phase 7's
libvips renderer must implement this document and match the reference within the
golden-image tolerance below.

Originals are never modified. Adjustments are stored per photo frame in the
versioned Document and applied to preview derivatives and, later, print renders.

## Colour pipeline

All arithmetic happens in **linear-light sRGB** with Rec.709 luminance weights,
then is encoded back to sRGB. Images are assumed to be sRGB (or converted to
sRGB before this stage); no ICC profile is embedded in the document. This
decision is recorded in ADR 0017.

1. **Decode** each 8-bit sRGB channel to linear `[0,1]`:

   ```
   c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ^ 2.4
   ```

2. **White balance** (`warmth w`, `tint t`, both `-1..1`):

   ```
   R *= 1 + 0.32 w
   B *= 1 - 0.32 w
   R *= 1 + 0.12 t
   G *= 1 - 0.12 t
   B *= 1 + 0.12 t
   ```

   Positive `warmth` warms the image; positive `tint` adds magenta.

3. **Exposure** (`brightness b`, `-1..1`): multiply linear RGB by
   `2 ^ (1.5 b)`.

4. **Contrast** (`contrast c`, `-1..1`) around middle grey `P = 0.18`:

   ```
   out = P * max(0, in / P) ^ (2 ^ (0.9 c))
   ```

5. **Highlights / shadows** (`-1..1`), using linear luminance `Y`:

   ```
   highlightMask = smoothstep(0.45, 1.00, Y)
   shadowMask    = 1 - smoothstep(0.00, 0.55, Y)
   RGB *= 1 + highlights * 0.70 * highlightMask
   RGB *= 1 + shadows    * 0.70 * shadowMask
   ```

6. **Saturation** (`s`, `-1..1`) or **black & white**:

   ```
   Y = 0.2126 R + 0.7152 G + 0.0722 B
   out = Y + (RGB - Y) * (1 + s)      // colour
   out = Y                             // blackAndWhite
   ```

7. **Clamp** linear RGB to `[0,1]` and **encode** to sRGB.

8. **Sharpness** (`0..1`): unsharp mask in display space with a 3×3 box blur
   (edge-clamped), `out = in + (in - blur) * 0.85 * sharpness`.

9. **Vignette** (`0..1`) in display space. With normalised centre distance
   `r = hypot(dx,dy) / sqrt(2)` clamped to `1`:

   ```
   falloff = smoothstep(0.35, 1.0, r) * vignette
   RGB *= 1 - 0.65 * falloff
   ```

10. **Alpha** is copied unchanged. Fully transparent pixels keep their colour.

## Parameters

| Key             | Range  | Default | Meaning                         |
| --------------- | ------ | ------- | ------------------------------- |
| `brightness`    | -1..1  | 0       | Exposure in 1.5 stops           |
| `contrast`      | -1..1  | 0       | Contrast around middle grey     |
| `saturation`    | -1..1  | 0       | −1 grey, +1 double saturation   |
| `warmth`        | -1..1  | 0       | Blue↔amber white balance        |
| `tint`          | -1..1  | 0       | Green↔magenta white balance     |
| `highlights`    | -1..1  | 0       | Highlight recovery/boost        |
| `shadows`       | -1..1  | 0       | Shadow lift/crush               |
| `sharpness`     | 0..1   | 0       | Display-space unsharp mask      |
| `vignette`      | 0..1   | 0       | Corner darkening                |
| `blackAndWhite` | bool   | false   | Monochrome conversion           |
| `presetId`      | string | null    | Last preset, informational only |

Parameters are clamped at every trust boundary (`clampAdjustments`,
`normaliseDocument`). The server never rejects an over-range value; it clamps.

## Presets (8 original looks)

| Id             | Label        | Character                        |
| -------------- | ------------ | -------------------------------- |
| `natural`      | Natural      | Neutral                          |
| `warm-film`    | Warm film    | Warm highlights, gentle vignette |
| `soft-matte`   | Soft matte   | Lifted shadows, muted colour     |
| `clean-bright` | Clean bright | Airy exposure, crisp contrast    |
| `mono`         | Mono         | Neutral black & white            |
| `faded`        | Faded        | Low contrast, nostalgic colour   |
| `vivid`        | Vivid        | Punchy saturation                |
| `golden-hour`  | Golden hour  | Sun-warmed amber                 |

Preset parameters are resolved by `presetAdjustments(id)`. Presets are plain
parameter sets, so a user tweak keeps the id until they change it explicitly.

## Conservative auto-enhance

`autoEnhance` uses the median linear luminance and channel means of a downsampled
image. It only changes exposure and white balance:

```
brightness = clamp(log2(0.20 / medianLuminance) * 0.25, -0.16, +0.16)
warmth     = clamp((meanBlue - meanRed) * 0.18, -0.12, +0.12)
tint       = clamp(-(meanGreen - (meanRed + meanBlue)/2) * 0.18, -0.10, +0.10)
```

Contrast, saturation, sharpness, vignette and black & white stay neutral.

## Preview and reference implementations

- `applyAdjustmentsReference` — float reference used for golden tests and the
  Phase 7 server renderer.
- `applyAdjustmentsPreview` — independent LUT-based implementation used by the
  Canvas2D fallback and compared in golden tests.
- Browser preview uses WebGL when available (fragment shader mirroring the
  equations above) and falls back to the LUT implementation. During slider drags
  it renders a low-resolution derivative, then a full preview on release.

Both pure functions accept `maxEdge` to cap live-preview resolution. The WebGL
renderer is documented in ADR 0017.

## Acceptance

- Golden fixtures live in `packages/document/src/__fixtures__/adjustments/`.
  Regenerate with `pnpm --filter @photobook/document fixtures:adjustments`.
- For every preset and for an extreme parameter set, the preview output must be
  within **average CIE76 ΔE ≤ 3** of the reference. The current tests require
  ΔE < 3 and reference/golden drift < 0.01.
- The version string must change whenever any equation, order or preset changes.
