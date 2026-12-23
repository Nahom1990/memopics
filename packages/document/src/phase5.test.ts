import { describe, expect, it } from "vitest";

import {
  CURRENT_DOCUMENT_VERSION,
  DocumentHistory,
  accentContrastGuidance,
  applyCommand,
  clampAdjustments,
  createStarterDocument,
  documentSchema,
  migrateDocument,
  normaliseDocument,
  resolveAccent,
  resolveBackgroundColour,
  type PhotoBookDocument,
} from "./index";
import { documentV0Fixture, documentV1Fixture } from "./fixtures";
import type { ProductConfig } from "@photobook/projects";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

function starter(): PhotoBookDocument {
  return createStarterDocument({
    projectId: "project-phase5",
    title: "A title",
    config,
    photos: Array.from({ length: 12 }, (_, index) => ({
      id: `photo-${index}`,
      width: 2400,
      height: 1600,
    })),
    now: "2026-12-05T00:00:00.000Z",
  });
}

describe("Phase 5 document schema", () => {
  it("migrates v0 and v1 fixtures to version 3 with Phase 5 defaults", () => {
    expect(CURRENT_DOCUMENT_VERSION).toBe(4);
    for (const fixture of [documentV0Fixture, documentV1Fixture]) {
      const migrated = migrateDocument(fixture);
      expect(migrated.schemaVersion).toBe(CURRENT_DOCUMENT_VERSION);
      expect(migrated.milestones).toEqual([]);
      expect(migrated.cover.coverBackgrounds?.target).toBe("whole");
      const frame = [migrated.cover, ...migrated.spreads]
        .flatMap((spread) => spread.elements)
        .find((element) => element.type === "photo-frame");
      expect(frame?.type).toBe("photo-frame");
      if (frame?.type === "photo-frame") {
        expect(frame.crop.straighten).toBe(0);
        expect(frame.crop.flipX).toBe(false);
        expect(frame.adjustments.presetId).toBeNull();
        expect(frame.accentSlot).toBeNull();
      }
      for (const asset of Object.values(migrated.assets)) {
        expect(asset.faceBoxes === null || Array.isArray(asset.faceBoxes)).toBe(true);
      }
    }
  });

  it("normalises crafted values at the trust boundary", () => {
    const input = structuredClone(starter()) as unknown as Record<string, unknown>;
    const spreads = input.spreads as Array<Record<string, unknown>>;
    const elements = spreads[0]!.elements as Array<Record<string, unknown>>;
    const frame = elements.find((element) => element.type === "photo-frame")!;
    frame.adjustments = { brightness: 12, contrast: -12, sharpness: 99 };
    frame.crop = { x: 5, y: -5, w: 2, h: 0, zoom: 0.01, straighten: 90 };
    const normalised = normaliseDocument(input);
    const parsed = documentSchema.parse(normalised);
    const normalisedElements = parsed.spreads[0]!.elements as Array<
      (typeof parsed.spreads)[0]["elements"][number]
    >;
    const checked = normalisedElements.find((element) => element.type === "photo-frame");
    expect(checked?.type).toBe("photo-frame");
    if (checked?.type === "photo-frame") {
      expect(checked.adjustments.brightness).toBe(1);
      expect(checked.adjustments.contrast).toBe(-1);
      expect(checked.adjustments.sharpness).toBe(1);
      expect(checked.crop.zoom).toBe(1);
      expect(checked.crop.straighten).toBe(15);
      expect(checked.crop.w).toBeLessThanOrEqual(1);
      expect(checked.crop.h).toBeGreaterThan(0);
    }
  });

  it("ships neutral adjustments and milestones on created documents", () => {
    const document = starter();
    expect(document.milestones).toEqual([]);
    const frame = document.cover.elements.find((element) => element.type === "photo-frame");
    if (frame?.type === "photo-frame") {
      expect(frame.adjustments.presetId).toBeNull();
      expect(frame.crop.straighten).toBe(0);
    }
  });
});

describe("Phase 5 commands", () => {
  it("changes accent colours in one undoable command", () => {
    const document = starter();
    const result = applyCommand(document, {
      type: "set-accent-colors",
      accentColors: ["#112233", "#445566", "#778899"],
    });
    expect(result.document.theme.accentColors).toEqual(["#112233", "#445566", "#778899"]);
    expect(result.patches.length).toBeGreaterThan(0);
    expect(() =>
      applyCommand(document, { type: "set-accent-colors", accentColors: ["#bad"] }),
    ).toThrow();
  });

  it("binds elements to theme accent tokens", () => {
    const document = starter();
    const element = document.cover.elements[0]!;
    const bound = applyCommand(document, {
      type: "set-element-accent",
      elementIds: [element.id],
      slot: 2,
    }).document;
    const updated = bound.cover.elements.find((entry) => entry.id === element.id)!;
    expect(updated.accentSlot).toBe(2);
    expect(resolveAccent(bound, updated.accentSlot, "#000000")).toBe(bound.theme.accentColors[2]);
  });

  it("resolves opted-in backgrounds through the accent tokens", () => {
    const document = starter();
    const background = {
      type: "color" as const,
      color: "#ffffff",
      opacity: 1,
      accentSlot: 1,
    };
    expect(resolveBackgroundColour(document, background)).toBe(document.theme.accentColors[1]);
    expect(resolveBackgroundColour(document, { type: "none" })).toBeNull();
  });

  it("gives plain-language contrast guidance", () => {
    expect(accentContrastGuidance("#111827").message).toBe("good");
    expect(accentContrastGuidance("#777777").message).not.toBe("good");
    expect(accentContrastGuidance("#ffffff").onDark).toBeGreaterThan(15);
  });
});

describe("Phase 5 history milestones", () => {
  it("names a milestone that persists with the document and survives undo/redo", () => {
    const document = starter();
    const history = new DocumentHistory(document);
    history.execute({
      type: "set-accent-colors",
      accentColors: ["#101010", "#202020"],
    });
    const result = history.nameMilestone("Before the cover change");
    expect(result.entry?.label).toBe("Name milestone");
    expect(result.document.milestones).toHaveLength(1);
    expect(result.document.milestones[0]?.label).toBe("Before the cover change");
    const items = history.items();
    expect(items.at(-1)?.milestone).toBe("Before the cover change");
    expect(history.milestones()).toHaveLength(1);

    history.undo();
    expect(history.document.milestones).toHaveLength(0);
    history.redo();
    expect(history.document.milestones).toHaveLength(1);
    expect(migrateDocument(history.document).milestones).toHaveLength(1);
  });

  it("lets users remove a milestone", () => {
    const history = new DocumentHistory(starter());
    history.nameMilestone("Milestone one");
    const milestoneId = history.document.milestones[0]!.id;
    history.removeMilestone(milestoneId);
    expect(history.document.milestones).toHaveLength(0);
  });

  it("applies photo adjustments and crop through undoable commands", () => {
    const history = new DocumentHistory(starter());
    const frame = history.document.cover.elements.find((element) => element.type === "photo-frame");
    if (!frame || frame.type !== "photo-frame") throw new Error("No cover frame");

    const adjusted = history.execute({
      type: "set-adjustments",
      elementIds: [frame.id],
      adjustments: { brightness: 4, presetId: "warm-film" },
    });
    const adjustedFrame = adjusted.document.cover.elements.find(
      (element) => element.id === frame.id,
    );
    if (!adjustedFrame || adjustedFrame.type !== "photo-frame") throw new Error("Frame missing");
    expect(adjustedFrame.adjustments.brightness).toBe(1);
    expect(adjustedFrame.adjustments.presetId).toBe("warm-film");

    const cropped = history.execute({
      type: "set-crop",
      elementIds: [frame.id],
      crop: { straighten: 99, zoom: 0 },
    });
    const croppedFrame = cropped.document.cover.elements.find((element) => element.id === frame.id);
    if (!croppedFrame || croppedFrame.type !== "photo-frame") throw new Error("Frame missing");
    expect(croppedFrame.crop.straighten).toBe(15);
    expect(croppedFrame.crop.zoom).toBe(1);
    expect(history.undoLabel).toBe("Crop photos");
    history.undo();
    expect(
      (
        history.document.cover.elements.find((element) => element.id === frame.id) as {
          crop: { straighten: number };
        }
      ).crop.straighten,
    ).toBe(0);
  });

  it("keeps adjustment commands clamped inside history", () => {
    const history = new DocumentHistory(starter());
    const frame = history.document.cover.elements.find((element) => element.type === "photo-frame");
    if (!frame || frame.type !== "photo-frame") throw new Error("No cover frame");
    const result = history.execute({
      type: "update-photo",
      elementId: frame.id,
      adjustments: clampAdjustments({ brightness: 3, contrast: -2 }),
      crop: { zoom: 99, straighten: -99 },
    });
    const updated = result.document.cover.elements.find((element) => element.id === frame.id);
    if (!updated || updated.type !== "photo-frame") throw new Error("Frame missing");
    expect(updated.adjustments.brightness).toBe(1);
    expect(updated.crop.zoom).toBe(8);
    expect(updated.crop.straighten).toBe(-15);
    expect(history.undoLabel).toBe("Edit photo");
  });
});
