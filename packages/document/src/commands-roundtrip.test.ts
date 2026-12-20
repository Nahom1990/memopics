import { describe, expect, it } from "vitest";

import {
  applyCommand,
  blankSpreadFor,
  commandLabels,
  createTemplateDocument,
  defaultThemes,
  DocumentHistory,
  documentSchema,
  photoElement,
  qrCodeElement,
  shapeElement,
  stickerElement,
  textElement,
  type DocumentCommand,
  type PhotoBookDocument,
} from "./index";

const config = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
} as const;

/**
 * A template-shaped document that contains every element type and the
 * template-only fields exercised by the command surface.
 */
function commandFixture(): PhotoBookDocument {
  let document = createTemplateDocument({
    templateId: "018f0000-0000-7000-8000-000000000099",
    name: "Command round-trip",
    config,
    now: "2026-12-14T00:00:00.000Z",
  });
  const spread = document.spreads[0]!;
  const extras = [
    shapeElement("rectangle", { id: "round4-shape", x: 20, y: 20, w: 60, h: 40, z: 0 }),
    stickerElement("sticker-star", { id: "round4-sticker", x: 90, y: 20 }),
    qrCodeElement("https://example.com/one", { id: "round4-qr", x: 140, y: 20 }),
    photoElement({
      id: "round4-photo-a",
      photoId: "round4-asset-a",
      templateSlot: "photo",
      templateSlotLabel: "Round 4 photo",
      x: 20,
      y: 80,
      w: 80,
      h: 80,
    }),
    photoElement({
      id: "round4-photo-b",
      photoId: "round4-asset-b",
      x: 120,
      y: 80,
      w: 80,
      h: 80,
    }),
    textElement({ id: "round4-text", content: "Round 4 text", x: 20, y: 170 }),
  ];
  for (const element of extras) {
    document = applyCommand(document, {
      type: "add-element",
      spreadId: spread.id,
      element,
    }).document;
  }
  return applyCommand(document, {
    type: "add-milestone",
    milestone: {
      id: "round4-base-milestone",
      label: "Start",
      step: 0,
      at: "2026-12-14T00:00:00.000Z",
    },
  }).document;
}

function commands(document: PhotoBookDocument): DocumentCommand[] {
  const cover = document.cover;
  const first = document.spreads[0]!;
  const last = document.spreads.at(-1)!;
  const theme = defaultThemes[1]!;
  return [
    {
      type: "add-element",
      spreadId: first.id,
      element: textElement({ id: "round4-added-text", content: "Added" }),
    },
    {
      type: "add-elements",
      spreadId: last.id,
      elements: [
        shapeElement("ellipse", { id: "round4-added-a" }),
        shapeElement("line", { id: "round4-added-b" }),
      ],
    },
    { type: "move-elements", elementIds: ["round4-shape"], dxMm: 4, dyMm: -2 },
    {
      type: "set-element-rect",
      elementId: "round4-shape",
      x: 30,
      y: 40,
      w: 70,
      h: 50,
      rotation: 8,
    },
    { type: "rotate-element", elementId: "round4-shape", rotation: 12 },
    {
      type: "set-text-reading-direction",
      elementId: "round4-text",
      direction: "top-to-bottom",
    },
    { type: "show-full-photo", elementId: "round4-photo-a" },
    {
      type: "set-elements-rect",
      elements: [
        {
          elementId: "round4-shape",
          x: 25,
          y: 35,
          w: 65,
          h: 45,
          rotation: 4,
          fontSizePt: 16,
        },
        { elementId: "round4-text", x: 30, y: 165, w: 80, h: 26, rotation: 0 },
      ],
    },
    { type: "set-element-locked", elementIds: ["round4-shape"], locked: true },
    {
      type: "set-element-resize-constraints",
      elementIds: ["round4-shape"],
      constraints: { anchor: "start", preserveAspectRatio: true, minWidthMm: 20 },
    },
    {
      type: "set-template-slot",
      elementIds: ["round4-photo-a"],
      slot: "photo",
      label: "Updated slot",
      photo: { orientation: "landscape", role: "hero", priority: 10 },
    },
    { type: "set-customer-editable", elementIds: ["round4-sticker"], customerEditable: false },
    {
      type: "set-spread-template",
      spreadId: first.id,
      patch: { templateType: "custom", repeatable: true, minRepeats: 1 },
    },
    { type: "reorder-elements", elementIds: ["round4-shape"], direction: "front" },
    { type: "remove-elements", elementIds: ["round4-shape"] },
    {
      type: "duplicate-elements",
      elementIds: ["round4-sticker"],
      newIds: { "round4-sticker": "round4-sticker-copy" },
    },
    {
      type: "set-spread-background",
      spreadId: cover.id,
      target: "spine",
      background: { type: "color", color: "#334455", opacity: 1 },
    },
    { type: "set-spread-locked", spreadId: first.id, locked: true },
    {
      type: "add-spread",
      spread: blankSpreadFor(document, first.id),
      afterSpreadId: first.id,
    },
    {
      type: "duplicate-spread",
      spreadId: first.id,
      newSpreadId: "round4-copy-spread",
      newPageIds: first.pages.map((_, index) => `round4-copy-page-${index}`),
      newElementIds: Object.fromEntries(
        first.elements.map((element) => [element.id, `${element.id}-copy`]),
      ),
    },
    { type: "remove-spread", spreadId: last.id },
    { type: "move-spread", spreadId: last.id, toIndex: 0 },
    {
      type: "set-product",
      product: { ...document.product, binding: "layflat" },
    },
    { type: "set-cover-spine", widthMm: 12 },
    {
      type: "update-text",
      elementId: "round4-text",
      content: "Updated text",
      style: { fontSizePt: 18, color: "#123456" },
      h: 30,
    },
    {
      type: "update-text-style",
      elementIds: ["round4-text"],
      style: { italic: true, weight: 700 },
    },
    { type: "place-slot-sample", elementId: "round4-photo-a", assetId: "round4-sample" },
    {
      type: "update-photo",
      elementId: "round4-photo-a",
      photoId: "round4-asset-b",
      crop: { zoom: 1.2 },
      adjustments: { brightness: 0.1 },
      border: { widthMm: 2, color: "#ffffff" },
      shadow: true,
    },
    {
      type: "update-shape",
      elementId: "round4-shape",
      patch: { fill: "#abcdef", radiusMm: 4 },
    },
    {
      type: "update-sticker",
      elementId: "round4-sticker",
      patch: { tint: "#ffffff", opacity: 0.8 },
    },
    { type: "update-qr", elementId: "round4-qr", patch: { url: "https://example.com/two" } },
    { type: "set-element-opacity", elementIds: ["round4-sticker"], opacity: 0.5 },
    {
      type: "set-adjustments",
      elementIds: ["round4-photo-a"],
      adjustments: { brightness: 0.2, contrast: 0.1 },
    },
    { type: "set-crop", elementIds: ["round4-photo-a"], crop: { zoom: 1.4 } },
    {
      type: "swap-photo-ids",
      firstElementId: "round4-photo-a",
      secondElementId: "round4-photo-b",
    },
    { type: "detach-photo", photoId: "round4-asset-a" },
    {
      type: "replace-photo-frames",
      spreadId: first.id,
      removeElementIds: ["round4-photo-a"],
      elements: [
        photoElement({
          id: "round4-replacement",
          photoId: "round4-asset-c",
          x: 20,
          y: 80,
          w: 70,
          h: 70,
        }),
      ],
      layoutId: "round4-layout",
    },
    { type: "apply-theme", theme },
    { type: "set-accent-colors", accentColors: ["#111111", "#222222"] },
    { type: "set-element-accent", elementIds: ["round4-sticker"], slot: 0 },
    {
      type: "add-milestone",
      milestone: {
        id: "round4-new-milestone",
        label: "Round 4",
        step: 1,
        at: "2026-12-14T01:00:00.000Z",
      },
    },
    { type: "remove-milestone", milestoneId: "round4-base-milestone" },
    { type: "set-cover", cover: { ...cover, locked: true } },
  ];
}

describe("document command history", () => {
  it("round-trips every command through undo and redo", () => {
    const document = commandFixture();
    const scenario = commands(document);
    expect(new Set(scenario.map((command) => command.type))).toEqual(
      new Set(Object.keys(commandLabels)),
    );

    for (const command of scenario) {
      const history = new DocumentHistory(document);
      const before = history.document;
      const result = history.execute(command);
      expect(result.entry, command.type).not.toBeNull();
      const after = history.document;
      expect(documentSchema.parse(after), command.type).toEqual(after);
      expect(history.undoLabel, command.type).toBe(commandLabels[command.type]);

      expect(history.undo(), command.type).toBe(true);
      expect(history.document, command.type).toEqual(before);
      expect(history.redo(), command.type).toBe(true);
      expect(history.document, command.type).toEqual(after);
    }
  }, 30_000);
});
