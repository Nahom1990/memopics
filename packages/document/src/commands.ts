import {
  applyPatches as immerApplyPatches,
  current,
  enablePatches,
  produceWithPatches,
  type Draft,
  type Patch,
} from "immer";

import { coverWrapMm, getBinding } from "@photobook/projects";

import { clampAdjustments } from "./adjustments";
import { rotatedElementBox } from "./clipping";
import { clampCrop } from "./crop";
import { normaliseDocument } from "./normalise";
import type {
  Asset,
  Background,
  Crop,
  DocumentElement,
  Milestone,
  PhotoAdjustments,
  PhotoBookDocument,
  PhotoFrameElement,
  Product,
  QrCodeElement,
  ResizeConstraints,
  ShapeElement,
  Spread,
  StickerElement,
  TextElement,
  TextStyle,
  Theme,
} from "./types";
import { documentSchema, resizeConstraintsSchema } from "./types";

enablePatches();

export type ZDirection = "front" | "back" | "forward" | "backward";
export type DocumentPatch = Patch;

export type DocumentCommand =
  | { type: "add-element"; spreadId: string; element: DocumentElement; asset?: Asset }
  | {
      type: "add-elements";
      spreadId: string;
      elements: DocumentElement[];
      assets?: Record<string, Asset>;
    }
  | { type: "move-elements"; elementIds: string[]; dxMm: number; dyMm: number }
  | {
      type: "set-element-rect";
      elementId: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotation?: number;
    }
  | { type: "rotate-element"; elementId: string; rotation: number }
  | {
      type: "set-text-reading-direction";
      elementId: string;
      direction: "horizontal" | "top-to-bottom" | "bottom-to-top";
    }
  | { type: "show-full-photo"; elementId: string }
  | {
      type: "set-elements-rect";
      elements: Array<{
        elementId: string;
        x: number;
        y: number;
        w: number;
        h: number;
        rotation: number;
        /** New font size for a text element, written in the same undo step. */
        fontSizePt?: number;
      }>;
    }
  | { type: "set-element-locked"; elementIds: string[]; locked: boolean }
  | {
      type: "set-element-resize-constraints";
      elementIds: string[];
      constraints: Partial<ResizeConstraints> | null;
    }
  | {
      type: "set-template-slot";
      elementIds: string[];
      slot: "photo" | "text" | null;
      label?: string | null;
      photo?: Partial<NonNullable<PhotoFrameElement["templatePhotoSlot"]>>;
      text?: Partial<NonNullable<TextElement["templateTextSlot"]>>;
    }
  | {
      type: "set-customer-editable";
      elementIds: string[];
      customerEditable: boolean;
    }
  | {
      type: "set-spread-template";
      spreadId: string;
      patch: Partial<
        Pick<Spread, "templateType" | "repeatable" | "minRepeats" | "maxRepeats" | "optional">
      >;
    }
  | { type: "reorder-elements"; elementIds: string[]; direction: ZDirection }
  | { type: "remove-elements"; elementIds: string[] }
  | {
      type: "duplicate-elements";
      elementIds: string[];
      newIds: Record<string, string>;
      offsetMm?: number;
    }
  | {
      type: "set-spread-background";
      spreadId: string;
      background: Background;
      /** Cover only. “whole” writes the shared wrap background. */
      target?: "whole" | "back" | "spine" | "front";
    }
  | { type: "set-spread-locked"; spreadId: string; locked: boolean }
  | { type: "add-spread"; spread: Spread; afterSpreadId?: string }
  | {
      type: "duplicate-spread";
      spreadId: string;
      newSpreadId: string;
      newPageIds: string[];
      newElementIds: Record<string, string>;
    }
  | { type: "remove-spread"; spreadId: string }
  | { type: "move-spread"; spreadId: string; toIndex: number }
  | { type: "set-product"; product: Product }
  | { type: "set-cover-spine"; widthMm: number }
  | {
      type: "update-text";
      elementId: string;
      content?: string;
      style?: Partial<TextStyle>;
      h?: number;
    }
  | {
      type: "update-text-style";
      elementIds: string[];
      style: Partial<TextStyle>;
    }
  | {
      type: "place-slot-sample";
      elementId: string;
      assetId: string;
      asset?: Asset;
    }
  | {
      type: "update-photo";
      elementId: string;
      photoId?: string | null;
      crop?: Partial<Crop>;
      adjustments?: Partial<PhotoAdjustments>;
      border?: Partial<PhotoFrameElement["border"]>;
      shadow?: boolean;
      asset?: Asset;
    }
  | { type: "update-shape"; elementId: string; patch: Partial<ShapeElement> }
  | {
      type: "update-sticker";
      elementId: string;
      patch: Partial<Pick<StickerElement, "tint" | "opacity" | "rotation">>;
    }
  | {
      type: "update-qr";
      elementId: string;
      patch: Partial<Pick<QrCodeElement, "url" | "foreground" | "background" | "opacity">>;
    }
  | { type: "set-element-opacity"; elementIds: string[]; opacity: number }
  | {
      type: "set-adjustments";
      elementIds: string[];
      adjustments: Partial<PhotoAdjustments>;
    }
  | { type: "set-crop"; elementIds: string[]; crop: Partial<Crop> }
  | { type: "swap-photo-ids"; firstElementId: string; secondElementId: string }
  | { type: "detach-photo"; photoId: string }
  | {
      type: "replace-photo-frames";
      spreadId: string;
      removeElementIds: string[];
      elements: DocumentElement[];
      layoutId?: string;
      assets?: Record<string, Asset>;
    }
  | { type: "apply-theme"; theme: Theme }
  | { type: "set-accent-colors"; accentColors: string[] }
  | { type: "set-element-accent"; elementIds: string[]; slot: 0 | 1 | 2 | null }
  | { type: "add-milestone"; milestone: Milestone }
  | { type: "remove-milestone"; milestoneId: string }
  | { type: "set-cover"; cover: Spread };

export interface CommandResult {
  document: PhotoBookDocument;
  patches: Patch[];
  inversePatches: Patch[];
}

export class CommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandError";
  }
}

type MutableDocument = Draft<PhotoBookDocument>;
type MutableSpread = Draft<Spread>;
type MutableElement = Draft<DocumentElement>;

function allInteriorSpreads(document: MutableDocument): MutableSpread[] {
  return document.spreads;
}

function findSpread(
  document: MutableDocument,
  spreadId: string,
): { spread: MutableSpread; list: MutableSpread[]; index: number } {
  const cover = document.cover;
  if (cover.id === spreadId) return { spread: cover, list: [], index: -1 };
  const list = allInteriorSpreads(document);
  const index = list.findIndex((entry) => entry.id === spreadId);
  if (index < 0) throw new CommandError(`Spread ${spreadId} does not exist.`);
  return { spread: list[index] as MutableSpread, list, index };
}

function findElement(
  document: MutableDocument,
  elementId: string,
): { element: MutableElement; spread: MutableSpread; spreadIndex: number } {
  const spreads = [document.cover, ...document.spreads];
  for (let spreadIndex = 0; spreadIndex < spreads.length; spreadIndex += 1) {
    const spread = spreads[spreadIndex]! as MutableSpread;
    const element = spread.elements.find((entry) => entry.id === elementId) as
      MutableElement | undefined;
    if (element) return { element, spread, spreadIndex };
  }
  throw new CommandError(`Element ${elementId} does not exist.`);
}

function normaliseEndPapers(document: MutableDocument): void {
  const binding = getBinding(document.product.binding);
  const hasEndPapers = binding.key !== "wireo";
  for (const spread of document.spreads) {
    for (const page of spread.pages) page.endPaper = false;
  }
  if (!hasEndPapers) return;
  const first = document.spreads[0]?.pages[0];
  if (first) {
    first.endPaper = true;
    first.label = "End paper";
  }
  const lastSpread = document.spreads.at(-1);
  const last = lastSpread?.pages.at(-1);
  if (last && last.id !== first?.id) {
    last.endPaper = true;
    last.label = "End paper";
  }
}

function syncPageCount(document: MutableDocument): void {
  const count = document.spreads.reduce((sum, spread) => sum + spread.pages.length, 0);
  document.product.pageCount = count;
  const wrap = coverWrapMm({
    size: document.product.size,
    binding: document.product.binding,
    pageCount: count,
  });
  document.cover.spineWidthMm = wrap.spineMm;
  normaliseEndPapers(document);
}

function normaliseZ(spread: MutableSpread): void {
  spread.elements.forEach((element, index) => {
    element.z = index;
  });
}

function cleanNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function assertFiniteRect(x: number, y: number, w: number, h: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new CommandError("Element position must use finite numbers.");
  }
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    throw new CommandError("Element width and height must be finite positive numbers.");
  }
}

function sanitiseTextContent(content: string): string {
  // Strip control characters that can corrupt rendering or downstream text fields.
  // eslint-disable-next-line no-control-regex
  return content.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, 2000);
}

function ensurePhotoAsset(
  document: MutableDocument,
  photoId: string | null | undefined,
  asset?: Asset,
): void {
  if (!photoId) return;
  if (asset) {
    const existing = document.assets[photoId];
    document.assets[photoId] = {
      ...structuredClone(asset),
      originalKey: asset.originalKey || existing?.originalKey || "",
      editKey: asset.editKey || existing?.editKey || "",
    } as MutableDocument["assets"][string];
    return;
  }
  if (!document.assets[photoId]) {
    document.assets[photoId] = {
      photoId,
      originalKey: "",
      editKey: "",
      widthPx: 2000,
      heightPx: 1500,
    };
  }
}

function applyCommandToDraft(document: MutableDocument, command: DocumentCommand): void {
  switch (command.type) {
    case "add-element": {
      const { spread } = findSpread(document, command.spreadId);
      if (spread.locked) throw new CommandError("This spread is locked.");
      if (spread.elements.some((entry) => entry.id === command.element.id)) {
        throw new CommandError(`Element ${command.element.id} already exists.`);
      }
      const next = structuredClone(command.element);
      next.z = spread.elements.length;
      spread.elements.push(next);
      if (next.type === "photo-frame") ensurePhotoAsset(document, next.photoId, command.asset);
      return;
    }
    case "add-elements": {
      const { spread } = findSpread(document, command.spreadId);
      if (spread.locked) throw new CommandError("This spread is locked.");
      for (const element of command.elements) {
        if (spread.elements.some((entry) => entry.id === element.id)) {
          throw new CommandError(`Element ${element.id} already exists.`);
        }
        const next = structuredClone(element);
        next.z = spread.elements.length;
        spread.elements.push(next);
        if (next.type === "photo-frame") {
          ensurePhotoAsset(document, next.photoId, command.assets?.[next.photoId ?? ""]);
        }
      }
      return;
    }
    case "move-elements": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        if (element.locked) continue;
        element.x += cleanNumber(command.dxMm);
        element.y += cleanNumber(command.dyMm);
      }
      return;
    }
    case "set-element-rect": {
      const { element } = findElement(document, command.elementId);
      if (element.locked) throw new CommandError("This element is locked.");
      assertFiniteRect(command.x, command.y, command.w, command.h);
      element.x = command.x;
      element.y = command.y;
      element.w = command.w;
      element.h = command.h;
      if (command.rotation !== undefined) {
        if (!Number.isFinite(command.rotation)) {
          throw new CommandError("Element rotation must be a finite number.");
        }
        element.rotation = command.rotation;
      }
      return;
    }
    case "rotate-element": {
      const { element } = findElement(document, command.elementId);
      if (element.locked) throw new CommandError("This element is locked.");
      element.rotation = cleanNumber(command.rotation);
      return;
    }
    case "set-text-reading-direction": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "text") throw new CommandError("That element is not text.");
      if (element.locked) throw new CommandError("This element is locked.");
      const rotation =
        command.direction === "top-to-bottom"
          ? 90
          : command.direction === "bottom-to-top"
            ? -90
            : 0;
      // Rotation happens around the top-left corner. Recompute the position so
      // changing reading direction keeps the text box's centre fixed.
      const currentBox = rotatedElementBox(element);
      const centerX = currentBox.x + currentBox.width / 2;
      const centerY = currentBox.y + currentBox.height / 2;
      const radians = (rotation * Math.PI) / 180;
      element.x = centerX - (element.w * Math.cos(radians) - element.h * Math.sin(radians)) / 2;
      element.y = centerY - (element.w * Math.sin(radians) + element.h * Math.cos(radians)) / 2;
      element.rotation = rotation;
      return;
    }
    case "show-full-photo": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "photo-frame") throw new CommandError("That element is not a photo.");
      if (element.locked) throw new CommandError("This element is locked.");
      const asset = element.photoId ? document.assets[element.photoId] : undefined;
      const aspect =
        asset && asset.heightPx > 0 ? Math.max(0.05, asset.widthPx / asset.heightPx) : 4 / 3;
      const largest = Math.max(element.w, element.h);
      const width = aspect >= 1 ? largest : largest * aspect;
      const height = aspect >= 1 ? largest / aspect : largest;
      const centerX = element.x + element.w / 2;
      const centerY = element.y + element.h / 2;
      element.x = centerX - width / 2;
      element.y = centerY - height / 2;
      element.w = width;
      element.h = height;
      element.crop = {
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        zoom: 1,
        panX: 0.5,
        panY: 0.5,
        straighten: 0,
        flipX: false,
        flipY: false,
      };
      return;
    }
    case "set-elements-rect": {
      for (const entry of command.elements) {
        const { element } = findElement(document, entry.elementId);
        if (element.locked) continue;
        assertFiniteRect(entry.x, entry.y, entry.w, entry.h);
        if (!Number.isFinite(entry.rotation)) {
          throw new CommandError("Element rotation must be a finite number.");
        }
        element.x = entry.x;
        element.y = entry.y;
        element.w = entry.w;
        element.h = entry.h;
        element.rotation = entry.rotation;
        if (element.type === "text" && entry.fontSizePt !== undefined) {
          element.style.fontSizePt = Math.max(
            4,
            Math.min(240, cleanNumber(entry.fontSizePt, element.style.fontSizePt)),
          );
        }
      }
      return;
    }
    case "set-element-locked": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        element.locked = command.locked;
      }
      return;
    }
    case "set-template-slot": {
      const label =
        command.label === undefined
          ? undefined
          : command.label === null
            ? null
            : command.label.trim().slice(0, 80) || null;
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        if (command.slot === "photo" && element.type !== "photo-frame") {
          throw new CommandError("Only photo frames can be photo slots.");
        }
        if (command.slot === "text" && element.type !== "text") {
          throw new CommandError("Only text elements can be text slots.");
        }
        element.templateSlot = command.slot;
        if (label !== undefined) element.templateSlotLabel = label;
        if (command.slot === "photo" && element.type === "photo-frame") {
          element.templatePhotoSlot = {
            orientation: "any",
            role: "standard",
            priority: 0,
            mayBeEmpty: true,
            samplePhotoId: null,
            sampleAssetId: null,
            ...(element.templatePhotoSlot ?? {}),
            ...(command.photo ?? {}),
          };
          element.templateTextSlot = null;
        } else if (command.slot === "text" && element.type === "text") {
          element.templateTextSlot = {
            prompt: "Add your text",
            maxChars: 120,
            field: "custom",
            autoFit: element.style.autoFit,
            ...(element.templateTextSlot ?? {}),
            ...(command.text ?? {}),
          };
          element.templatePhotoSlot = null;
        } else if (command.slot === null) {
          element.templatePhotoSlot = null;
          element.templateTextSlot = null;
        }
      }
      return;
    }
    case "set-element-resize-constraints": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        if (element.locked) continue;
        if (command.constraints === null) {
          delete element.resizeConstraints;
        } else {
          element.resizeConstraints = resizeConstraintsSchema.parse({
            ...(element.resizeConstraints ?? {}),
            ...structuredClone(command.constraints),
          });
        }
      }
      return;
    }
    case "set-customer-editable": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        element.customerEditable = command.customerEditable;
        if (!command.customerEditable) element.locked = true;
      }
      return;
    }
    case "set-spread-template": {
      const { spread } = findSpread(document, command.spreadId);
      if (command.patch.templateType !== undefined) {
        spread.templateType = command.patch.templateType;
      }
      if (command.patch.repeatable !== undefined) spread.repeatable = command.patch.repeatable;
      if (command.patch.optional !== undefined) spread.optional = command.patch.optional;
      if (command.patch.minRepeats !== undefined) {
        spread.minRepeats = Math.max(0, Math.min(20, Math.trunc(command.patch.minRepeats)));
      }
      if (command.patch.maxRepeats !== undefined) {
        spread.maxRepeats = Math.max(1, Math.min(20, Math.trunc(command.patch.maxRepeats)));
      }
      if (spread.minRepeats > spread.maxRepeats) spread.minRepeats = spread.maxRepeats;
      if (!spread.repeatable) spread.minRepeats = 0;
      return;
    }
    case "reorder-elements": {
      for (const elementId of command.elementIds) {
        const { element, spread } = findElement(document, elementId);
        const index = spread.elements.findIndex((entry) => entry.id === element.id);
        let target = index;
        if (command.direction === "front") target = spread.elements.length - 1;
        if (command.direction === "back") target = 0;
        if (command.direction === "forward")
          target = Math.min(spread.elements.length - 1, index + 1);
        if (command.direction === "backward") target = Math.max(0, index - 1);
        if (target !== index) {
          spread.elements.splice(index, 1);
          spread.elements.splice(target, 0, element);
        }
      }
      for (const spread of [document.cover, ...document.spreads]) normaliseZ(spread);
      return;
    }
    case "remove-elements": {
      const ids = new Set(command.elementIds);
      for (const spread of [document.cover, ...document.spreads]) {
        spread.elements = spread.elements.filter((entry) => !ids.has(entry.id));
        normaliseZ(spread);
      }
      return;
    }
    case "duplicate-elements": {
      for (const elementId of command.elementIds) {
        const { element, spread } = findElement(document, elementId);
        const newId = command.newIds[elementId];
        if (!newId) throw new CommandError(`No new id supplied for ${elementId}.`);
        if (
          [document.cover, ...document.spreads].some((entry) =>
            entry.elements.some((el) => el.id === newId),
          )
        ) {
          throw new CommandError(`Element ${newId} already exists.`);
        }
        const copy = structuredClone(current(element)) as MutableElement;
        copy.id = newId;
        copy.x += command.offsetMm ?? 5;
        copy.y += command.offsetMm ?? 5;
        copy.locked = false;
        copy.z = spread.elements.length;
        spread.elements.push(copy);
      }
      return;
    }
    case "set-spread-background": {
      const { spread } = findSpread(document, command.spreadId);
      const target = command.target ?? "whole";
      if (spread.kind !== "cover" || target === "whole") {
        spread.background = structuredClone(command.background);
        if (spread.kind === "cover") {
          spread.coverBackgrounds = { target: "whole" };
        }
        return;
      }
      const zones = {
        ...(spread.coverBackgrounds ?? { target }),
        target,
      };
      if (command.background.type === "none") {
        delete zones[target];
      } else {
        zones[target] = structuredClone(command.background);
      }
      spread.coverBackgrounds = zones;
      return;
    }
    case "set-spread-locked": {
      const { spread } = findSpread(document, command.spreadId);
      spread.locked = command.locked;
      return;
    }
    case "add-spread": {
      if (command.spread.kind !== "interior") {
        throw new CommandError("Only interior spreads can be added.");
      }
      const spread = structuredClone(command.spread);
      if (spread.elements.some((entry) => entry.z < 0)) {
        throw new CommandError("Element z-order must be non-negative.");
      }
      const afterIndex = command.afterSpreadId
        ? document.spreads.findIndex((entry) => entry.id === command.afterSpreadId)
        : document.spreads.length - 1;
      document.spreads.splice(afterIndex + 1, 0, spread);
      syncPageCount(document);
      return;
    }
    case "duplicate-spread": {
      const { spread, index } = findSpread(document, command.spreadId);
      if (index < 0) throw new CommandError("Duplicate the cover using theme tools instead.");
      const copy = structuredClone(current(spread)) as MutableSpread;
      copy.id = command.newSpreadId;
      copy.pages.forEach((page, pageIndex) => {
        const nextId = command.newPageIds[pageIndex];
        if (!nextId) throw new CommandError("Every copied page needs a new id.");
        page.id = nextId;
      });
      copy.elements.forEach((element) => {
        const nextId = command.newElementIds[element.id];
        if (!nextId) throw new CommandError("Every copied element needs a new id.");
        element.id = nextId;
      });
      document.spreads.splice(index + 1, 0, copy);
      syncPageCount(document);
      return;
    }
    case "remove-spread": {
      const { list, index } = findSpread(document, command.spreadId);
      if (index < 0) throw new CommandError("The cover cannot be removed.");
      if (list.length <= 1) throw new CommandError("A book needs at least one spread.");
      list.splice(index, 1);
      syncPageCount(document);
      return;
    }
    case "move-spread": {
      const { spread, list, index } = findSpread(document, command.spreadId);
      if (index < 0) throw new CommandError("The cover cannot be reordered.");
      const target = Math.max(0, Math.min(list.length - 1, Math.trunc(command.toIndex)));
      if (target === index) return;
      list.splice(index, 1);
      list.splice(target, 0, spread);
      normaliseEndPapers(document);
      return;
    }
    case "set-product": {
      document.product = structuredClone(command.product);
      normaliseEndPapers(document);
      return;
    }
    case "set-cover-spine": {
      document.cover.spineWidthMm = Math.max(0, cleanNumber(command.widthMm));
      return;
    }
    case "update-text": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "text") throw new CommandError("That element is not text.");
      if (command.content !== undefined) element.content = sanitiseTextContent(command.content);
      if (command.style) element.style = { ...element.style, ...structuredClone(command.style) };
      if (command.h !== undefined) {
        element.h = Math.max(4, Math.min(1000, cleanNumber(command.h, element.h)));
      }
      return;
    }
    case "update-text-style": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        if (element.type !== "text" || element.locked) continue;
        element.style = { ...element.style, ...structuredClone(command.style) };
      }
      return;
    }
    case "place-slot-sample": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "photo-frame" || element.templateSlot !== "photo") {
        throw new CommandError("Choose a photo slot first.");
      }
      element.photoId = command.assetId;
      ensurePhotoAsset(document, command.assetId, command.asset);
      element.templatePhotoSlot = {
        orientation: "any",
        role: "standard",
        priority: 0,
        mayBeEmpty: true,
        samplePhotoId: null,
        ...(element.templatePhotoSlot ?? {}),
        sampleAssetId: command.assetId,
      };
      return;
    }
    case "update-photo": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "photo-frame") throw new CommandError("That element is not a photo.");
      if (command.photoId !== undefined) {
        element.photoId = command.photoId;
        ensurePhotoAsset(document, command.photoId, command.asset);
      }
      if (command.crop)
        element.crop = clampCrop({ ...element.crop, ...structuredClone(command.crop) });
      if (command.adjustments) {
        element.adjustments = clampAdjustments({
          ...element.adjustments,
          ...structuredClone(command.adjustments),
        });
      }
      if (command.border)
        element.border = { ...element.border, ...structuredClone(command.border) };
      if (command.shadow !== undefined) element.shadow = command.shadow;
      return;
    }
    case "update-shape": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "shape") throw new CommandError("That element is not a shape.");
      const { id: _id, type: _type, ...patch } = command.patch;
      Object.assign(element, structuredClone(patch));
      return;
    }
    case "update-sticker": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "sticker") throw new CommandError("That element is not a sticker.");
      Object.assign(element, structuredClone(command.patch));
      return;
    }
    case "update-qr": {
      const { element } = findElement(document, command.elementId);
      if (element.type !== "qr-code") throw new CommandError("That element is not a QR code.");
      Object.assign(element, structuredClone(command.patch));
      return;
    }
    case "set-element-opacity": {
      const opacity = Math.max(0, Math.min(1, cleanNumber(command.opacity, 1)));
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        if (!element.locked) element.opacity = opacity;
      }
      return;
    }
    case "set-adjustments": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        if (element.type !== "photo-frame" || element.locked) continue;
        element.adjustments = clampAdjustments({
          ...element.adjustments,
          ...structuredClone(command.adjustments),
        });
      }
      return;
    }
    case "set-crop": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        if (element.type !== "photo-frame" || element.locked) continue;
        element.crop = clampCrop({ ...element.crop, ...structuredClone(command.crop) });
      }
      return;
    }
    case "swap-photo-ids": {
      const first = findElement(document, command.firstElementId).element;
      const second = findElement(document, command.secondElementId).element;
      if (first.type !== "photo-frame" || second.type !== "photo-frame") {
        throw new CommandError("Only photo frames can swap photos.");
      }
      const firstPhoto = first.photoId;
      first.photoId = second.photoId;
      second.photoId = firstPhoto;
      return;
    }
    case "detach-photo": {
      for (const spread of [document.cover, ...document.spreads]) {
        for (const element of spread.elements) {
          if (element.type === "photo-frame" && element.photoId === command.photoId) {
            element.photoId = null;
          }
        }
      }
      delete document.assets[command.photoId];
      return;
    }
    case "replace-photo-frames": {
      const { spread } = findSpread(document, command.spreadId);
      if (spread.locked) throw new CommandError("This spread is locked.");
      const remove = new Set(command.removeElementIds);
      spread.elements = spread.elements.filter((element) => !remove.has(element.id));
      // Keep untouched elements (including the other page) at their exact z.
      // New frames stack above everything already on the spread.
      let nextZ =
        spread.elements.reduce((highest, element) => Math.max(highest, element.z), -1) + 1;
      for (const element of command.elements) {
        if (spread.elements.some((entry) => entry.id === element.id)) {
          throw new CommandError(`Element ${element.id} already exists.`);
        }
        const next = structuredClone(element);
        next.z = nextZ;
        nextZ += 1;
        spread.elements.push(next);
        if (next.type === "photo-frame") {
          ensurePhotoAsset(document, next.photoId, command.assets?.[next.photoId ?? ""]);
        }
      }
      if (command.layoutId) spread.layoutId = command.layoutId;
      return;
    }
    case "apply-theme": {
      const theme = structuredClone(command.theme);
      document.theme = theme;
      for (const spread of [document.cover, ...document.spreads]) {
        if (theme.background) spread.background = structuredClone(theme.background);
        for (const element of spread.elements) {
          if (element.type !== "text") continue;
          const preset = theme.textStyles?.[element.style.textStyle];
          if (preset) Object.assign(element.style, structuredClone(preset));
          const isDisplay =
            element.style.textStyle === "title" || element.style.textStyle === "subtitle";
          element.style.fontFamily =
            preset?.fontFamily ?? (isDisplay ? theme.fontPairing.display : theme.fontPairing.body);
          if (preset?.color === undefined && element.style.textStyle === "title") {
            element.accentSlot = 0;
            element.style.color = theme.accentColors[0] ?? element.style.color;
          }
        }
      }
      return;
    }
    case "set-accent-colors": {
      if (command.accentColors.length < 2 || command.accentColors.length > 3) {
        throw new CommandError("Choose two or three accent colours.");
      }
      for (const colour of command.accentColors) {
        if (!/^#[0-9a-f]{6}$/i.test(colour)) {
          throw new CommandError("Accent colours must be six-digit hex values.");
        }
      }
      document.theme.accentColors = command.accentColors.map((colour) => colour.toLowerCase());
      return;
    }
    case "set-element-accent": {
      for (const elementId of command.elementIds) {
        const { element } = findElement(document, elementId);
        element.accentSlot = command.slot;
      }
      return;
    }
    case "add-milestone": {
      if (document.milestones.some((entry) => entry.id === command.milestone.id)) {
        throw new CommandError(`Milestone ${command.milestone.id} already exists.`);
      }
      if (command.milestone.label.trim().length === 0) {
        throw new CommandError("Milestones need a name.");
      }
      document.milestones.push({
        ...structuredClone(command.milestone),
        label: command.milestone.label.trim().slice(0, 120),
      });
      if (document.milestones.length > 100) document.milestones.shift();
      return;
    }
    case "remove-milestone": {
      document.milestones = document.milestones.filter((entry) => entry.id !== command.milestoneId);
      return;
    }
    case "set-cover": {
      if (command.cover.kind !== "cover") throw new CommandError("Cover kind must be cover.");
      document.cover = structuredClone(command.cover);
      return;
    }
    default: {
      const exhaustive: never = command;
      throw new CommandError(`Unknown command: ${String(exhaustive)}`);
    }
  }
}

export function assertElementGeometry(document: PhotoBookDocument): void {
  for (const spread of [document.cover, ...document.spreads]) {
    for (const element of spread.elements) {
      if (
        !Number.isFinite(element.x) ||
        !Number.isFinite(element.y) ||
        !Number.isFinite(element.w) ||
        !Number.isFinite(element.h) ||
        !Number.isFinite(element.rotation) ||
        element.w <= 0 ||
        element.h <= 0
      ) {
        throw new Error(
          `Invalid geometry on ${element.id}: x=${element.x} y=${element.y} w=${element.w} h=${element.h} rotation=${element.rotation}`,
        );
      }
    }
  }
}

export function applyCommand(
  document: PhotoBookDocument,
  command: DocumentCommand,
  options: { validate?: boolean } = {},
): CommandResult {
  const [next, patches, inversePatches] = produceWithPatches(document, (draft) => {
    applyCommandToDraft(draft, command);
  });
  const candidate = next as PhotoBookDocument;
  if (options.validate !== false) {
    const parsed = documentSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new CommandError(parsed.error.issues.map((issue) => issue.message).join("; "));
    }
    if (typeof process === "undefined" || process.env.NODE_ENV !== "production") {
      assertElementGeometry(parsed.data);
    }
    return { document: parsed.data, patches, inversePatches };
  }
  return { document: candidate, patches, inversePatches };
}

export function applyPatches(document: PhotoBookDocument, patches: Patch[]): PhotoBookDocument {
  if (patches.length === 0) return document;
  return documentSchema.parse(normaliseDocument(immerApplyPatches(document, patches)));
}

export const commandLabels: Record<DocumentCommand["type"], string> = {
  "add-element": "Add element",
  "add-elements": "Add elements",
  "place-slot-sample": "Place sample photo",
  "move-elements": "Move",
  "set-element-rect": "Transform",
  "rotate-element": "Rotate",
  "set-text-reading-direction": "Text direction",
  "show-full-photo": "Show full photo",
  "set-elements-rect": "Transform",
  "set-element-locked": "Lock",
  "set-template-slot": "Template slot",
  "set-customer-editable": "Customer editability",
  "set-element-resize-constraints": "Resize behaviour",
  "set-spread-template": "Spread behaviour",
  "reorder-elements": "Reorder",
  "remove-elements": "Delete",
  "duplicate-elements": "Duplicate",
  "set-spread-background": "Background",
  "set-spread-locked": "Lock spread",
  "add-spread": "Add spread",
  "duplicate-spread": "Duplicate spread",
  "remove-spread": "Remove spread",
  "move-spread": "Reorder spread",
  "set-product": "Product settings",
  "set-cover-spine": "Spine width",
  "update-text": "Edit text",
  "update-text-style": "Apply text style",
  "update-photo": "Edit photo",
  "update-shape": "Edit shape",
  "update-sticker": "Edit sticker",
  "update-qr": "Edit QR code",
  "set-element-opacity": "Opacity",
  "set-adjustments": "Adjust photos",
  "set-crop": "Crop photos",
  "swap-photo-ids": "Swap photos",
  "detach-photo": "Remove photo",
  "replace-photo-frames": "Apply layout",
  "apply-theme": "Apply theme",
  "set-accent-colors": "Accent colours",
  "set-element-accent": "Theme accent",
  "add-milestone": "Name milestone",
  "remove-milestone": "Remove milestone",
  "set-cover": "Cover",
};

export function createId(prefix: string): string {
  const value =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${value}`;
}

export function textElement(
  input: Partial<Omit<TextElement, "style">> & { id?: string; style?: Partial<TextStyle> },
): TextElement {
  return {
    id: input.id ?? createId("text"),
    type: "text",
    x: input.x ?? 20,
    y: input.y ?? 20,
    w: input.w ?? 80,
    h: input.h ?? 24,
    rotation: input.rotation ?? 0,
    z: input.z ?? 0,
    locked: input.locked ?? false,
    opacity: input.opacity ?? 1,
    accentSlot: input.accentSlot ?? null,
    templateSlot: input.templateSlot ?? null,
    templateSlotLabel: input.templateSlotLabel ?? null,
    customerEditable: input.customerEditable ?? true,
    templatePhotoSlot: input.templatePhotoSlot ?? null,
    templateTextSlot: input.templateTextSlot ?? null,
    content: sanitiseTextContent(input.content ?? "Your words"),
    style: {
      fontFamily: "Manrope",
      fontFallbackFamily: null,
      fontSizePt: 14,
      weight: 500,
      italic: false,
      color: "#1f2937",
      align: "left",
      lineHeight: 1.25,
      letterSpacingPt: 0,
      verticalAlign: "top",
      textStyle: "body",
      shadow: false,
      autoFit: false,
      ...input.style,
    },
  };
}

export function photoElement(
  input: Partial<PhotoFrameElement> & { id?: string },
): PhotoFrameElement {
  return {
    id: input.id ?? createId("photo"),
    type: "photo-frame",
    x: input.x ?? 20,
    y: input.y ?? 20,
    w: input.w ?? 80,
    h: input.h ?? 80,
    rotation: input.rotation ?? 0,
    z: input.z ?? 0,
    locked: input.locked ?? false,
    opacity: input.opacity ?? 1,
    accentSlot: input.accentSlot ?? null,
    templateSlot: input.templateSlot ?? null,
    templateSlotLabel: input.templateSlotLabel ?? null,
    customerEditable: input.customerEditable ?? true,
    templatePhotoSlot: input.templatePhotoSlot ?? null,
    templateTextSlot: input.templateTextSlot ?? null,
    photoId: input.photoId ?? null,
    crop: {
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      zoom: 1,
      panX: 0.5,
      panY: 0.5,
      straighten: 0,
      flipX: false,
      flipY: false,
      ...input.crop,
    },
    adjustments: {
      brightness: 0,
      contrast: 0,
      saturation: 0,
      warmth: 0,
      tint: 0,
      highlights: 0,
      shadows: 0,
      sharpness: 0,
      vignette: 0,
      blackAndWhite: false,
      presetId: null,
      ...input.adjustments,
    },
    border: { widthMm: 0, color: "#ffffff", ...input.border },
    shadow: input.shadow ?? false,
  };
}

export function shapeElement(
  shape: ShapeElement["shape"],
  input: Partial<ShapeElement> & { id?: string } = {},
): ShapeElement {
  return {
    id: input.id ?? createId("shape"),
    type: "shape",
    shape,
    x: input.x ?? 20,
    y: input.y ?? 20,
    w: input.w ?? 60,
    h: input.h ?? 40,
    rotation: input.rotation ?? 0,
    z: input.z ?? 0,
    locked: input.locked ?? false,
    opacity: input.opacity ?? 1,
    accentSlot: input.accentSlot ?? null,
    templateSlot: input.templateSlot ?? null,
    templateSlotLabel: input.templateSlotLabel ?? null,
    customerEditable: input.customerEditable ?? true,
    templatePhotoSlot: input.templatePhotoSlot ?? null,
    templateTextSlot: input.templateTextSlot ?? null,
    fill: input.fill ?? "#e7d8c9",
    stroke: input.stroke ?? "#4b4038",
    strokeWidthMm: input.strokeWidthMm ?? (shape === "line" ? 1 : 0),
    radiusMm: input.radiusMm ?? 0,
  };
}

export function stickerElement(
  assetId: string,
  input: Partial<StickerElement> & { id?: string } = {},
): StickerElement {
  return {
    id: input.id ?? createId("sticker"),
    type: "sticker",
    accentSlot: input.accentSlot ?? null,
    assetId,
    tint: input.tint ?? null,
    x: input.x ?? 20,
    y: input.y ?? 20,
    w: input.w ?? 40,
    h: input.h ?? 40,
    rotation: input.rotation ?? 0,
    z: input.z ?? 0,
    locked: input.locked ?? false,
    opacity: input.opacity ?? 1,
    templateSlot: input.templateSlot ?? null,
    templateSlotLabel: input.templateSlotLabel ?? null,
    customerEditable: input.customerEditable ?? true,
    templatePhotoSlot: input.templatePhotoSlot ?? null,
    templateTextSlot: input.templateTextSlot ?? null,
  };
}

export function qrCodeElement(
  url: string,
  input: Partial<QrCodeElement> & { id?: string } = {},
): QrCodeElement {
  return {
    id: input.id ?? createId("qr"),
    type: "qr-code",
    accentSlot: input.accentSlot ?? null,
    url,
    foreground: input.foreground ?? "#1f2937",
    background: input.background ?? "#ffffff",
    x: input.x ?? 20,
    y: input.y ?? 20,
    w: input.w ?? 40,
    h: input.h ?? 40,
    rotation: input.rotation ?? 0,
    z: input.z ?? 0,
    locked: input.locked ?? false,
    opacity: input.opacity ?? 1,
    templateSlot: input.templateSlot ?? null,
    templateSlotLabel: input.templateSlotLabel ?? null,
    customerEditable: input.customerEditable ?? true,
    templatePhotoSlot: input.templatePhotoSlot ?? null,
    templateTextSlot: input.templateTextSlot ?? null,
  };
}
