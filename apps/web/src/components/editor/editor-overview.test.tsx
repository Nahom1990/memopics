// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { createStarterDocument } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ClientCopyProvider } from "@/components/client-copy";
import messages from "../../../messages/en.json";

import { EditorOverview } from "./editor-overview";
import { useEditorStore } from "./editor-store";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 60,
};

beforeAll(() => {
  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 1200,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => 800,
  });
});

beforeEach(() => {
  useEditorStore.getState().initialize(
    "project-test",
    createStarterDocument({
      projectId: "project-test",
      title: "Overview test",
      config,
      photos: Array.from({ length: 60 }, (_, index) => ({
        id: `photo-${index}`,
        width: 2400,
        height: 1600,
        dpi: 300,
      })),
      now: "2026-12-04T00:00:00.000Z",
    }),
  );
});

afterEach(cleanup);

describe("editor overview workspace", () => {
  it("renders a virtualised grid with page numbers and pre-flight badges", async () => {
    render(
      <ClientCopyProvider messages={messages}>
        <EditorOverview open photoUrls={new Map()} onClose={() => {}} />
      </ClientCopyProvider>,
    );

    const dialog = await screen.findByRole("dialog", { name: "All pages" });
    expect(dialog).toBeInTheDocument();
    const grid = screen.getByRole("grid", { name: "Book pages" });
    expect(grid).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("gridcell").length).toBeGreaterThan(0));
    expect(screen.getAllByRole("gridcell").length).toBeLessThan(31);
    expect(screen.getByText("Cover")).toBeInTheDocument();
    expect(screen.getAllByText(/Pages \d+–\d+|Page \d+/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/critical|warning|Ready/).length).toBeGreaterThan(0);
  });

  it("supports keyboard selection, spacing and opening a spread", async () => {
    const onClose = vi.fn();
    render(
      <ClientCopyProvider messages={messages}>
        <EditorOverview open photoUrls={new Map()} onClose={onClose} />
      </ClientCopyProvider>,
    );

    const grid = await screen.findByRole("grid", { name: "Book pages" });
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "Enter" });
    expect(useEditorStore.getState().view).toEqual({ kind: "interior", index: 0 });
    expect(onClose).toHaveBeenCalled();

    expect(grid.className).toContain("overflow-x-hidden");
    expect(screen.getByText("Comfortable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Less spacing" }));
    expect(screen.getByText("Compact")).toBeInTheDocument();
  });

  it("adds and duplicates spreads from a card menu", async () => {
    const initial = useEditorStore.getState().document!.spreads.length;
    render(
      <ClientCopyProvider messages={messages}>
        <EditorOverview open photoUrls={new Map()} onClose={() => {}} />
      </ClientCopyProvider>,
    );
    await screen.findByRole("dialog", { name: "All pages" });

    fireEvent.click(screen.getByRole("button", { name: "Page actions for Cover" }));
    fireEvent.click(screen.getByRole("button", { name: "Add spread after" }));
    expect(useEditorStore.getState().document!.spreads.length).toBe(initial + 1);

    fireEvent.click(screen.getByRole("button", { name: "Page actions for Spread 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Duplicate spread" }));
    expect(useEditorStore.getState().document!.spreads.length).toBe(initial + 2);
  });
});
