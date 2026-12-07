"use client";

import { editorFontFaceCss } from "./editor-fonts";

/**
 * Injects the editor-only @font-face rules. Keeping this in the lazily loaded
 * editor shell means the storefront never downloads the editor font library.
 */
export function EditorFontFaces() {
  return <style data-editor-fonts>{editorFontFaceCss()}</style>;
}
