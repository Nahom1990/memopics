export type PhotoQualityLevel = "outstanding" | "good" | "fair" | "low";

export type PhotoQualityReason =
  "low-resolution" | "resolution-caution" | "blurry" | "near-duplicate" | "exposure" | "too-small";

export interface PhotoQualityConfig {
  /** A photo this much above the good DPI threshold can be outstanding. */
  outstandingDpiMultiplier: number;
  outstandingBlurScore: number;
  goodBlurScore: number;
  fairBlurScore: number;
  lowBlurScore: number;
}

export const PHOTO_QUALITY_CONFIG: PhotoQualityConfig = {
  outstandingDpiMultiplier: 1.35,
  outstandingBlurScore: 70,
  goodBlurScore: 45,
  fairBlurScore: 30,
  lowBlurScore: 20,
};

export interface PhotoQualityWarning {
  code: string;
}

export interface PhotoQualityInput {
  dpi?: number | null;
  dpiStatus?: string | null;
  blurScore?: number | null;
  warnings?: Array<PhotoQualityWarning | string>;
  dpiGood: number;
  dpiCaution: number;
  sizeLabel: string;
  config?: PhotoQualityConfig;
}

export interface PhotoQualityResult {
  level: PhotoQualityLevel;
  reason: PhotoQualityReason | null;
  dpi: number | null;
  sizeLabel: string;
}

const levelRank: Record<PhotoQualityLevel, number> = {
  low: 0,
  fair: 1,
  good: 2,
  outstanding: 3,
};

function worse(left: PhotoQualityLevel, right: PhotoQualityLevel): PhotoQualityLevel {
  return levelRank[left] <= levelRank[right] ? left : right;
}

function warningCode(warning: PhotoQualityWarning | string): string {
  return typeof warning === "string" ? warning : warning.code;
}

// Resolution warnings are produced when a photo is analysed against one
// book size. Once we have the DPI entry for the *current* size we recompute
// resolution from that, so only size-independent warnings stay authoritative.
const resolutionWarnings = new Set([
  "low_resolution",
  "low_resolution_caution",
  "low_dpi",
  "low_dpi_caution",
]);
const lowWarnings = new Set(["too_small", "small_cover", "blurry", "failed"]);
const fairWarnings = new Set(["near_duplicate", "exposure"]);

function statusLevel(status: string | null | undefined): PhotoQualityLevel | null {
  switch (status) {
    case "red":
    case "low":
      return "low";
    case "amber":
    case "caution":
      return "fair";
    case "green":
    case "good":
      return "good";
    default:
      return null;
  }
}

/**
 * Quality is deliberately derived from data we already compute:
 * - the current book size's DPI result from the worker/API,
 * - the sharpness score,
 * - existing analysis warning codes.
 *
 * Levels are downgraded by warnings, never upgraded. When analysis data is
 * missing the photo remains Good rather than being penalised for unknown data.
 */
export function computePhotoQuality(input: PhotoQualityInput): PhotoQualityResult {
  const config = input.config ?? PHOTO_QUALITY_CONFIG;
  const hasCurrentDpi =
    typeof input.dpi === "number" && Number.isFinite(input.dpi) && input.dpi > 0;
  const codes = new Set(
    (input.warnings ?? [])
      .map(warningCode)
      .filter((code) => !(hasCurrentDpi && resolutionWarnings.has(code))),
  );
  let level: PhotoQualityLevel = "good";
  let reason: PhotoQualityReason | null = null;

  const dpi = Number.isFinite(input.dpi) && (input.dpi ?? 0) > 0 ? Math.floor(input.dpi!) : null;
  const fromStatus = statusLevel(input.dpiStatus);
  if (dpi !== null) {
    if (dpi < input.dpiCaution) {
      level = "low";
      reason = "low-resolution";
    } else if (dpi < input.dpiGood) {
      level = "fair";
      reason = "resolution-caution";
    } else if (
      dpi >= input.dpiGood * config.outstandingDpiMultiplier &&
      (input.blurScore === null ||
        input.blurScore === undefined ||
        input.blurScore >= config.outstandingBlurScore) &&
      codes.size === 0
    ) {
      level = "outstanding";
    }
  } else if (fromStatus) {
    level = fromStatus;
    if (level === "low") reason = "low-resolution";
    if (level === "fair") reason = "resolution-caution";
  }

  if (
    input.blurScore !== null &&
    input.blurScore !== undefined &&
    Number.isFinite(input.blurScore)
  ) {
    if (input.blurScore < config.lowBlurScore) {
      level = "low";
      reason = "blurry";
    } else if (input.blurScore < config.goodBlurScore) {
      level = worse(level, "fair");
      reason = reason ?? "blurry";
    }
  }

  for (const code of codes) {
    if (
      lowWarnings.has(code) ||
      (!hasCurrentDpi && (code === "low_resolution" || code === "low_dpi"))
    ) {
      level = "low";
      reason =
        code === "too_small" || code === "small_cover"
          ? "too-small"
          : code === "blurry"
            ? "blurry"
            : "low-resolution";
    }
  }
  for (const code of codes) {
    if (level === "low") break;
    if (
      fairWarnings.has(code) ||
      (!hasCurrentDpi && (code === "low_resolution_caution" || code === "low_dpi_caution"))
    ) {
      level = worse(level, "fair");
      reason =
        code === "near_duplicate"
          ? "near-duplicate"
          : code === "exposure"
            ? "exposure"
            : "resolution-caution";
    }
  }

  return {
    level,
    reason: level === "fair" || level === "low" ? reason : null,
    dpi,
    sizeLabel: input.sizeLabel,
  };
}

export function dpiEntryForSize(
  dpi: Record<string, unknown> | null | undefined,
  sizeKey: string,
): { dpi: number | null; status: string | null } {
  const entry = dpi?.[sizeKey];
  if (typeof entry === "number") {
    return Number.isFinite(entry) && entry > 0
      ? { dpi: entry, status: null }
      : { dpi: null, status: null };
  }
  if (entry && typeof entry === "object") {
    const record = entry as { dpi?: unknown; status?: unknown };
    const value = Number(record.dpi);
    return {
      dpi: Number.isFinite(value) && value > 0 ? value : null,
      status: typeof record.status === "string" ? record.status : null,
    };
  }
  return { dpi: null, status: null };
}
