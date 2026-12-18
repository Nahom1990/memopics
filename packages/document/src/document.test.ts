import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  CURRENT_DOCUMENT_VERSION,
  DocumentHistory,
  applyCommand,
  applyPatches,
  createStarterDocument,
  defaultThemes,
  documentJsonSchema,
  documentSchema,
  documentSizeBytes,
  migrateDocument,
  pagesPerSpread,
  photoElement,
  productFromConfig,
  qrCodeElement,
  shapeElement,
  stickerElement,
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
    expect(document.cover.spineWidthMm).toBeCloseTo(10);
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
    const base = history.document;
    const id = firstPhotoId(history.document);
    history.execute({ type: "move-elements", elementIds: [id], dxMm: 3, dyMm: 0 });
    const patches = history.autosavePatches();
    expect(patches.length).toBeGreaterThan(0);
    expect(patches.every((patch) => patch.path.length > 0)).toBe(true);
    expect(applyPatches(base, patches)).toEqual(history.document);
    history.markSaved();
    expect(history.autosavePatches()).toEqual([]);
  });

  it("rejects transform commands with invalid dimensions", () => {
    const document = starter();
    const id = firstPhotoId(document);
    for (const patch of [
      { x: 1, y: 1, w: 0, h: 10 },
      { x: 1, y: 1, w: -2, h: 10 },
      { x: Number.NaN, y: 1, w: 10, h: 10 },
      { x: 1, y: 1, w: 10, h: Number.POSITIVE_INFINITY },
    ]) {
      expect(() =>
        applyCommand(document, {
          type: "set-element-rect",
          elementId: id,
          rotation: 0,
          ...patch,
        }),
      ).toThrow(/finite positive|finite number/);
    }
  });

  it("rejects commands that reference missing elements", () => {
    expect(() =>
      applyCommand(starter(), { type: "move-elements", elementIds: ["missing"], dxMm: 1, dyMm: 1 }),
    ).toThrow(/does not exist/);
  });

  it("writes text font size and geometry in one transform command", () => {
    const document = starter();
    const element = textElement({ content: "Resize me", w: 80, h: 22 });
    const added = applyCommand(document, {
      type: "add-element",
      spreadId: document.spreads[0]!.id,
      element,
    });
    const resized = applyCommand(added.document, {
      type: "set-elements-rect",
      elements: [
        {
          elementId: element.id,
          x: 12,
          y: 16,
          w: 120,
          h: 33,
          rotation: 7,
          fontSizePt: 21,
        },
      ],
    });
    const found = resized.document.spreads[0]!.elements.find((entry) => entry.id === element.id);
    expect(found).toMatchObject({ x: 12, y: 16, w: 120, h: 33, rotation: 7 });
    expect(found?.type === "text" ? found.style.fontSizePt : null).toBe(21);
  });

  it("applies a text style to many boxes in one undoable command", () => {
    const document = starter();
    const first = textElement({ content: "One" });
    const second = textElement({ content: "Two" });
    const added = applyCommand(document, {
      type: "add-elements",
      spreadId: document.spreads[0]!.id,
      elements: [first, second],
    });
    const styled = applyCommand(added.document, {
      type: "update-text-style",
      elementIds: [first.id, second.id],
      style: { color: "#123456", align: "justify" },
    });
    for (const id of [first.id, second.id]) {
      const found = styled.document.spreads[0]!.elements.find((entry) => entry.id === id);
      expect(found?.type === "text" ? found.style : null).toMatchObject({
        color: "#123456",
        align: "justify",
      });
    }
    const undone = applyPatches(styled.document, styled.inversePatches);
    expect(undone).toEqual(added.document);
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

  it("rejects non-finite, zero and negative element geometry", () => {
    const document = starter();
    for (const patch of [
      { w: 0 },
      { h: -4 },
      { x: Number.NaN },
      { y: Number.POSITIVE_INFINITY },
      { w: Number.NEGATIVE_INFINITY },
    ]) {
      const broken = structuredClone(document);
      Object.assign(broken.spreads[0]!.elements[0]!, patch);
      expect(documentSchema.safeParse(broken).success).toBe(false);
    }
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
    expect(migrated.schemaVersion).toBe(CURRENT_DOCUMENT_VERSION);
    expect(migrated.theme.id).toBe("minimal");
    expect(migrated.assets["photo-one"]).toBeDefined();
    expect(migrated.cover.spineWidthMm).toBeCloseTo(10);
    expect(migrated.cover.coverBackgrounds?.target).toBe("whole");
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

describe("stage 4b document features", () => {
  it("applies whole-book themes and keeps the configured spine in sync", () => {
    const document = starter();
    const beforeSpine = document.cover.spineWidthMm;
    const withSpread = applyCommand(document, {
      type: "add-spread",
      spread: {
        ...document.spreads[0]!,
        id: "spread-added",
        pages: document.spreads[0]!.pages.map((page) => ({ ...page, id: `${page.id}-added` })),
      },
    }).document;
    expect(withSpread.product.pageCount).toBe((document.product.pageCount ?? 0) + 2);
    expect(withSpread.cover.spineWidthMm).toBe(beforeSpine);

    const theme = defaultThemes[1]!;
    const themed = applyCommand(withSpread, { type: "apply-theme", theme }).document;
    expect(themed.theme.id).toBe(theme.id);
    expect(themed.cover.background).toEqual(theme.background);
    const title = themed.cover.elements.find(
      (element) => element.type === "text" && element.style.textStyle === "title",
    );
    expect(title?.type).toBe("text");
    if (title?.type === "text") expect(title.style.fontFamily).toBe(theme.fontPairing.display);
  });

  it("adds stickers and QR codes, replaces photo frames and detaches photos", () => {
    const document = starter();
    const spreadId = document.spreads[0]!.id;
    const sticker = stickerElement("sticker-sun", { x: 10, y: 10, tint: "#b24f2d" });
    const qr = qrCodeElement("https://example.com", { x: 20, y: 20 });
    const added = applyCommand(
      applyCommand(document, { type: "add-element", spreadId, element: sticker }).document,
      { type: "add-element", spreadId, element: qr },
    ).document;
    const updated = applyCommand(added, {
      type: "update-sticker",
      elementId: sticker.id,
      patch: { tint: "#1d4ed8" },
    }).document;
    expect(updated.spreads[0]!.elements.find((entry) => entry.id === sticker.id)).toMatchObject({
      tint: "#1d4ed8",
    });
    expect(updated.spreads[0]!.elements.find((entry) => entry.id === qr.id)).toMatchObject({
      type: "qr-code",
      url: "https://example.com",
    });

    const frame = photoElement({ photoId: "photo-1" });
    const replaced = applyCommand(updated, {
      type: "replace-photo-frames",
      spreadId,
      removeElementIds: updated.spreads[0]!.elements.filter(
        (entry) => entry.type === "photo-frame",
      ).map((entry) => entry.id),
      elements: [frame],
      layoutId: "one-1",
    }).document;
    expect(replaced.spreads[0]!.layoutId).toBe("one-1");
    expect(
      replaced.spreads[0]!.elements.filter((entry) => entry.type === "photo-frame"),
    ).toHaveLength(1);

    const detached = applyCommand(replaced, { type: "detach-photo", photoId: "photo-1" }).document;
    expect(detached.assets["photo-1"]).toBeUndefined();
    expect(
      detached.spreads[0]!.elements.find(
        (entry) => entry.type === "photo-frame" && entry.photoId === "photo-1",
      ),
    ).toBeUndefined();
  });

  it("adopts a server revision without losing undo history", () => {
    const history = new DocumentHistory(starter());
    const id = firstPhotoId(history.document);
    history.execute({ type: "move-elements", elementIds: [id], dxMm: 2, dyMm: 0 });
    const saved = { ...history.document, revision: 4 };
    history.markSavedDocument(saved);
    expect(history.document.revision).toBe(4);
    expect(history.isDirty).toBe(false);
    expect(history.canUndo).toBe(true);
    expect(history.undo()).toBe(true);
    expect(history.document.revision).toBe(4);
  });
});

describe("end papers", () => {
  it("marks first and last pages non-editable for hardcover and layflat", () => {
    for (const binding of ["hardcover", "layflat"] as const) {
      const document = createStarterDocument({
        projectId: "project-test",
        title: "End papers",
        config: { ...config, binding, cover: binding === "layflat" ? "photo-wrap" : "linen" },
        photos,
        now: "2026-12-04T00:00:00.000Z",
      });
      expect(document.spreads[0]!.pages[0]!.endPaper).toBe(true);
      expect(document.spreads.at(-1)!.pages.at(-1)!.endPaper).toBe(true);
      expect(
        document.spreads.flatMap((spread) => spread.pages).filter((page) => page.endPaper),
      ).toHaveLength(2);
    }
  });

  it("keeps end papers at the outer edges when spreads are added, removed or reordered", () => {
    const document = starter();
    const first = document.spreads[0]!;
    const added = applyCommand(document, {
      type: "add-spread",
      spread: {
        ...first,
        id: "spread-end",
        pages: first.pages.map((page) => ({ ...page, id: `${page.id}-end`, endPaper: false })),
      },
      afterSpreadId: document.spreads.at(-1)!.id,
    }).document;
    expect(added.spreads.at(-1)!.pages.at(-1)!.endPaper).toBe(true);
    expect(added.spreads[0]!.pages[0]!.endPaper).toBe(true);
    const moved = applyCommand(added, {
      type: "move-spread",
      spreadId: added.spreads.at(-1)!.id,
      toIndex: 0,
    }).document;
    expect(moved.spreads[0]!.pages[0]!.endPaper).toBe(true);
    expect(moved.spreads.at(-1)!.pages.at(-1)!.endPaper).toBe(true);
  });

  it("does not add end papers to Wire-O books", () => {
    const document = createStarterDocument({
      projectId: "project-test",
      title: "Wire-O",
      config: { size: "a5", binding: "wireo", cover: "softcover", pageCount: 20 },
      photos,
      now: "2026-12-04T00:00:00.000Z",
    });
    expect(document.spreads.flatMap((spread) => spread.pages).some((page) => page.endPaper)).toBe(
      false,
    );
  });
});
