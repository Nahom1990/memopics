import { describe, expect, it } from "vitest";

import {
  acceptedAssetMimeTypes,
  declaredMimeFromFilename,
  detectAssetFileType,
  extensionForAssetMime,
  validateAssetUpload,
} from "./asset-upload";

const limits = { maxPhotoBytes: 50 * 1024 * 1024, maxSvgBytes: 2 * 1024 * 1024 };

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

function ascii(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

describe("asset upload validation", () => {
  it("detects supported formats from magic bytes", () => {
    expect(detectAssetFileType(bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({
      type: "jpeg",
      mimeType: "image/jpeg",
    });
    expect(detectAssetFileType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toEqual({
      type: "png",
      mimeType: "image/png",
    });
    expect(detectAssetFileType(ascii("RIFF0000WEBPVP8 "))).toEqual({
      type: "webp",
      mimeType: "image/webp",
    });
    expect(detectAssetFileType(ascii("0000ftypheic0000"))).toEqual({
      type: "heic",
      mimeType: "image/heic",
    });
    expect(detectAssetFileType(ascii('<?xml version="1.0"?><svg width="1" height="1"/>'))).toEqual({
      type: "svg",
      mimeType: "image/svg+xml",
    });
    expect(detectAssetFileType(ascii("not an image"))).toBeNull();
    expect(detectAssetFileType(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull();
  });

  it("does not trust a spoofed extension or declared MIME", () => {
    expect(detectAssetFileType(ascii("<html>hi</html>"))).toBeNull();
    expect(declaredMimeFromFilename("photo.bin", "text/html")).toBe("text/html");
    expect(declaredMimeFromFilename("photo.png", "text/html")).toBe("image/png");
    expect(declaredMimeFromFilename("holiday.HEIC", "application/octet-stream")).toBe("image/heic");
    expect(declaredMimeFromFilename("drawing.svg", "image/svg+xml")).toBe("image/svg+xml");
  });

  it("enforces configured photo and SVG limits", () => {
    expect(
      validateAssetUpload(
        { filename: "photo.jpg", mimeType: "image/jpeg", sizeBytes: limits.maxPhotoBytes + 1 },
        limits,
      ),
    ).toMatch(/50 MB or smaller/);
    expect(
      validateAssetUpload(
        { filename: "icon.svg", mimeType: "image/svg+xml", sizeBytes: limits.maxSvgBytes + 1 },
        limits,
      ),
    ).toMatch(/2 MB or smaller/);
    expect(
      validateAssetUpload(
        { filename: "photo.jpg", mimeType: "image/jpeg", sizeBytes: limits.maxPhotoBytes },
        limits,
      ),
    ).toBeNull();
    expect(
      validateAssetUpload({ filename: "photo.bmp", mimeType: "image/bmp", sizeBytes: 10 }, limits),
    ).toMatch(/isn't supported/);
    expect(
      validateAssetUpload({ filename: "photo.png", mimeType: "image/png", sizeBytes: 0 }, limits),
    ).toMatch(/empty/);
  });

  it("round-trips MIME extensions and covers accepted types", () => {
    for (const mime of acceptedAssetMimeTypes) {
      expect(extensionForAssetMime(mime)).not.toBe("bin");
    }
    expect(extensionForAssetMime("image/heif")).toBe("heic");
    expect(extensionForAssetMime("image/gif")).toBe("bin");
  });
});
