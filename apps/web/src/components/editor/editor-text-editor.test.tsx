// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { textElement } from "@photobook/document";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EditorTextEditor } from "./editor-text-editor";

afterEach(cleanup);

describe("inline text editor", () => {
  it("pastes plain text, commits on Escape, and finishes editing", () => {
    const onCommit = vi.fn();
    const onFinish = vi.fn();
    render(
      <EditorTextEditor
        element={textElement({ content: "", x: 10, y: 10, w: 80, h: 22 })}
        scale={1}
        contentX={0}
        contentY={0}
        pan={{ x: 0, y: 0 }}
        color="#1f2937"
        caret={null}
        onCommit={onCommit}
        onFinish={onFinish}
      />,
    );

    const textarea = screen.getByLabelText("Edit text on canvas");
    fireEvent.paste(textarea, {
      clipboardData: {
        getData: (type: string) => (type === "text/html" ? "<b>Bold</b>" : ""),
      },
    });
    expect(textarea).toHaveValue("Bold");

    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(onCommit).toHaveBeenCalledWith("Bold", expect.any(Number));
    expect(onFinish).toHaveBeenCalled();
  });

  it("grows an auto-fit box as the text wraps", async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "scrollHeight");
    Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", {
      configurable: true,
      get: () => 80,
    });

    render(
      <EditorTextEditor
        element={textElement({
          content: "A longer line of text",
          x: 10,
          y: 10,
          w: 80,
          h: 22,
          style: { autoFit: true },
        })}
        scale={1}
        contentX={0}
        contentY={0}
        pan={{ x: 0, y: 0 }}
        color="#1f2937"
        caret={null}
        onCommit={() => {}}
        onFinish={() => {}}
      />,
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Edit text on canvas")).toHaveStyle({ height: "82px" }),
    );

    if (original) Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", original);
  });
});
