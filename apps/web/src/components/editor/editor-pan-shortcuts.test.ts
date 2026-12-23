// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useEditorPanShortcuts } from "./editor-pan-shortcuts";
import { useEditorStore } from "./editor-store";

function press(key: string, target: EventTarget = window, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("useEditorPanShortcuts", () => {
  beforeEach(() => {
    useEditorStore.setState({ panTool: false, zoom: 1.25, panReset: 0 });
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("toggles the pan tool with H, fits with 0, and exits with Escape", () => {
    renderHook(() => useEditorPanShortcuts());
    press("h");
    expect(useEditorStore.getState().panTool).toBe(true);
    press("Escape");
    expect(useEditorStore.getState().panTool).toBe(false);
    press("0");
    expect(useEditorStore.getState().zoom).toBe(1);
    expect(useEditorStore.getState().panReset).toBe(1);
  });

  it("ignores shortcuts while typing or inside a dialog", () => {
    renderHook(() => useEditorPanShortcuts());
    const input = document.createElement("input");
    document.body.appendChild(input);
    press("h", input);
    expect(useEditorStore.getState().panTool).toBe(false);

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const button = document.createElement("button");
    dialog.appendChild(button);
    document.body.appendChild(dialog);
    press("h", button);
    expect(useEditorStore.getState().panTool).toBe(false);

    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    document.body.appendChild(editor);
    press("h", editor);
    expect(useEditorStore.getState().panTool).toBe(false);
  });

  it("ignores modified shortcuts", () => {
    renderHook(() => useEditorPanShortcuts());
    press("h", window, { metaKey: true });
    expect(useEditorStore.getState().panTool).toBe(false);
  });
});
