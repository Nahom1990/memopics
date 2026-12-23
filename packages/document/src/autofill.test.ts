import { describe, expect, it } from "vitest";

import { autofillDocument, type AutofillPhoto } from "./autofill";
import { composeStarterTemplate } from "./starter-templates";
import { createTemplateDocument } from "./template";
import type { ProductConfig } from "@photobook/projects";
import type { PhotoBookDocument } from "./types";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 16,
};

function travelBook(): PhotoBookDocument {
  return composeStarterTemplate(
    createTemplateDocument({
      templateId: "template:travel",
      name: "Wanderlight",
      config,
      now: "2026-12-12T00:00:00.000Z",
    }),
    "travel",
  );
}

function photos(
  count: number,
  orientation: "portrait" | "landscape" = "landscape",
): AutofillPhoto[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `photo-${String(index).padStart(3, "0")}`,
    width: orientation === "portrait" ? 1600 : 3000,
    height: orientation === "portrait" ? 2400 : 2000,
    capturedAt: `2025-0${(index % 9) + 1}-12T10:00:00.000Z`,
    blurScore: 120 - index,
  }));
}

describe("deterministic auto-fill", () => {
  it("fills the cover and every photo slot in a polished starter template", () => {
    const source = travelBook();
    const result = autofillDocument(source, photos(20), {
      title: "Wanderlight",
      place: "Addis Ababa",
      now: "2026-12-12T00:00:00.000Z",
    });
    const frames = [result.document.cover, ...result.document.spreads].flatMap((spread) =>
      spread.elements.filter((element) => element.type === "photo-frame"),
    );
    expect(frames.length).toBeGreaterThan(8);
    expect(frames.every((frame) => frame.photoId)).toBe(true);
    expect(result.unusedPhotoIds.length).toBeGreaterThanOrEqual(0);
    expect(result.warnings.map((warning) => warning.code)).not.toContain("empty-required-slot");
    const text = [result.document.cover, ...result.document.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "text")
      .map((element) => (element.type === "text" ? element.content : ""))
      .join(" ");
    expect(text).toContain("Wanderlight");
    expect(text).toContain("Addis Ababa");
    expect(text).not.toContain("{{");
  });

  it("repeats repeatable spreads for large photo sets", () => {
    const source = travelBook();
    const before = source.spreads.length;
    const result = autofillDocument(source, photos(60), {
      title: "Wanderlight",
      now: "2026-12-12T00:00:00.000Z",
    });
    expect(result.duplicatedSpreads).toBeGreaterThan(0);
    expect(result.document.spreads.length).toBeGreaterThan(before);
    expect(result.document.spreads.reduce((total, spread) => total + spread.pages.length, 0)).toBe(
      result.document.product.pageCount,
    );
  });

  it("removes optional spreads when there are few photos", () => {
    const source = travelBook();
    const before = source.spreads.length;
    const result = autofillDocument(source, photos(4), {
      title: "Wanderlight",
      now: "2026-12-12T00:00:00.000Z",
    });
    expect(result.removedSpreads).toBeGreaterThan(0);
    expect(result.document.spreads.length).toBeLessThan(before);
    expect(result.warnings.map((warning) => warning.code)).toContain("duplicate-photo");
  });

  it("leaves photo slots empty in manual mode but still fills dynamic text", () => {
    const source = travelBook();
    const result = autofillDocument(source, photos(10), {
      title: "Wanderlight",
      mode: "manual",
      dateRange: "12 Jan 2026 – 20 Jan 2026",
      now: "2026-12-12T00:00:00.000Z",
    });
    const frames = [result.document.cover, ...result.document.spreads].flatMap((spread) =>
      spread.elements.filter((element) => element.type === "photo-frame"),
    );
    expect(frames.every((frame) => !frame.photoId)).toBe(true);
    expect(result.usedPhotoIds).toEqual([]);
    const text = [result.document.cover, ...result.document.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "text")
      .map((element) => (element.type === "text" ? element.content : ""))
      .join(" ");
    expect(text).toContain("12 Jan 2026");
  });

  it("prefers orientation-matched photos for a portrait hero slot", () => {
    const source = travelBook();
    const mixed = [
      ...photos(10, "landscape"),
      ...photos(10, "portrait").map((photo) => ({ ...photo, id: `${photo.id}-p` })),
    ];
    const result = autofillDocument(source, mixed, {
      title: "Portrait first",
      now: "2026-12-12T00:00:00.000Z",
    });
    const portrait = [...result.document.spreads]
      .flatMap((spread) => spread.elements)
      .find(
        (element) =>
          element.type === "photo-frame" && element.templatePhotoSlot?.orientation === "portrait",
      );
    expect(portrait?.type).toBe("photo-frame");
    if (portrait?.type === "photo-frame") {
      expect(portrait.photoId).toBeTruthy();
      const asset = result.document.assets[portrait.photoId ?? ""];
      expect(asset).toBeTruthy();
      expect((asset?.widthPx ?? 0) < (asset?.heightPx ?? 0)).toBe(true);
    }
  });
});
