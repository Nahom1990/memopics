// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { createStarterDocument } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ClientCopyProvider } from "@/components/client-copy";
import messages from "../../../messages/en.json";

import { BookPreview } from "./book-preview";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 8,
};

beforeAll(() => {
  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

afterEach(cleanup);

function renderPreview(
  book: ReturnType<typeof createStarterDocument>,
  overrides: Partial<{
    photos: Record<string, string | null>;
    title: string;
    onClose: () => void;
    storefront: boolean;
  }> = {},
) {
  const host = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(host);
  return render(
    <ClientCopyProvider messages={messages}>
      <div data-testid="editor-header">
        <BookPreview
          document={book}
          photos={overrides.photos ?? {}}
          title={overrides.title ?? "Preview test"}
          onClose={overrides.onClose ?? (() => {})}
          {...(overrides.storefront !== undefined ? { storefront: overrides.storefront } : {})}
        />
      </div>
    </ClientCopyProvider>,
    { container: host },
  );
}

describe("book viewer", () => {
  it("portals the full-screen viewer out of the editor and navigates spreads", async () => {
    const book = createStarterDocument({
      projectId: "project-test",
      title: "Preview test",
      config,
      photos: [{ id: "photo-0", width: 2400, height: 1600, dpi: 300 }],
      now: "2026-12-04T00:00:00.000Z",
    });
    renderPreview(book, { photos: { "photo-0": "https://example.test/photo.jpg" } });

    const dialog = await screen.findByRole("dialog", { name: "Preview of Preview test" });
    expect(dialog.parentElement).toBe(globalThis.document.body);
    expect(dialog).toHaveAttribute("data-viewer-state", "front");
    expect(dialog).toHaveAttribute("data-shift-mm", "-100");

    const label = await screen.findByRole("button", {
      name: "Choose a page, currently Front cover",
    });
    expect(label).toBeInTheDocument();
    expect(dialog.querySelector("[data-book-viewer-live]")).toHaveTextContent("Front cover");

    fireEvent.click(screen.getByRole("button", { name: "Next spread" }));
    await waitFor(() => expect(dialog).toHaveAttribute("data-viewer-state", "spread-0"));
    expect(
      screen.getByRole("button", { name: "Choose a page, currently Pages 1–2" }),
    ).toBeInTheDocument();
    expect(dialog.querySelector("[data-book-viewer-live]")).toHaveTextContent("Pages 1 to 2 of 8");
    expect(screen.getByText("2 of 6")).toBeInTheDocument();
  });

  it("flips storefront covers front first and back last without a spine page", async () => {
    const book = createStarterDocument({
      projectId: "project-storefront",
      title: "Storefront test",
      config,
      photos: [],
      now: "2026-12-14T00:00:00.000Z",
    });
    renderPreview(book, { title: "Storefront test", storefront: true });

    const dialog = await screen.findByRole("dialog", { name: "Preview of Storefront test" });
    expect(dialog).toHaveAttribute("data-viewer-state", "front");
    expect(dialog.textContent).not.toMatch(/Spine/);

    for (let index = 0; index <= book.spreads.length; index += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Next spread" }));
    }
    await waitFor(() => expect(dialog).toHaveAttribute("data-viewer-state", "back"));
    expect(
      screen.getByRole("button", { name: "Choose a page, currently Back cover" }),
    ).toBeInTheDocument();
    expect(dialog.querySelector("[data-book-viewer-live]")).toHaveTextContent("Back cover");
    expect(screen.getByRole("button", { name: "Next spread" })).toBeDisabled();
    expect(screen.getByText("6 of 6")).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/Spine/);
  });

  it("shows a loading skeleton instead of a blank preview", async () => {
    const book = createStarterDocument({
      projectId: "project-test",
      title: "Preview loading",
      config,
      photos: [],
      now: "2026-12-04T00:00:00.000Z",
    });
    renderPreview(book, { title: "Preview loading" });

    expect(
      await screen.findByRole("dialog", { name: "Preview of Preview loading" }),
    ).toBeInTheDocument();
    expect(await screen.findByRole("status", { name: "Loading preview" })).toBeInTheDocument();
  });

  it("supports keyboard navigation and Escape to close", async () => {
    const book = createStarterDocument({
      projectId: "project-keyboard",
      title: "Keyboard test",
      config,
      photos: [],
      now: "2026-12-04T00:00:00.000Z",
    });
    const onClose = vi.fn();
    renderPreview(book, { title: "Keyboard test", onClose });
    const dialog = await screen.findByRole("dialog", { name: "Preview of Keyboard test" });

    fireEvent.keyDown(globalThis.document, { key: "ArrowRight" });
    await waitFor(() => expect(dialog).toHaveAttribute("data-viewer-state", "spread-0"));
    fireEvent.keyDown(globalThis.document, { key: "End" });
    await waitFor(() => expect(dialog).toHaveAttribute("data-viewer-state", "back"));
    fireEvent.keyDown(globalThis.document, { key: "Home" });
    await waitFor(() => expect(dialog).toHaveAttribute("data-viewer-state", "front"));
    fireEvent.keyDown(globalThis.document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
