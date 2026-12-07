import { createStarterDocument } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { beforeEach, describe, expect, it } from "vitest";

import { useEditorStore } from "./editor-store";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

beforeEach(() => {
  useEditorStore.getState().initialize(
    "project-test",
    createStarterDocument({
      projectId: "project-test",
      title: "Text editing test",
      config,
      photos: [{ id: "photo-0", width: 2400, height: 1600, dpi: 300 }],
      now: "2026-12-04T00:00:00.000Z",
    }),
  );
});

describe("inline text editing state", () => {
  it("enters inline editing from the toolbar and records the caret point", () => {
    useEditorStore.getState().addText();
    const state = useEditorStore.getState();
    const id = state.selectedIds[0]!;
    expect(state.editingTextId).toBe(id);
    const element = state
      .document!.spreads.flatMap((spread) => spread.elements)
      .find((entry) => entry.id === id);
    expect(element?.type).toBe("text");
    if (element?.type === "text") expect(element.content).toBe("");

    state.beginTextEditing(id, { clientX: 40, clientY: 80 });
    expect(useEditorStore.getState().textEditCaret).toEqual({ clientX: 40, clientY: 80 });
    useEditorStore.getState().finishTextEditing();
    expect(useEditorStore.getState().editingTextId).toBeNull();
    expect(useEditorStore.getState().textEditCaret).toBeNull();
  });

  it("records the Ethiopic fallback and auto-fit height in the document", () => {
    useEditorStore.getState().addText();
    const id = useEditorStore.getState().selectedIds[0]!;
    useEditorStore.getState().updateText(id, { content: "ሰላም ዓለም", h: 42 });

    const element = useEditorStore
      .getState()
      .document!.spreads.flatMap((spread) => spread.elements)
      .find((entry) => entry.id === id);
    expect(element?.type).toBe("text");
    if (element?.type === "text") {
      expect(element.content).toBe("ሰላም ዓለም");
      expect(element.h).toBe(42);
      expect(element.style.fontFallbackFamily).toBe("Noto Sans Ethiopic");
    }
  });
});
