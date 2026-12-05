export type LayoutKind = "one-page" | "spread" | "cover";
export type LayoutOrientation = "portrait" | "landscape" | "square" | "mixed" | "any";
export type CoverTarget = "front" | "back";

export interface LayoutFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutDefinition {
  id: string;
  kind: LayoutKind;
  name: string;
  photoCount: number;
  orientation: LayoutOrientation;
  tags: string[];
  frames: LayoutFrame[];
  target?: CoverTarget;
}

export interface LayoutData {
  version: number;
  layouts: LayoutDefinition[];
}

export interface PatternDefinition {
  id: string;
  label: string;
  category: "geometric" | "organic" | "celebration";
}

export interface StickerDefinition {
  id: string;
  label: string;
  category: "marks" | "nature" | "travel" | "celebrate";
  defaultColor: string;
}
