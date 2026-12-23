import { coverWrapMm, type ProductConfig } from "@photobook/projects";
import { describe, expect, it } from "vitest";

import {
  applyCommand,
  CURRENT_DOCUMENT_VERSION,
  coverGeometry,
  createStarterDocument,
  DocumentHistory,
  elementPlacement,
  migrateDocument,
  photoElement,
  preflight,
  rotatedElementBox,
  spreadClipRect,
  textElement,
  type PhotoBookDocument,
} from "./index";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "photo-wrap",
  pageCount: 24,
};

function starter(): PhotoBookDocument {
  return createStarterDocument({
    projectId: "round-4",
    title: "Round four",
    config,
    photos: [
      { id: "landscape", width: 3000, height: 2000, dpi: 300 },
      { id: "portrait", width: 2000, height: 3000, dpi: 300 },
    ],
    now: "2026-12-14T00:00:00.000Z",
  });
}

function addFrame(document: PhotoBookDocument, photoId: string, w = 90, h = 90) {
  const spread = document.spreads[0]!;
  const element = photoElement({ photoId, x: 20, y: 20, w, h });
  const next = applyCommand(document, {
    type: "add-element",
    spreadId: spread.id,
    element,
  }).document;
  return { document: next, element };
}

describe("Round 4 cover, photo and clipping commands", () => {
  it("shows a full landscape photo around the same centre and undoes exactly", () => {
    const { document, element } = addFrame(starter(), "landscape");
    const history = new DocumentHistory(document);
    const before = history.document;
    history.execute({ type: "show-full-photo", elementId: element.id });
    const frame = history.document.spreads[0]!.elements.find((entry) => entry.id === element.id)!;
    expect(frame.type).toBe("photo-frame");
    expect(frame.w).toBeCloseTo(90);
    expect(frame.h).toBeCloseTo(60);
    expect(frame.x + frame.w / 2).toBeCloseTo(20 + 45);
    expect(frame.y + frame.h / 2).toBeCloseTo(20 + 45);
    if (frame.type === "photo-frame") {
      expect(frame.crop.w).toBe(1);
      expect(frame.crop.h).toBe(1);
      expect(frame.crop.zoom).toBe(1);
    }
    expect(history.undoLabel).toBe("Show full photo");
    history.undo();
    expect(history.document).toEqual(before);
    history.redo();
    expect(history.document.spreads[0]!.elements.find((entry) => entry.id === element.id)).toEqual(
      frame,
    );
  });

  it("shows a full portrait photo with the same largest side", () => {
    const { document, element } = addFrame(starter(), "portrait");
    const next = applyCommand(document, { type: "show-full-photo", elementId: element.id });
    const frame = next.document.spreads[0]!.elements.find((entry) => entry.id === element.id)!;
    expect(frame.w).toBeCloseTo(60);
    expect(frame.h).toBeCloseTo(90);
  });

  it("keeps a text centre when switching spine reading direction", () => {
    const document = starter();
    const element = textElement({
      id: "direction",
      content: "ሰላም",
      x: 20,
      y: 30,
      w: 40,
      h: 10,
    });
    const added = applyCommand(document, {
      type: "add-element",
      spreadId: document.cover.id,
      element,
    }).document;
    const history = new DocumentHistory(added);
    history.execute({
      type: "set-text-reading-direction",
      elementId: element.id,
      direction: "top-to-bottom",
    });
    const rotated = history.document.cover.elements.find((entry) => entry.id === element.id)!;
    expect(rotated.rotation).toBe(90);
    const rotatedBox = rotatedElementBox(rotated);
    expect(rotatedBox.x + rotatedBox.width / 2).toBeCloseTo(40);
    expect(rotatedBox.y + rotatedBox.height / 2).toBeCloseTo(35);
    history.execute({
      type: "set-text-reading-direction",
      elementId: element.id,
      direction: "bottom-to-top",
    });
    const reverse = history.document.cover.elements.find((entry) => entry.id === element.id)!;
    expect(reverse.rotation).toBe(-90);
    const reverseBox = rotatedElementBox(reverse);
    expect(reverseBox.x + reverseBox.width / 2).toBeCloseTo(40);
    expect(reverseBox.y + reverseBox.height / 2).toBeCloseTo(35);
    history.undo();
    history.undo();
    expect(history.document).toEqual(added);
  });

  it("assigns rotated spine text to the spine page without a false trim error", () => {
    const document = starter();
    const geometry = coverGeometry(document);
    const thickness = Math.max(
      4,
      Math.min(geometry.spineRect.width - 1, geometry.spineRect.width * 0.55),
    );
    const length = geometry.spineRect.height - geometry.safeMm * 2 - 8;
    const element = textElement({
      id: "spine-text",
      content: "Round four",
      x: geometry.spineRect.x + geometry.spineRect.width / 2 + thickness / 2,
      y: geometry.spineRect.y + geometry.spineRect.height / 2 - length / 2,
      w: length,
      h: thickness,
      rotation: 90,
      style: { textStyle: "title" },
    });
    const next = applyCommand(document, {
      type: "add-element",
      spreadId: document.cover.id,
      element,
    }).document;
    const issues = preflight(next);
    expect(
      issues.some((issue) => issue.elementId === element.id && issue.code === "text-outside-trim"),
    ).toBe(false);
    expect(issues.some((issue) => issue.code === "spine-text-too-narrow")).toBe(false);
  });

  it("stores cover zone backgrounds separately from the whole wrap and undoes", () => {
    const document = starter();
    const history = new DocumentHistory(document);
    const whole = structuredClone(document.cover.background);
    history.execute({
      type: "set-spread-background",
      spreadId: document.cover.id,
      target: "spine",
      background: { type: "color", color: "#c2410c", opacity: 1 },
    });
    const spine = history.document.cover.coverBackgrounds;
    expect(spine?.target).toBe("spine");
    expect(spine?.spine).toEqual({ type: "color", color: "#c2410c", opacity: 1 });
    expect(history.document.cover.background).toEqual(whole);
    history.undo();
    expect(history.document).toEqual(document);
  });

  it("clips interiors at trim in preview and at bleed in the editor", () => {
    const document = starter();
    const spread = document.spreads[0]!;
    const preview = spreadClipRect(document, spread, "preview");
    const print = spreadClipRect(document, spread, "print");
    expect(preview.x).toBe(0);
    expect(print.x).toBeCloseTo(-document.product.bleedMm);
    expect(print.width).toBeCloseTo(preview.width + document.product.bleedMm * 2);
    const element = photoElement({ id: "edge", x: -10, y: 10, w: 20, h: 20 });
    const placement = elementPlacement(element, preview);
    expect(placement.placement).toBe("partly-outside");
    expect(placement.visibleFraction).toBeCloseTo(0.5);
    const outside = elementPlacement({ ...element, x: -100 }, preview);
    expect(outside.placement).toBe("completely-outside");
    expect(outside.visibleFraction).toBe(0);
  });

  it("clips a cover at the trim wrap and never at the spine", () => {
    const document = starter();
    const geometry = coverGeometry(document);
    const clip = spreadClipRect(document, document.cover, "preview");
    expect(clip.x).toBeCloseTo(geometry.backRect.x);
    expect(clip.width).toBeCloseTo(
      geometry.frontRect.x + geometry.frontRect.width - geometry.backRect.x,
    );
    const acrossSpine = photoElement({
      id: "across-spine",
      x: geometry.spineRect.x - 5,
      y: geometry.spineRect.y + 10,
      w: geometry.spineRect.width + 10,
      h: 20,
    });
    expect(elementPlacement(acrossSpine, clip).placement).toBe("inside");
  });

  it("reports partly and completely outside elements in pre-flight", () => {
    const document = starter();
    const spread = document.spreads[0]!;
    const partly = photoElement({ id: "partly", x: -5, y: 20, w: 20, h: 20 });
    const completely = photoElement({ id: "outside", x: -200, y: 20, w: 20, h: 20 });
    const next = applyCommand(
      applyCommand(document, {
        type: "add-element",
        spreadId: spread.id,
        element: partly,
      }).document,
      { type: "add-element", spreadId: spread.id, element: completely },
    ).document;
    const issues = preflight(next);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "element-partly-outside-page",
          severity: "info",
          elementId: "partly",
        }),
        expect.objectContaining({
          code: "element-completely-outside-page",
          severity: "warning",
          elementId: "outside",
        }),
      ]),
    );
  });

  it("migrates a two-page cover to a spine page without changing the back or whole background", () => {
    const document = starter();
    const oldCover = structuredClone(document.cover) as unknown as Record<string, unknown>;
    const oldSpine = 1.44;
    oldCover.spineWidthMm = oldSpine;
    oldCover.pages = document.cover.pages.filter((page) => page.label !== "Spine");
    const oldFrontX = 8 + document.product.bleedMm + document.product.trimWidthMm + oldSpine;
    oldCover.elements = [photoElement({ id: "old-front", x: oldFrontX + 12, y: 30, w: 40, h: 40 })];
    const oldBack = structuredClone(document.cover.background);
    const fixture = {
      ...structuredClone(document),
      schemaVersion: 2,
      cover: oldCover,
    };
    const migrated = migrateDocument(fixture);
    expect(migrated.schemaVersion).toBe(CURRENT_DOCUMENT_VERSION);
    expect(migrated.cover.pages).toHaveLength(3);
    expect(migrated.cover.pages[1]?.label).toBe("Spine");
    const newGeometry = coverGeometry(migrated);
    const shifted = migrated.cover.elements.find((entry) => entry.id === "old-front")!;
    expect(shifted.x).toBeCloseTo(oldFrontX + 12 + (newGeometry.spineRect.width - oldSpine));
    expect(migrated.cover.background).toEqual(oldBack);
    expect(migrated.cover.coverBackgrounds?.target).toBe("whole");
  });

  it("gives wire-o no spine and configured constants to other bindings", () => {
    expect(coverWrapMm({ ...config, binding: "wireo" }).spineMm).toBe(0);
    expect(coverWrapMm({ ...config, binding: "hardcover" }).spineMm).toBe(10);
    expect(coverWrapMm({ ...config, binding: "layflat" }).spineMm).toBe(10);
    expect(coverWrapMm({ ...config, binding: "wireo", pageCount: 120 }).spineMm).toBe(0);
  });
});
