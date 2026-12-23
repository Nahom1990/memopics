import { z } from "zod";

import { getProductRules } from "@photobook/projects";

export * from "./types";
export * from "./units";
export * from "./clipping";
export * from "./commands";
export * from "./history";
export * from "./validation";
export * from "./migrations";
export * from "./create";
export * from "./template";
export * from "./autofill";
export * from "./starter-templates";
export * from "./adjustments";
export * from "./crop";
export * from "./color";
export * from "./preflight";
export * from "./printability";
export * from "./adaptation";
export * from "./template-variants";
export * from "./size-change";
export * from "./normalise";

import { documentSchema, type PhotoBookDocument } from "./types";

export function documentJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(documentSchema, { target: "draft-2020-12" }) as Record<string, unknown>;
}

export function documentRules() {
  return getProductRules();
}

export type DocumentEditorState = {
  document: PhotoBookDocument;
  revision: number;
};
