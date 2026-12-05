import { z } from "zod";

import { defaultThemes } from "./create";
import { CURRENT_DOCUMENT_VERSION, documentSchema, type PhotoBookDocument } from "./types";
import { coverWrapMm } from "@photobook/projects";

export interface Migration {
  from: number;
  to: number;
  migrate(input: Record<string, unknown>): Record<string, unknown>;
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

const migrationZeroToOne: Migration = {
  from: 0,
  to: 1,
  migrate(input) {
    const next = structuredClone(input);
    const photos = Array.isArray(next.photos) ? next.photos : [];
    const assets: Record<string, unknown> = {};
    for (const entry of photos) {
      const photo = asRecord(entry, "photo");
      const photoId = String(photo.id);
      assets[photoId] = {
        photoId,
        originalKey: String(photo.originalKey ?? ""),
        editKey: String(photo.editKey ?? ""),
        widthPx: Number(photo.widthPx ?? 1),
        heightPx: Number(photo.heightPx ?? 1),
        dpi: typeof photo.dpi === "number" ? photo.dpi : undefined,
      };
    }
    delete next.photos;
    next.assets = assets;
    next.theme = next.theme ?? defaultThemes[0];
    next.revision = typeof next.revision === "number" ? next.revision : 0;
    next.schemaVersion = 1;

    const cover = asRecord(next.cover, "cover");
    if (typeof cover.spineWidthMm !== "number") {
      const product = asRecord(next.product, "product");
      if (typeof product.size === "string" && typeof product.binding === "string") {
        const wrap = coverWrapMm({
          size: product.size as "20x20" | "8x10" | "a5" | "a4",
          binding: product.binding as "layflat" | "hardcover" | "wireo",
          pageCount: Number(product.pageCount ?? 0),
        });
        cover.spineWidthMm = wrap.spineMm;
      }
    }
    next.cover = cover;
    return next;
  },
};

const migrationOneToTwo: Migration = {
  from: 1,
  to: 2,
  migrate(input) {
    const next = structuredClone(input);
    next.schemaVersion = 2;
    next.milestones = Array.isArray(next.milestones) ? next.milestones : [];
    const theme = asRecord(next.theme, "theme");
    if (!Array.isArray(theme.accentColors) || theme.accentColors.length < 2) {
      theme.accentColors = [...defaultThemes[0]!.accentColors];
    }
    next.theme = theme;
    const assets =
      next.assets && typeof next.assets === "object" ? asRecord(next.assets, "assets") : {};
    for (const value of Object.values(assets)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const asset = value as Record<string, unknown>;
      if (asset.faceBoxes === undefined) asset.faceBoxes = null;
    }
    next.assets = assets;

    const spreads = [
      asRecord(next.cover, "cover"),
      ...(Array.isArray(next.spreads) ? next.spreads : []).map((spread) =>
        asRecord(spread, "spread"),
      ),
    ];
    for (const spread of spreads) {
      const background = spread.background ? asRecord(spread.background, "background") : null;
      if (background && (background.type === "color" || background.type === "pattern")) {
        if (background.accentSlot === undefined) background.accentSlot = null;
        spread.background = background;
      }
      const elements = Array.isArray(spread.elements) ? spread.elements : [];
      for (const entry of elements) {
        const element = asRecord(entry, "element");
        if (element.accentSlot === undefined) element.accentSlot = null;
        if (element.type === "photo-frame") {
          const crop =
            element.crop && typeof element.crop === "object" ? asRecord(element.crop, "crop") : {};
          if (crop.straighten === undefined) crop.straighten = 0;
          if (crop.flipX === undefined) crop.flipX = false;
          if (crop.flipY === undefined) crop.flipY = false;
          element.crop = crop;
          const adjustments =
            element.adjustments && typeof element.adjustments === "object"
              ? asRecord(element.adjustments, "adjustments")
              : {};
          if (adjustments.presetId === undefined) adjustments.presetId = null;
          element.adjustments = adjustments;
        }
      }
      spread.elements = elements;
    }
    next.cover = spreads[0]!;
    next.spreads = spreads.slice(1);
    return next;
  },
};

export const DOCUMENT_MIGRATIONS: Migration[] = [migrationZeroToOne, migrationOneToTwo];

const versionProbe = z.object({ schemaVersion: z.number().int().min(0) }).passthrough();

export function migrateDocument(input: unknown): PhotoBookDocument {
  let current = asRecord(input, "document");
  const probe = versionProbe.parse(current);
  let version = probe.schemaVersion;

  if (version > CURRENT_DOCUMENT_VERSION) {
    throw new Error(
      `Document schema version ${version} is newer than this editor supports (${CURRENT_DOCUMENT_VERSION}).`,
    );
  }

  while (version < CURRENT_DOCUMENT_VERSION) {
    const migration = DOCUMENT_MIGRATIONS.find((entry) => entry.from === version);
    if (!migration) throw new Error(`No migration path from document version ${version}.`);
    current = migration.migrate(current);
    version = migration.to;
  }

  return documentSchema.parse(current);
}
