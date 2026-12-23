export const assetKinds = [
  "sticker",
  "background",
  "sample_photo",
  "logo",
  "font",
  "cover_image",
] as const;
export type AssetKind = (typeof assetKinds)[number];

export const assetLicenceOptions = [
  "CC0 1.0",
  "CC BY 4.0",
  "CC BY-SA 4.0",
  "Unsplash License",
  "Pexels License",
  "Own work",
  "Purchased licence",
  "Other",
] as const;

export const acceptedAssetMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/svg+xml",
] as const;

export type AssetFileType = "jpeg" | "png" | "webp" | "heic" | "svg";

export interface DetectedAssetFile {
  type: AssetFileType;
  mimeType: string;
}

export interface AssetUploadLimits {
  maxPhotoBytes: number;
  maxSvgBytes: number;
}

export interface AssetUploadCandidate {
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 8_192));
  const withoutBom = head.replace(/^\uFEFF/, "").trimStart();
  if (!/^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(withoutBom)) {
    return false;
  }
  return /<\s*svg\b/i.test(head);
}

/** Magic-byte detection for asset uploads. Extensions and declared MIME are not trusted. */
export function detectAssetFileType(bytes: Uint8Array): DetectedAssetFile | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { type: "jpeg", mimeType: "image/jpeg" };
  }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { type: "png", mimeType: "image/png" };
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return { type: "webp", mimeType: "image/webp" };
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4).toLowerCase();
    if (["heic", "heix", "hevc", "hevx", "heif", "mif1", "msf1"].includes(brand)) {
      return {
        type: "heic",
        mimeType: brand === "mif1" || brand === "msf1" ? "image/heif" : "image/heic",
      };
    }
  }
  if (looksLikeSvg(bytes)) return { type: "svg", mimeType: "image/svg+xml" };
  return null;
}

export function extensionForAssetMime(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/heic":
    case "image/heif":
      return "heic";
    case "image/svg+xml":
      return "svg";
    default:
      return "bin";
  }
}

function extensionFromFilename(filename: string): string {
  return filename.split(".").pop()?.toLowerCase() ?? "";
}

/** Browser MIME detection is inconsistent; infer a safe declaration from the extension. */
export function declaredMimeFromFilename(filename: string, mimeType?: string | null): string {
  const mime = (mimeType ?? "").trim().toLowerCase();
  if (acceptedAssetMimeTypes.includes(mime as (typeof acceptedAssetMimeTypes)[number])) return mime;
  switch (extensionFromFilename(filename)) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "heic":
      return "image/heic";
    case "heif":
      return "image/heif";
    case "svg":
      return "image/svg+xml";
    default:
      return mime;
  }
}

export function validateAssetUpload(
  input: AssetUploadCandidate,
  limits: AssetUploadLimits,
): string | null {
  const mime = declaredMimeFromFilename(input.filename, input.mimeType);
  if (!acceptedAssetMimeTypes.includes(mime as (typeof acceptedAssetMimeTypes)[number])) {
    return "That file type isn't supported. Add JPEG, PNG, WebP, HEIC or SVG files.";
  }
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    return "That file is empty.";
  }
  const max = mime === "image/svg+xml" ? limits.maxSvgBytes : limits.maxPhotoBytes;
  if (input.sizeBytes > max) {
    return mime === "image/svg+xml"
      ? "SVG files must be 2 MB or smaller."
      : `Photos must be ${Math.floor(max / (1024 * 1024))} MB or smaller.`;
  }
  return null;
}
