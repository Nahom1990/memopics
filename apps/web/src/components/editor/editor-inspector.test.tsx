// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { createStarterDocument } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ClientCopyProvider } from "@/components/client-copy";
import messages from "../../../messages/en.json";

import { EditorInspector } from "./editor-inspector";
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
      title: "Inspector test",
      config,
      photos: [{ id: "photo-0", width: 2400, height: 1600, dpi: 300 }],
      now: "2026-12-04T00:00:00.000Z",
    }),
  );
});

afterEach(cleanup);

describe("editor inspector", () => {
  it("edits text content and style through the selected element", () => {
    useEditorStore.getState().addText("First draft");
    const state = useEditorStore.getState();
    const id = state.selectedIds[0]!;

    render(
      <ClientCopyProvider messages={messages}>
        <EditorInspector />
      </ClientCopyProvider>,
    );

    const content = screen.getByLabelText("Text") as HTMLTextAreaElement;
    fireEvent.change(content, { target: { value: "ሰላም Ethiopia" } });
    const text = useEditorStore
      .getState()
      .document!.spreads.flatMap((spread) => spread.elements)
      .find((element) => element.id === id);
    expect(text?.type).toBe("text");
    if (text?.type === "text") expect(text.content).toBe("ሰላም Ethiopia");

    fireEvent.change(screen.getByLabelText("Weight"), { target: { value: "800" } });
    const weighted = useEditorStore
      .getState()
      .document!.spreads.flatMap((spread) => spread.elements)
      .find((element) => element.id === id);
    if (weighted?.type === "text") expect(weighted.style.weight).toBe(800);
  });
});
