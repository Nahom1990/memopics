import { describe, expect, it } from "vitest";

import { retryDecision, planUploadParts, retryDelayMs, validateFileForUpload } from "./upload";

describe("multipart planning", () => {
  it("splits a file into fixed-size parts with a smaller final part", () => {
    const parts = planUploadParts(15, 6, 10);
    expect(parts).toEqual([
      { partNumber: 1, offset: 0, sizeBytes: 6 },
      { partNumber: 2, offset: 6, sizeBytes: 6 },
      { partNumber: 3, offset: 12, sizeBytes: 3 },
    ]);
  });

  it("rejects invalid sizes and too many parts", () => {
    expect(() => planUploadParts(0, 6)).toThrow();
    expect(() => planUploadParts(100, 6, 2)).toThrow(/part limit/);
  });
});

describe("retry/backoff", () => {
  it("grows exponentially and respects the cap", () => {
    const options = { attempts: 5, baseMs: 100, maxMs: 500, jitter: 0 };
    expect(retryDelayMs(0, options)).toBe(100);
    expect(retryDelayMs(1, options)).toBe(200);
    expect(retryDelayMs(2, options)).toBe(400);
    expect(retryDelayMs(4, options)).toBe(500);
  });

  it("adds bounded jitter and stops after the attempts limit", () => {
    const options = { attempts: 3, baseMs: 100, maxMs: 1000, jitter: 0.5 };
    expect(retryDelayMs(1, options, () => 1)).toBe(300);
    expect(retryDelayMs(1, options, () => 0)).toBe(100);
    expect(retryDecision(3, options)).toEqual({ retry: false, delayMs: 0 });
  });
});

describe("file validation", () => {
  it("accepts supported types and rejects unsupported or oversized files", () => {
    expect(
      validateFileForUpload({ sizeBytes: 1024, mimeType: "image/jpeg", currentPhotoCount: 0 }),
    ).toBeNull();
    expect(
      validateFileForUpload({ sizeBytes: 1024, mimeType: "application/pdf", currentPhotoCount: 0 }),
    ).toMatch(/isn't supported/);
    expect(
      validateFileForUpload({
        sizeBytes: 51 * 1024 * 1024,
        mimeType: "image/png",
        currentPhotoCount: 0,
      }),
    ).toMatch(/larger/);
    expect(
      validateFileForUpload({ sizeBytes: 1024, mimeType: "image/png", currentPhotoCount: 600 }),
    ).toMatch(/600/);
  });
});
