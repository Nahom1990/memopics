import layoutJson from "./layouts.json";

import type { CoverTarget, LayoutDefinition, LayoutKind, LayoutOrientation } from "./types";

export * from "./types";
export * from "./adapt";
export * from "./patterns";
export * from "./stickers";

export const LAYOUT_PACKAGE = "@photobook/layout" as const;

export const layouts = (layoutJson as { layouts: LayoutDefinition[] }).layouts;

export function layoutById(id: string): LayoutDefinition | undefined {
  return layouts.find((layout) => layout.id === id);
}

export interface LayoutFilter {
  kind: LayoutKind;
  photoCount?: number;
  orientation?: LayoutOrientation | "all";
  target?: CoverTarget | "all";
}

export function layoutsFor(filter: LayoutFilter): LayoutDefinition[] {
  return layouts.filter((layout) => {
    if (layout.kind !== filter.kind) return false;
    if (filter.photoCount && layout.photoCount !== filter.photoCount) return false;
    if (
      filter.orientation &&
      filter.orientation !== "all" &&
      layout.orientation !== filter.orientation
    ) {
      return false;
    }
    if (filter.target && filter.target !== "all" && layout.target !== filter.target) return false;
    return true;
  });
}

export function layoutPhotoCounts(kind: LayoutKind): number[] {
  return [
    ...new Set(layouts.filter((layout) => layout.kind === kind).map((layout) => layout.photoCount)),
  ].sort((left, right) => left - right);
}
