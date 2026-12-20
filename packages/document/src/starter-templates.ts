import { coverWrapMm, getBinding, getProductRules } from "@photobook/projects";

import { createId, photoElement, textElement } from "./commands";
import { createSpread } from "./create";
import type {
  PhotoBookDocument,
  PhotoFrameElement,
  Spread,
  TemplatePhotoSlot,
  TextElement,
} from "./types";
import { documentSchema } from "./types";

export type StarterTemplateKind = "travel" | "baby" | "wedding";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PageRegion extends Rect {
  page: number;
}

function regionsFor(document: PhotoBookDocument, page: number): { safe: PageRegion; bleed: Rect } {
  const trim = document.product.trimWidthMm;
  const height = document.product.trimHeightMm;
  const safe = document.product.safeMm;
  const gutter = document.product.gutterMm / 2;
  const x = page * trim + safe + gutter;
  return {
    safe: {
      page,
      x,
      y: safe,
      w: Math.max(20, trim - safe * 2 - gutter),
      h: Math.max(20, height - safe * 2),
    },
    bleed: { x: page * trim, y: 0, w: trim, h: height },
  };
}

function addPhoto(
  spread: Spread,
  rect: Rect,
  label: string,
  options: {
    orientation?: TemplatePhotoSlot["orientation"];
    role?: TemplatePhotoSlot["role"];
    priority?: number;
    mayBeEmpty?: boolean;
  } = {},
): PhotoFrameElement {
  const frame = photoElement({
    id: createId("photo"),
    photoId: null,
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    z: spread.elements.length,
    templateSlot: "photo",
    templateSlotLabel: label,
    templatePhotoSlot: {
      orientation: options.orientation ?? "any",
      role: options.role ?? "standard",
      priority: options.priority ?? 0,
      mayBeEmpty: options.mayBeEmpty ?? false,
      samplePhotoId: null,
      sampleAssetId: null,
    },
  });
  spread.elements.push(frame);
  return frame;
}

function addText(
  spread: Spread,
  rect: Rect,
  content: string,
  label: string,
  style: {
    fontFamily?: string;
    fontSizePt?: number;
    weight?: number;
    color?: string;
    align?: TextElement["style"]["align"];
    textStyle?: TextElement["style"]["textStyle"];
    letterSpacingPt?: number;
    lineHeight?: number;
    verticalAlign?: TextElement["style"]["verticalAlign"];
  } = {},
  field: NonNullable<TextElement["templateTextSlot"]>["field"] = "custom",
): TextElement {
  const text = textElement({
    id: createId("text"),
    content,
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    z: spread.elements.length,
    style: {
      fontFamily: style.fontFamily ?? "Fraunces",
      fontSizePt: style.fontSizePt ?? 12,
      weight: style.weight ?? 500,
      color: style.color ?? "#2f2a27",
      ...(style.align ? { align: style.align } : {}),
      ...(style.textStyle ? { textStyle: style.textStyle } : {}),
      ...(style.letterSpacingPt !== undefined ? { letterSpacingPt: style.letterSpacingPt } : {}),
      ...(style.lineHeight !== undefined ? { lineHeight: style.lineHeight } : {}),
      ...(style.verticalAlign ? { verticalAlign: style.verticalAlign } : {}),
    },
    templateSlot: "text",
    templateSlotLabel: label,
    templateTextSlot: {
      prompt: label,
      maxChars: 160,
      field,
      autoFit: true,
    },
  });
  spread.elements.push(text);
  return text;
}

function decorateCover(document: PhotoBookDocument, kind: StarterTemplateKind): void {
  const palette =
    kind === "travel"
      ? { background: "#1f4d46", accent: "#e6c47a" }
      : kind === "baby"
        ? { background: "#dcaaa3", accent: "#fff4e8" }
        : { background: "#5a2f38", accent: "#f4dfc3" };
  document.cover.background = { type: "color", color: palette.background, opacity: 1 };
  document.theme.accentColors = [palette.accent, palette.background, "#fffaf4"];
  const frame = document.cover.elements.find(
    (element) => element.type === "photo-frame" && element.templateSlot === "photo",
  );
  if (frame) {
    frame.templatePhotoSlot = {
      orientation: "landscape",
      role: "hero",
      priority: 99,
      mayBeEmpty: false,
      samplePhotoId: null,
      sampleAssetId: null,
    };
    frame.h = Math.max(20, frame.h - (kind === "wedding" ? 30 : 20));
  }
  const title = document.cover.elements.find(
    (element): element is TextElement =>
      element.type === "text" && element.templateSlotLabel === "Cover title",
  );
  if (title) {
    title.style.color = palette.accent;
    if (kind === "baby") title.style.fontFamily = "Fraunces";
  }
  const year = document.cover.elements.find(
    (element): element is TextElement =>
      element.type === "text" && element.templateSlotLabel === "Cover year",
  );
  if (year) {
    year.content = "{{date_range}}";
    year.style.color = palette.accent;
    year.templateTextSlot = {
      prompt: "Date range",
      maxChars: 80,
      field: "date_range",
      autoFit: true,
    };
  }
  const front = title;
  if (front && kind !== "travel") {
    const subtitle = textElement({
      id: createId("text"),
      content: kind === "baby" ? "ፍቅር · ትውስታ · ቤተሰብ" : "ፍቅር · ቃል · አንድነት",
      x: front.x,
      y: front.y - 16,
      w: front.w,
      h: 12,
      z: 3,
      style: {
        fontFamily: "Noto Serif Ethiopic",
        fontSizePt: 8,
        weight: 500,
        color: palette.accent,
        letterSpacingPt: 1.4,
        textStyle: "caption",
      },
      locked: true,
      customerEditable: false,
    });
    document.cover.elements.push(subtitle);
  }
}

function makeSpread(document: PhotoBookDocument, type: Spread["templateType"]): Spread {
  const spread = createSpread(2);
  spread.templateType = type;
  spread.background = structuredClone(document.theme.background ?? spread.background);
  return spread;
}

function finishSpread(
  spread: Spread,
  options: { repeatable?: boolean; optional?: boolean } = {},
): void {
  spread.elements.forEach((element, index) => {
    element.z = index;
  });
  spread.repeatable = options.repeatable ?? false;
  spread.minRepeats = 0;
  spread.maxRepeats = (options.repeatable ?? false) ? 6 : 1;
  spread.optional = options.optional ?? false;
}

function travelSpreads(document: PhotoBookDocument): Spread[] {
  const spreads: Spread[] = [];
  {
    const spread = makeSpread(document, "title");
    spread.background = { type: "color", color: "#1f4d46", opacity: 1 };
    addText(
      spread,
      { ...regionsFor(document, 0).safe, h: 60, y: 34 },
      "{{title}}",
      "Book title",
      {
        fontFamily: "Fraunces",
        fontSizePt: 34,
        weight: 600,
        color: "#f7ead1",
        verticalAlign: "top",
      },
      "title",
    );
    addText(
      spread,
      { ...regionsFor(document, 0).safe, h: 16, y: 104 },
      "{{date_range}}",
      "Travel dates",
      { fontFamily: "Manrope", fontSizePt: 9, color: "#e6c47a", letterSpacingPt: 1.4 },
      "date_range",
    );
    addText(
      spread,
      { ...regionsFor(document, 0).safe, h: 20, y: 132 },
      "ጉዞ · ቦታ · ትውስታ",
      "Amharic subtitle",
      { fontFamily: "Noto Serif Ethiopic", fontSizePt: 11, color: "#e6c47a" },
    );
    addPhoto(spread, regionsFor(document, 1).safe, "Opening view", {
      role: "hero",
      orientation: "landscape",
      priority: 98,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "hero");
    addPhoto(spread, regionsFor(document, 0).bleed, "Journey hero", {
      role: "hero",
      orientation: "landscape",
      priority: 94,
    });
    const right = regionsFor(document, 1).safe;
    addText(
      spread,
      { x: right.x, y: right.y + 18, w: right.w, h: 48 },
      "The road that changed us",
      "Chapter title",
      { fontSizePt: 20, weight: 600, color: "#1f4d46", lineHeight: 1.1 },
    );
    addText(
      spread,
      { x: right.x, y: right.y + 74, w: right.w, h: 62 },
      "Write the place, the weather and the small thing you never want to forget.",
      "Chapter intro",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#4c5b57", lineHeight: 1.5 },
    );
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "grid");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    addPhoto(spread, { x: left.x, y: left.y, w: left.w, h: left.h * 0.58 }, "Arrival");
    addPhoto(spread, { x: right.x, y: right.y, w: right.w, h: right.h * 0.44 }, "Detail", {
      orientation: "portrait",
    });
    addPhoto(
      spread,
      { x: right.x, y: right.y + right.h * 0.48, w: right.w, h: right.h * 0.52 },
      "Street scene",
      { orientation: "portrait" },
    );
    addText(
      spread,
      { x: left.x, y: left.y + left.h * 0.62, w: left.w, h: left.h * 0.32 },
      "Day one, and already a story",
      "Caption",
      { fontSizePt: 15, weight: 600, color: "#1f4d46" },
    );
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "quote");
    spread.background = { type: "color", color: "#efe3c9", opacity: 1 };
    addText(
      spread,
      { ...regionsFor(document, 0).safe, y: 48, h: 80 },
      "We travel not to escape life, but so life does not escape us.",
      "Travel quote",
      {
        fontFamily: "Fraunces",
        fontSizePt: 22,
        weight: 500,
        color: "#224f48",
        lineHeight: 1.15,
      },
    );
    addPhoto(spread, regionsFor(document, 1).safe, "Quiet moment", {
      orientation: "landscape",
      priority: 36,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "grid");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    const gap = 4;
    const cellW = (left.w - gap) / 2;
    const cellH = (left.h - gap) / 2;
    addPhoto(spread, { x: left.x, y: left.y, w: cellW, h: cellH }, "Grid 1");
    addPhoto(spread, { x: left.x + cellW + gap, y: left.y, w: cellW, h: cellH }, "Grid 2");
    addPhoto(spread, { x: left.x, y: left.y + cellH + gap, w: cellW, h: cellH }, "Grid 3");
    addPhoto(
      spread,
      { x: left.x + cellW + gap, y: left.y + cellH + gap, w: cellW, h: cellH },
      "Grid 4",
    );
    addText(
      spread,
      { x: right.x, y: right.y + 24, w: right.w, h: 36 },
      "Small things, kept",
      "Grid title",
      { fontSizePt: 20, weight: 600, color: "#1f4d46" },
    );
    addText(
      spread,
      { x: right.x, y: right.y + 66, w: right.w, h: 56 },
      "Tickets, coffee cups, the view from the window.",
      "Grid caption",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#4c5b57", lineHeight: 1.5 },
    );
    addPhoto(spread, { x: right.x, y: right.y + 128, w: right.w, h: 44 }, "Detail photo", {
      orientation: "landscape",
      role: "detail",
    });
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "caption");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    addPhoto(spread, { ...left, h: left.h * 0.7 }, "Place portrait", {
      orientation: "portrait",
      priority: 70,
    });
    addText(
      spread,
      { x: left.x, y: left.y + left.h * 0.74, w: left.w, h: 28 },
      "{{place}}",
      "Place",
      { fontSizePt: 13, weight: 600, color: "#1f4d46" },
      "place",
    );
    addPhoto(spread, { x: right.x, y: right.y, w: right.w, h: right.h * 0.42 }, "Moment one");
    addPhoto(
      spread,
      { x: right.x, y: right.y + right.h * 0.46, w: right.w, h: right.h * 0.54 },
      "Moment two",
    );
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "closing");
    spread.background = { type: "color", color: "#1f4d46", opacity: 1 };
    const left = regionsFor(document, 0).safe;
    addText(spread, { ...left, y: 52, h: 56 }, "Until the next road", "Closing title", {
      fontSizePt: 24,
      weight: 600,
      color: "#f7ead1",
      lineHeight: 1.1,
    });
    addText(spread, { ...left, y: 116, h: 28 }, "መልካም ጉዞ", "Amharic closing", {
      fontFamily: "Noto Serif Ethiopic",
      fontSizePt: 12,
      color: "#e6c47a",
    });
    addPhoto(spread, regionsFor(document, 1).safe, "Last view", {
      orientation: "landscape",
      priority: 74,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  return spreads;
}

function babySpreads(document: PhotoBookDocument): Spread[] {
  const spreads: Spread[] = [];
  {
    const spread = makeSpread(document, "title");
    spread.background = { type: "color", color: "#f4e0d7", opacity: 1 };
    const left = regionsFor(document, 0).safe;
    addText(
      spread,
      { ...left, y: 40, h: 54 },
      "{{title}}",
      "Book title",
      { fontSizePt: 32, weight: 600, color: "#8c4f4a", lineHeight: 1.05 },
      "title",
    );
    addText(spread, { ...left, y: 106, h: 20 }, "ፍቅር · ትውስታ · ቤተሰብ", "Amharic subtitle", {
      fontFamily: "Noto Serif Ethiopic",
      fontSizePt: 11,
      color: "#b06a62",
    });
    addText(
      spread,
      { ...left, y: 138, h: 18 },
      "{{date_range}}",
      "First year dates",
      { fontFamily: "Manrope", fontSizePt: 9, color: "#8c4f4a", letterSpacingPt: 1.2 },
      "date_range",
    );
    addPhoto(spread, regionsFor(document, 1).safe, "First portrait", {
      orientation: "portrait",
      role: "hero",
      priority: 99,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "grid");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    const cellW = (left.w - 4) / 2;
    const cellH = (left.h - 4) / 2;
    ["Hello", "Tiny hands", "Nap", "First smile"].forEach((label, index) => {
      const x = left.x + (index % 2) * (cellW + 4);
      const y = left.y + Math.floor(index / 2) * (cellH + 4);
      addPhoto(spread, { x, y, w: cellW, h: cellH }, label);
    });
    addText(spread, { ...right, y: right.y + 24, h: 40 }, "The first days", "Month title", {
      fontSizePt: 21,
      weight: 600,
      color: "#8c4f4a",
    });
    addText(
      spread,
      { ...right, y: right.y + 70, h: 58 },
      "The weight of you in our arms, the sound of the first cry, the world getting bigger.",
      "Month note",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#6d5552", lineHeight: 1.5 },
    );
    addPhoto(spread, { ...right, y: right.y + 132, h: 42 }, "Month detail", {
      orientation: "landscape",
      role: "detail",
    });
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "hero");
    addPhoto(spread, regionsFor(document, 0).bleed, "Milestone hero", {
      role: "hero",
      orientation: "landscape",
      priority: 96,
    });
    const right = regionsFor(document, 1).safe;
    addText(
      spread,
      { ...right, y: right.y + 28, h: 40 },
      "A whole year of firsts",
      "Milestone title",
      { fontSizePt: 20, weight: 600, color: "#8c4f4a", lineHeight: 1.1 },
    );
    addText(
      spread,
      { ...right, y: right.y + 74, h: 70 },
      "First roll, first tooth, first step. The ordinary days that turned into a life.",
      "Milestone body",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#6d5552", lineHeight: 1.55 },
    );
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "caption");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    addPhoto(spread, { ...left, h: left.h * 0.68 }, "Portrait", {
      orientation: "portrait",
      priority: 65,
    });
    addText(
      spread,
      { x: left.x, y: left.y + left.h * 0.72, w: left.w, h: 26 },
      "Our favourite face",
      "Portrait caption",
      { fontSizePt: 13, weight: 600, color: "#8c4f4a" },
    );
    addPhoto(spread, { ...right, h: right.h * 0.48 }, "Bath time");
    addText(
      spread,
      { x: right.x, y: right.y + right.h * 0.52, w: right.w, h: right.h * 0.2 },
      "Notes for you",
      "Note label",
      { fontSizePt: 12, weight: 600, color: "#8c4f4a" },
    );
    addText(
      spread,
      { x: right.x, y: right.y + right.h * 0.66, w: right.w, h: right.h * 0.28 },
      "Write the small things you want to remember.",
      "Note body",
      { fontFamily: "Manrope", fontSizePt: 9, color: "#6d5552", lineHeight: 1.5 },
    );
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "closing");
    spread.background = { type: "color", color: "#e7c8be", opacity: 1 };
    const left = regionsFor(document, 0).safe;
    addText(spread, { ...left, y: 46, h: 54 }, "Always ours", "Closing title", {
      fontSizePt: 24,
      weight: 600,
      color: "#7a403c",
    });
    addText(spread, { ...left, y: 108, h: 30 }, "ለዘላለም ፍቅር", "Amharic closing", {
      fontFamily: "Noto Serif Ethiopic",
      fontSizePt: 12,
      color: "#8c4f4a",
    });
    addPhoto(spread, regionsFor(document, 1).safe, "Closing photo", {
      orientation: "landscape",
      priority: 72,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  return spreads;
}

function weddingSpreads(document: PhotoBookDocument): Spread[] {
  const spreads: Spread[] = [];
  {
    const spread = makeSpread(document, "title");
    spread.background = { type: "color", color: "#5a2f38", opacity: 1 };
    const left = regionsFor(document, 0).safe;
    addText(
      spread,
      { ...left, y: 50, h: 60 },
      "{{title}}",
      "Book title",
      { fontSizePt: 36, weight: 600, color: "#f4dfc3", lineHeight: 1.02 },
      "title",
    );
    addText(
      spread,
      { ...left, y: 118, h: 16 },
      "{{date_range}}",
      "Wedding date",
      { fontFamily: "Manrope", fontSizePt: 9, color: "#e8c9a2", letterSpacingPt: 1.6 },
      "date_range",
    );
    addText(spread, { ...left, y: 146, h: 18 }, "ፍቅር · ቃል · አንድነት", "Amharic subtitle", {
      fontFamily: "Noto Serif Ethiopic",
      fontSizePt: 10,
      color: "#e8c9a2",
    });
    addPhoto(spread, regionsFor(document, 1).safe, "Wedding portrait", {
      orientation: "portrait",
      role: "hero",
      priority: 99,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "hero");
    addPhoto(spread, regionsFor(document, 0).bleed, "Ceremony hero", {
      role: "hero",
      orientation: "landscape",
      priority: 97,
    });
    const right = regionsFor(document, 1).safe;
    addText(spread, { ...right, y: right.y + 30, h: 42 }, "The day we said yes", "Ceremony title", {
      fontSizePt: 20,
      weight: 600,
      color: "#5a2f38",
    });
    addText(
      spread,
      { ...right, y: right.y + 76, h: 76 },
      "Every promise, every laugh, every person who stood with us.",
      "Ceremony body",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#6b5558", lineHeight: 1.55 },
    );
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "grid");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    addPhoto(spread, { ...left, h: left.h * 0.62 }, "Getting ready");
    addPhoto(
      spread,
      { x: left.x, y: left.y + left.h * 0.66, w: left.w * 0.47, h: left.h * 0.34 },
      "Details",
      { orientation: "portrait", role: "detail" },
    );
    addPhoto(
      spread,
      { x: left.x + left.w * 0.51, y: left.y + left.h * 0.66, w: left.w * 0.49, h: left.h * 0.34 },
      "Rings",
      { orientation: "portrait", role: "detail" },
    );
    addPhoto(spread, { ...right, h: right.h * 0.46 }, "First look", {
      orientation: "landscape",
    });
    addText(
      spread,
      { x: right.x, y: right.y + right.h * 0.5, w: right.w, h: right.h * 0.44 },
      "Write what you remember most.",
      "Memory prompt",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#6b5558", lineHeight: 1.6 },
    );
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "grid");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    const gap = 4;
    const cellW = (left.w - gap) / 2;
    const cellH = (left.h - gap) / 2;
    addPhoto(spread, { x: left.x, y: left.y, w: cellW, h: cellH }, "Family 1");
    addPhoto(spread, { x: left.x + cellW + gap, y: left.y, w: cellW, h: cellH }, "Family 2");
    addPhoto(spread, { x: left.x, y: left.y + cellH + gap, w: cellW, h: cellH }, "Family 3");
    addPhoto(
      spread,
      { x: left.x + cellW + gap, y: left.y + cellH + gap, w: cellW, h: cellH },
      "Family 4",
    );
    addText(spread, { ...right, y: right.y + 20, h: 36 }, "Our people", "Family title", {
      fontSizePt: 21,
      weight: 600,
      color: "#5a2f38",
    });
    addText(
      spread,
      { ...right, y: right.y + 62, h: 80 },
      "The faces that made the day feel like home.",
      "Family body",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#6b5558", lineHeight: 1.6 },
    );
    addPhoto(spread, { ...right, y: right.y + 148, h: 28 }, "Group detail", {
      orientation: "landscape",
      role: "detail",
    });
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "quote");
    spread.background = { type: "color", color: "#f4e7d6", opacity: 1 };
    addText(
      spread,
      { ...regionsFor(document, 0).safe, y: 50, h: 84 },
      "I have found the one whom my soul loves.",
      "Vows quote",
      { fontSizePt: 24, weight: 500, color: "#5a2f38", lineHeight: 1.15 },
    );
    addPhoto(spread, regionsFor(document, 1).safe, "Vows detail", {
      orientation: "landscape",
      priority: 40,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "grid");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    addPhoto(spread, { ...left, h: left.h * 0.55 }, "Reception");
    addPhoto(
      spread,
      { x: left.x, y: left.y + left.h * 0.59, w: left.w, h: left.h * 0.41 },
      "Dancing",
    );
    addPhoto(spread, { ...right, h: right.h * 0.42 }, "Cake", {
      orientation: "landscape",
      role: "detail",
    });
    addPhoto(
      spread,
      { x: right.x, y: right.y + right.h * 0.46, w: right.w, h: right.h * 0.54 },
      "Last dance",
    );
    spreads.push(spread);
    finishSpread(spread, { repeatable: true, optional: true });
  }
  {
    const spread = makeSpread(document, "caption");
    const left = regionsFor(document, 0).safe;
    const right = regionsFor(document, 1).safe;
    addPhoto(spread, { ...left, h: left.h * 0.72 }, "Portrait", {
      orientation: "portrait",
      priority: 68,
    });
    addText(
      spread,
      { x: left.x, y: left.y + left.h * 0.76, w: left.w, h: 22 },
      "{{place}}",
      "Place",
      { fontSizePt: 13, weight: 600, color: "#5a2f38" },
      "place",
    );
    addText(spread, { ...right, y: right.y + 26, h: 44 }, "The little details", "Details title", {
      fontSizePt: 19,
      weight: 600,
      color: "#5a2f38",
    });
    addText(
      spread,
      { ...right, y: right.y + 74, h: 60 },
      "Flowers, invitations, the song that played when you walked in.",
      "Details body",
      { fontFamily: "Manrope", fontSizePt: 10, color: "#6b5558", lineHeight: 1.6 },
    );
    addPhoto(spread, { ...right, y: right.y + 140, h: 36 }, "Detail photo", {
      orientation: "landscape",
      role: "detail",
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  {
    const spread = makeSpread(document, "closing");
    spread.background = { type: "color", color: "#5a2f38", opacity: 1 };
    const left = regionsFor(document, 0).safe;
    addText(spread, { ...left, y: 56, h: 54 }, "Thank you", "Closing title", {
      fontSizePt: 26,
      weight: 600,
      color: "#f4dfc3",
    });
    addText(spread, { ...left, y: 116, h: 28 }, "አመሰግናለሁ", "Amharic closing", {
      fontFamily: "Noto Serif Ethiopic",
      fontSizePt: 12,
      color: "#e8c9a2",
    });
    addPhoto(spread, regionsFor(document, 1).safe, "Farewell", {
      orientation: "landscape",
      priority: 76,
    });
    spreads.push(spread);
    finishSpread(spread);
  }
  return spreads;
}

const starterNotes = [
  "Some places stay with you long after the road has turned home.",
  "The smallest moments become the stories we tell most often.",
  "Write the thing you never want to forget.",
  "A pause between chapters, kept open for another memory.",
  "The light changed, and for a second the whole day belonged to you.",
  "There is always room for one more photograph and one more line.",
];

function padStarterSpreads(document: PhotoBookDocument, spreads: Spread[]): void {
  const rules = getProductRules();
  const bindingLimit =
    document.product.bindingLimits?.[document.product.binding]?.minPages ??
    getBinding(document.product.binding, rules).minPages;
  let pages = spreads.reduce((total, spread) => total + spread.pages.length, 0);
  let noteIndex = 0;
  while (pages < bindingLimit) {
    const spread = makeSpread(document, "quote");
    const accent = document.theme.accentColors[0] ?? "#e6c47a";
    spread.background = { type: "color", color: "#f6f0e6", opacity: 1 };
    const left = regionsFor(document, 0).safe;
    addText(
      spread,
      { ...left, y: 48, h: 82 },
      starterNotes[noteIndex % starterNotes.length]!,
      "Memory note",
      {
        fontFamily: document.theme.fontPairing.display,
        fontSizePt: 20,
        weight: 500,
        color: document.theme.textStyles?.title?.color ?? "#2f2a27",
        lineHeight: 1.2,
      },
    );
    addText(
      spread,
      { x: left.x, y: left.y + 150, w: left.w, h: 12 },
      "A note from your story",
      "Memory note label",
      {
        fontFamily: document.theme.fontPairing.body,
        fontSizePt: 8,
        weight: 600,
        color: accent,
        letterSpacingPt: 1.2,
      },
    );
    finishSpread(spread, { optional: true });
    spreads.push(spread);
    pages += spread.pages.length;
    noteIndex += 1;
  }
}

/**
 * Replaces the generated starter layout with a polished, varied book for the
 * three launch collections. Photos remain empty slots; the fill engine places
 * customer photos later.
 */
export function composeStarterTemplate(
  source: PhotoBookDocument,
  kind: StarterTemplateKind,
): PhotoBookDocument {
  const document = structuredClone(source);
  document.spreads =
    kind === "travel"
      ? travelSpreads(document)
      : kind === "baby"
        ? babySpreads(document)
        : weddingSpreads(document);
  padStarterSpreads(document, document.spreads);
  document.product.pageCount = document.spreads.reduce(
    (total, spread) => total + spread.pages.length,
    0,
  );
  document.cover.spineWidthMm = coverWrapMm({
    size: document.product.size,
    binding: document.product.binding,
    pageCount: document.product.pageCount,
  }).spineMm;
  document.template = {
    ...(document.template ?? { id: "template", name: "Starter" }),
    minPages: document.product.pageCount,
    maxPages: document.product.pageCount + 16,
  };
  decorateCover(document, kind);
  return documentSchema.parse(document);
}
