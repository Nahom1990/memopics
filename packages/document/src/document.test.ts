import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  DocumentHistory,
  applyCommand,
  applyPatches,
  createStarterDocument,
  documentJsonSchema,
  documentSchema,
  documentSizeBytes,
  migrateDocument,
  pagesPerSpread,
  photoElement,
  productFromConfig,
  shapeElement,
  textElement,
  validateDocument,
  type PhotoBookDocument,
} from "./index";
import { documentV0Fixture } from "./fixtures";
import type { ProductConfig } from "@photobook/projects";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

const photos = Array.from({ length: 40 }, (_, index) => ({
  id: `photo-${index}`,
  width: index % 2 === 0 ? 2400 : 1600,
  height: index % 2 === 0 ? 1600 : 2400,
  dpi: 300,
}));

function starter(): PhotoBookDocument {
  return createStarterDocument({
    projectId: "project-test",
    title: "Ethiopia, slowly",
    config,
    photos,
    now: "2026-12-04T00:00:00.000Z",
  });
}

function firstPhotoId(document: PhotoBookDocument): string {
  const element = document.spreads[0]!.elements.find((entry) => entry.type === "photo-frame");
  if (!element) throw new Error("Fixture has no photo element.");
  return element.id;
}

describe("document creation", () => {
  it.each([
    ["layflat", "20x20", 20],
    ["hardcover", "a4", 24],
    ["wireo", "a5", 20],
  ] as const)("creates valid %s %s documents", (binding, size, pageCount) => {
    const document = createStarterDocument({
      projectId: "project-test",
      title: "Test book",
      config: { size, binding, cover: binding === "wireo" ? "softcover" : "photo-wrap", pageCount },
      photos,
    });
    expect(validateDocument(document)).toEqual([]);
    expect(document.spreads).toHaveLength(Math.ceil(pageCount / pagesPerSpread(document)));
    expect(document.assets["photo-0"]).toBeDefined();
  });

  it("computes cover geometry and spine from the binding rules", () => {
    const document = starter();
    expect(pagesPerSpread(document)).toBe(2);
    expect(document.cover.spineWidthMm).toBeCloseTo(24 * 0.06);
    expect(document.cover.pages).toHaveLength(3);
    expect(document.cover.elements.some((entry) => entry.type === "text")).toBe(true);
  });
});

describe("commands and history", () => {
  it("moves, resizes, rotates, duplicates and undoes without mutating the original", () => {
    const document = starter();
    const id = firstPhotoId(document);
    const moved = applyCommand(document, {
      type: "move-elements",
      elementIds: [id],
      dxMm: 12,
      dyMm: -4,
    });
    const before = document.spreads[0]!.elements[0]!.x;
    expect(document.spreads[0]!.elements[0]!.x).toBe(before);
    const element = moved.document.spreads[0]!.elements.find((entry) => entry.id === id);
    expect(element?.x).toBeGreaterThan(before);

    const resized = applyCommand(moved.document, {
      type: "set-element-rect",
      elementId: id,
      x: 31,
      y: 22,
      w: 91,
      h: 77,
      rotation: 8,
    });
    const transformed = resized.document.spreads[0]!.elements.find((entry) => entry.id === id);
    expect(transformed).toMatchObject({ x: 31, y: 22, w: 91, h: 77, rotation: 8 });

    const restored = applyPatches(resized.document, resized.inversePatches);
    expect(restored).toEqual(moved.document);
    const restoredAgain = applyPatches(restored, moved.inversePatches);
    expect(restoredAgain).toEqual(document);
  });

  it("keeps at least 100 undo steps and replays them", () => {
    const history = new DocumentHistory(starter(), 150);
    const id = firstPhotoId(history.document);
    for (let index = 0; index < 120; index += 1) {
      history.execute({ type: "move-elements", elementIds: [id], dxMm: 1, dyMm: 0 });
    }
    expect(history.position).toBe(120);
    for (let index = 0; index < 120; index += 1) expect(history.undo()).toBe(true);
    expect(history.position).toBe(0);
    expect(history.canUndo).toBe(false);
    for (let index = 0; index < 120; index += 1) expect(history.redo()).toBe(true);
    expect(history.position).toBe(120);
    expect(history.canRedo).toBe(false);
  });

  it("exposes a history list and jumps to a point", () => {
    const history = new DocumentHistory(starter());
    const id = firstPhotoId(history.document);
    history.execute({ type: "move-elements", elementIds: [id], dxMm: 2, dyMm: 0 });
    history.execute({ type: "move-elements", elementIds: [id], dxMm: 2, dyMm: 0 });
    history.execute({ type: "rotate-element", elementId: id, rotation: 10 });
    expect(history.items().map((entry) => entry.label)).toEqual(["Move", "Move", "Rotate"]);
    history.jumpTo(1);
    expect(history.position).toBe(1);
    history.jumpTo(3);
    expect(history.position).toBe(3);
  });

  it("produces autosave deltas and clears them when saved", () => {
    const history = new DocumentHistory(starter());
    const id = firstPhotoId(history.document);
    history.execute({ type: "move-elements", elementIds: [id], dxMm: 3, dyMm: 0 });
    expect(history.autosavePatches().length).toBeGreaterThan(0);
    history.markSaved();
    expect(history.autosavePatches()).toEqual([]);
  });

  it("rejects commands that reference missing elements", () => {
    expect(() =>
      applyCommand(starter(), { type: "move-elements", elementIds: ["missing"], dxMm: 1, dyMm: 1 }),
    ).toThrow(/does not exist/);
  });

  it("sanitises text content", () => {
    const document = starter();
    const element = textElement({ content: "safe" });
    const added = applyCommand(document, {
      type: "add-element",
      spreadId: document.spreads[0]!.id,
      element,
    });
    const updated = applyCommand(added.document, {
      type: "update-text",
      elementId: element.id,
      content: "Hello\u0000 \u0007Ethiopia",
    });
    const found = updated.document.spreads[0]!.elements.find((entry) => entry.id === element.id);
    expect(found?.type).toBe("text");
    if (found?.type === "text") expect(found.content).toBe("Hello Ethiopia");
  });
});

describe("property tests", () => {
  it("round-trips arbitrary moves and rotations", () => {
    const document = starter();
    const id = firstPhotoId(document);
    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -720, max: 720, noNaN: true }),
        (dx, dy, rotation) => {
          const moved = applyCommand(document, {
            type: "move-elements",
            elementIds: [id],
            dxMm: dx,
            dyMm: dy,
          });
          const rotated = applyCommand(moved.document, {
            type: "rotate-element",
            elementId: id,
            rotation,
          });
          const undone = applyPatches(rotated.document, rotated.inversePatches);
          expect(undone).toEqual(moved.document);
          const fullyUndone = applyPatches(undone, moved.inversePatches);
          expect(fullyUndone).toEqual(document);
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe("validation", () => {
  it("reports missing photo references and broken spine values", () => {
    const document = starter();
    const broken: PhotoBookDocument = structuredClone(document);
    const element = broken.spreads[0]!.elements.find((entry) => entry.type === "photo-frame");
    if (element?.type === "photo-frame") element.photoId = "missing-photo";
    broken.cover.spineWidthMm = 99;
    const issues = validateDocument(broken);
    expect(issues.some((issue) => issue.code === "missing-photo")).toBe(true);
    expect(issues.some((issue) => issue.code === "spine-mismatch")).toBe(true);
  });

  it("accepts boundaries for all supported sizes", () => {
    for (const size of ["20x20", "8x10", "a5", "a4"] as const) {
      const product = productFromConfig({
        size,
        binding: "layflat",
        cover: "softcover",
        pageCount: 20,
      });
      expect(product.trimWidthMm).toBeGreaterThan(0);
      expect(product.safeMm).toBe(5);
    }
  });

  it("reports the serialised size for the 5 MB guard", () => {
    expect(documentSizeBytes(starter())).toBeLessThan(5_000_000);
  });
});

describe("migrations and schema", () => {
  it("migrates a v0 fixture into the current schema", () => {
    const migrated = migrateDocument(documentV0Fixture);
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.theme.id).toBe("minimal");
    expect(migrated.assets["photo-one"]).toBeDefined();
    expect(migrated.cover.spineWidthMm).toBeCloseTo(0.24);
    expect(documentSchema.safeParse(migrated).success).toBe(true);
  });

  it("rejects documents from the future", () => {
    expect(() => migrateDocument({ ...documentV0Fixture, schemaVersion: 99 })).toThrow(/newer/);
  });

  it("exports a JSON schema for the AI service", () => {
    const schema = documentJsonSchema();
    expect(schema).toHaveProperty("$schema");
    expect(JSON.stringify(schema)).toContain("photo-frame");
  });
});

describe("element factories", () => {
  it("creates shape and text elements with valid defaults", () => {
    const shape = shapeElement("ellipse");
    const text = textElement({ content: "ሰላም" });
    const element = photoElement({ photoId: "photo-0" });
    expect(shape.type).toBe("shape");
    expect(text.content).toBe("ሰላም");
    expect(element.photoId).toBe("photo-0");
  });
});
