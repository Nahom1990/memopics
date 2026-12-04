export interface NormalisedExif {
  capturedAt: string | null;
  orientation: number | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lens: string | null;
  iso: number | null;
  aperture: number | null;
  exposureTime: number | null;
  focalLength: number | null;
  /** Private. Stored on the photo row but never serialized by the public API. */
  gps: { latitude: number; longitude: number } | null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim().slice(0, 200) : null;
}

function dateOrNull(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

export function normaliseExif(input: Record<string, unknown> | null | undefined): NormalisedExif {
  const exif = input ?? {};
  const latitude = numberOrNull(exif.latitude ?? exif.GPSLatitude);
  const longitude = numberOrNull(exif.longitude ?? exif.GPSLongitude);

  return {
    capturedAt: dateOrNull(exif.DateTimeOriginal ?? exif.CreateDate ?? exif.ModifyDate),
    orientation: numberOrNull(exif.Orientation),
    cameraMake: stringOrNull(exif.Make),
    cameraModel: stringOrNull(exif.Model),
    lens: stringOrNull(exif.LensModel ?? exif.Lens),
    iso: numberOrNull(exif.ISO),
    aperture: numberOrNull(exif.FNumber ?? exif.ApertureValue),
    exposureTime: numberOrNull(exif.ExposureTime),
    focalLength: numberOrNull(exif.FocalLength),
    gps:
      latitude !== null &&
      longitude !== null &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180
        ? { latitude, longitude }
        : null,
  };
}

/** Public metadata intentionally excludes GPS and raw EXIF. */
export function publicExif(exif: NormalisedExif): Omit<NormalisedExif, "gps"> {
  const { gps: _gps, ...rest } = exif;
  return rest;
}
