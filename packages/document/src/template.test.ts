import { describe, expect, it } from "vitest";

import { applyCommand } from "./commands";
import {
  createTemplateDocument,
  fillTemplateDocument,
  prepareTemplatePreviewDocument,
  validateTemplateDocument,
} from "./template";
import { documentSchema } from "./types";

const config = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
} as const;

function templateDocument() {
  return createTemplateDocument({
    templateId: "018f0000-0000-7000-8000-000000000001",
    name: "Weekend stories",
    config,
    now: "2026-12-11T09:00:00.000Z",
  });
}

describe("template documents", () => {
  it("builds a valid document with explicit photo and text slots", () => {
    const document = templateDocument();
    const elements = [document.cover, ...document.spreads].flatMap((spread) => spread.elements);
    expect(document.projectId).toBe("template:018f0000-0000-7000-8000-000000000001");
    expect(document.product.pageCount).toBe(24);
    expect(elements.filter((element) => element.templateSlot === "photo").length).toBeGreaterThan(
      10,
    );
    expect(elements.filter((element) => element.templateSlot === "text").length).toBeGreaterThan(5);
    expect(
      elements.some((element) => element.type === "text" && element.content === "{{title}}"),
    ).toBe(true);
    expect(
      document.cover.elements.some(
        (element) =>
          element.type === "text" &&
          element.templateTextSlot?.field === "title" &&
          element.templateSlotLabel === "Spine title" &&
          element.rotation !== 0,
      ),
    ).toBe(true);
    expect(document.cover.coverBackgrounds).toBeUndefined();
    expect(documentSchema.parse(document)).toEqual(document);
  });

  it("fills photo slots deterministically and replaces text placeholders", () => {
    const template = templateDocument();
    const filled = fillTemplateDocument(template, {
      projectId: "project-1",
      title: "Lalibela weekend",
      config,
      now: "2026-12-11T10:00:00.000Z",
      templateVersion: 3,
      photos: [
        { id: "photo-b", width: 2000, height: 1500, createdAt: "2026-12-02T00:00:00.000Z" },
        { id: "photo-a", width: 1600, height: 1200, createdAt: "2026-12-01T00:00:00.000Z" },
      ],
    });

    expect(filled.projectId).toBe("project-1");
    expect(filled.template).toEqual({
      id: "018f0000-0000-7000-8000-000000000001",
      name: "Weekend stories",
      version: 3,
    });
    const frames = [filled.cover, ...filled.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "photo-frame");
    expect(new Set(frames.map((frame) => frame.photoId))).toEqual(new Set(["photo-a", "photo-b"]));
    expect(filled.assets["photo-a"]).toBeDefined();
    expect(filled.assets["photo-b"]).toBeDefined();

    const texts = [filled.cover, ...filled.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "text")
      .map((element) => element.content);
    expect(texts).toContain("Lalibela weekend");
    expect(texts).toContain("2026");
    expect(texts.some((text) => text.includes("{{title}}"))).toBe(false);
  });

  it("keeps authored spreads and sample photos in the published preview", () => {
    const template = templateDocument();
    const frame = template.cover.elements.find(
      (element) => element.type === "photo-frame" && element.templateSlot === "photo",
    );
    if (!frame || frame.type !== "photo-frame") throw new Error("Missing photo slot");
    frame.photoId = null;
    frame.templatePhotoSlot = {
      ...(frame.templatePhotoSlot ?? {
        orientation: "any",
        role: "standard",
        priority: 0,
        mayBeEmpty: true,
        samplePhotoId: null,
        sampleAssetId: null,
      }),
      sampleAssetId: "sample-asset",
      samplePhotoId: "sample-asset",
    };
    template.assets["sample-asset"] = {
      photoId: "sample-asset",
      originalKey: "",
      editKey: "",
      widthPx: 2000,
      heightPx: 1500,
      templateAssetId: "sample-asset",
    };
    const spreadCount = template.spreads.length;

    const preview = prepareTemplatePreviewDocument(template, {
      title: "Weekend stories",
      templateVersion: 4,
      now: "2026-12-11T10:00:00.000Z",
    });

    expect(preview.spreads).toHaveLength(spreadCount);
    expect(preview.template).toEqual({
      id: "018f0000-0000-7000-8000-000000000001",
      name: "Weekend stories",
      version: 4,
    });
    expect(preview.assets["sample-asset"]).toMatchObject({ templateAssetId: "sample-asset" });
    const previewFrame = preview.cover.elements.find((element) => element.id === frame.id);
    expect(previewFrame).toMatchObject({
      type: "photo-frame",
      photoId: "sample-asset",
      templatePhotoSlot: { sampleAssetId: "sample-asset", samplePhotoId: "sample-asset" },
    });
    const texts = [preview.cover, ...preview.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "text")
      .map((element) => element.content);
    expect(texts).toContain("Weekend stories");
    expect(texts).toContain("2026");
    expect(texts.some((text) => text.includes("{{title}}"))).toBe(false);
    expect(template.cover.elements.find((element) => element.id === frame.id)).toMatchObject({
      photoId: null,
    });
  });

  it("marks and clears slots with an undoable command", () => {
    const document = templateDocument();
    const frame = document.cover.elements.find((element) => element.type === "photo-frame")!;
    const marked = applyCommand(document, {
      type: "set-template-slot",
      elementIds: [frame.id],
      slot: "photo",
      label: "Lead photo",
    });
    const updated = marked.document.cover.elements.find((element) => element.id === frame.id);
    expect(updated?.templateSlot).toBe("photo");
    expect(updated?.templateSlotLabel).toBe("Lead photo");

    const cleared = applyCommand(marked.document, {
      type: "set-template-slot",
      elementIds: [frame.id],
      slot: null,
      label: null,
    });
    expect(
      cleared.document.cover.elements.find((element) => element.id === frame.id)?.templateSlot,
    ).toBeNull();
  });

  it("blocks publishing a template without photo slots", () => {
    const document = templateDocument();
    for (const spread of [document.cover, ...document.spreads]) {
      for (const element of spread.elements) {
        if (element.templateSlot === "photo") {
          element.templateSlot = null;
          element.templateSlotLabel = null;
        }
      }
    }
    const issues = validateTemplateDocument(documentSchema.parse(document));
    expect(
      issues.some((issue) => issue.code === "no-photo-slots" && issue.severity === "critical"),
    ).toBe(true);
  });
  it("never copies template sample assets into a customer project", () => {
    const template = templateDocument();
    const frame = template.cover.elements.find(
      (element) => element.type === "photo-frame" && element.templateSlot === "photo",
    );
    if (!frame || frame.type !== "photo-frame") throw new Error("Missing photo slot");
    frame.photoId = "sample-asset";
    frame.templatePhotoSlot = {
      ...(frame.templatePhotoSlot ?? {
        orientation: "any",
        role: "standard",
        priority: 0,
        mayBeEmpty: true,
        samplePhotoId: null,
        sampleAssetId: null,
      }),
      sampleAssetId: "sample-asset",
      samplePhotoId: "sample-asset",
    };
    template.assets["sample-asset"] = {
      photoId: "sample-asset",
      originalKey: "",
      editKey: "",
      widthPx: 2000,
      heightPx: 1500,
      templateAssetId: "sample-asset",
    };

    const filled = fillTemplateDocument(template, {
      projectId: "project-empty",
      title: "No photos yet",
      config,
      now: "2026-12-11T10:00:00.000Z",
      photos: [],
    });
    const frames = [filled.cover, ...filled.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "photo-frame");
    expect(frames.every((entry) => entry.photoId === null)).toBe(true);
    expect(
      frames.every(
        (entry) =>
          !entry.templatePhotoSlot?.sampleAssetId && !entry.templatePhotoSlot?.samplePhotoId,
      ),
    ).toBe(true);
    expect(filled.assets).toEqual({});
  });
});
