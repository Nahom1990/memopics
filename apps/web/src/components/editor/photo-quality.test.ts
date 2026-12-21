import { describe, expect, it } from "vitest";

import { computePhotoQuality, dpiEntryForSize } from "./photo-quality";

const base = {
  dpiGood: 200,
  dpiCaution: 150,
  sizeLabel: "A4 portrait",
};

describe("computePhotoQuality", () => {
  it.each([
    {
      name: "outstanding resolution and sharpness",
      input: { ...base, dpi: 300, blurScore: 80 },
      level: "outstanding",
      reason: null,
    },
    {
      name: "good resolution",
      input: { ...base, dpi: 220, blurScore: 60 },
      level: "good",
      reason: null,
    },
    {
      name: "fair resolution",
      input: { ...base, dpi: 170, blurScore: 60 },
      level: "fair",
      reason: "resolution-caution",
    },
    {
      name: "low resolution",
      input: { ...base, dpi: 120, blurScore: 60 },
      level: "low",
      reason: "low-resolution",
    },
    {
      name: "blurry overrides good resolution",
      input: { ...base, dpi: 250, blurScore: 15 },
      level: "low",
      reason: "blurry",
    },
    {
      name: "slightly soft",
      input: { ...base, dpi: 250, blurScore: 35 },
      level: "fair",
      reason: "blurry",
    },
    {
      name: "near duplicate",
      input: { ...base, dpi: 250, blurScore: 60, warnings: [{ code: "near_duplicate" }] },
      level: "fair",
      reason: "near-duplicate",
    },
    {
      name: "low resolution warning without a current dpi entry",
      input: { ...base, blurScore: 60, warnings: [{ code: "low_resolution" }] },
      level: "low",
      reason: "low-resolution",
    },
    {
      name: "stale upload-size resolution warning is ignored when current dpi is good",
      input: { ...base, dpi: 250, blurScore: 60, warnings: [{ code: "low_resolution" }] },
      level: "good",
      reason: null,
    },
    {
      name: "too small warning",
      input: { ...base, dpi: 250, blurScore: 60, warnings: [{ code: "too_small" }] },
      level: "low",
      reason: "too-small",
    },
    {
      name: "low dpi warning without a dpi entry",
      input: { ...base, warnings: [{ code: "low_dpi" }] },
      level: "low",
      reason: "low-resolution",
    },
    {
      name: "unknown data stays good",
      input: { ...base },
      level: "good",
      reason: null,
    },
    {
      name: "red dpi status",
      input: { ...base, dpiStatus: "red" },
      level: "low",
      reason: "low-resolution",
    },
    {
      name: "amber dpi status",
      input: { ...base, dpiStatus: "amber" },
      level: "fair",
      reason: "resolution-caution",
    },
  ])("$name", ({ input, level, reason }) => {
    const result = computePhotoQuality(input);
    expect(result.level).toBe(level);
    expect(result.reason).toBe(reason);
    expect(result.sizeLabel).toBe("A4 portrait");
  });

  it("recomputes quality for a changed book size from its dpi entry", () => {
    const warnings = [{ code: "low_resolution" }];
    const small = computePhotoQuality({ ...base, dpi: 90, warnings, sizeLabel: "20 × 20 cm" });
    const large = computePhotoQuality({ ...base, dpi: 260, warnings, sizeLabel: "A4 portrait" });
    expect(small.level).toBe("low");
    expect(large.level).toBe("good");
  });

  it("keeps the current size label for the reason copy", () => {
    expect(computePhotoQuality({ ...base, dpi: 80, sizeLabel: "27 × 27 cm" }).sizeLabel).toBe(
      "27 × 27 cm",
    );
  });
});

describe("dpiEntryForSize", () => {
  it("reads both legacy and object entries", () => {
    expect(dpiEntryForSize({ a4: 180 }, "a4")).toEqual({ dpi: 180, status: null });
    expect(dpiEntryForSize({ a4: { dpi: 170, status: "caution" } }, "a4")).toEqual({
      dpi: 170,
      status: "caution",
    });
    expect(dpiEntryForSize({}, "a4")).toEqual({ dpi: null, status: null });
  });
});
