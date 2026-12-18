export type LayoutKind = "one-page" | "spread" | "cover";
export type LayoutOrientation = "portrait" | "landscape" | "square" | "mixed" | "any";
export type CoverTarget = "front" | "back" | "spine" | "whole";

export interface LayoutFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutTextSlot extends LayoutFrame {
  content: string;
  style?: {
    fontSizePt?: number;
    weight?: number;
    color?: string;
    align?: "left" | "center" | "right";
    verticalAlign?: "top" | "middle" | "bottom";
    shadow?: boolean;
  };
}

export interface LayoutDefinition {
  id: string;
  kind: LayoutKind;
  name: string;
  photoCount: number;
  orientation: LayoutOrientation;
  tags: string[];
  frames: LayoutFrame[];
  /** Optional caption or overlay text created with the layout. */
  textSlots?: LayoutTextSlot[];
  target?: CoverTarget;
  /** Optional design aspect ratio used by contiguous size adaptation. */
  aspectRatio?: number;
  /** Default fitting mode when adapting this layout to a new page size. */
  aspectFit?: "contain" | "cover" | "stretch";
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
