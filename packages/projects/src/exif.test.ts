import { describe, expect, it } from "vitest";

import { normaliseExif, publicExif } from "./exif";
import { detectImageType } from "./magic";

describe("EXIF", () => {
  it("normalises capture data and keeps GPS private", () => {
    const exif = normaliseExif({
      DateTimeOriginal: "2024-01-02T03:04:05.000Z",
      Orientation: 6,
      Make: "Luma",
      Model: "Test Camera",
      latitude: 9.03,
      longitude: 38.74,
    });
    expect(exif.capturedAt).toBe("2024-01-02T03:04:05.000Z");
    expect(exif.orientation).toBe(6);
    expect(exif.gps).toEqual({ latitude: 9.03, longitude: 38.74 });
    expect(publicExif(exif)).not.toHaveProperty("gps");
  });

  it("drops invalid GPS and malformed dates", () => {
    const exif = normaliseExif({ latitude: 200, longitude: 400, DateTimeOriginal: "not-a-date" });
    expect(exif.gps).toBeNull();
    expect(exif.capturedAt).toBeNull();
  });
});

describe("magic bytes", () => {
  it("detects accepted image types without trusting extensions", () => {
    expect(
      detectImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]))?.type,
    ).toBe("jpeg");
    expect(
      detectImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))
        ?.type,
    ).toBe("png");
    const webp = new TextEncoder().encode("RIFF0000WEBP");
    expect(detectImageType(webp)?.type).toBe("webp");
    const heic = new TextEncoder().encode("0000ftypheic");
    expect(detectImageType(heic)?.type).toBe("heic");
    expect(detectImageType(new TextEncoder().encode("not an image"))).toBeNull();
  });
});
