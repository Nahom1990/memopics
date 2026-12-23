import type { ProductConfig } from "@photobook/projects";

import {
  createStarterDocument,
  documentSchema,
  photoElement,
  textElement,
  type DocumentElement,
  type PhotoBookDocument,
} from "./index";

export const adaptationSampleConfig: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 4,
};

const samplePhotos = [
  { id: "p1", width: 1600, height: 1200, dpi: 300 },
  { id: "p2", width: 1200, height: 1600, dpi: 300 },
  { id: "p3", width: 1600, height: 1200, dpi: 300 },
  { id: "p4", width: 1200, height: 1600, dpi: 300 },
];

function assignStableIds(elements: DocumentElement[], prefix: string): void {
  const counts = new Map<string, number>();
  for (const element of elements) {
    const count = counts.get(element.type) ?? 0;
    counts.set(element.type, count + 1);
    element.id = `${prefix}-${element.type}-${count}`;
  }
}

/** Deterministic sample used by adaptation golden tests and the contact sheet. */
export function adaptationSampleDocument(): PhotoBookDocument {
  const document = createStarterDocument({
    projectId: "adapt-test",
    title: "Adaptation story",
    config: adaptationSampleConfig,
    photos: samplePhotos,
    now: "2026-12-18T00:00:00.000Z",
  });
  document.id = "document-adaptation-sample";
  document.cover.id = "cover";
  document.cover.pages.forEach((page, index) => {
    page.id = `cover-page-${index}`;
  });
  assignStableIds(document.cover.elements, "cover");
  document.spreads.forEach((spread, index) => {
    spread.id = `spread-${index + 1}`;
    spread.pages.forEach((page, pageIndex) => {
      page.id = `spread-${index + 1}-page-${pageIndex}`;
    });
    assignStableIds(spread.elements, `spread-${index + 1}`);
  });

  const first = document.spreads[0]!;
  first.elements = [
    photoElement({
      id: "photo-left",
      photoId: "p1",
      x: 5,
      y: 5,
      w: 160,
      h: 120,
      z: 0,
    }),
    photoElement({
      id: "photo-right",
      photoId: "p2",
      x: 215,
      y: 5,
      w: 180,
      h: 120,
      z: 1,
    }),
    textElement({
      id: "caption",
      content: "A stable caption",
      x: 20,
      y: 170,
      w: 110,
      h: 20,
      z: 2,
      style: { fontSizePt: 12, letterSpacingPt: 0.5 },
    }),
  ];
  document.assets.p1!.faceBoxes = [{ x: 0.04, y: 0.35, w: 0.18, h: 0.28 }];
  document.assets.p2!.faceBoxes = [{ x: 0.42, y: 0.25, w: 0.16, h: 0.24 }];
  return documentSchema.parse(document) as PhotoBookDocument;
}
