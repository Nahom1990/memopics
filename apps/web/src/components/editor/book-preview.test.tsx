// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { createStarterDocument } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

describe("book preview", () => {
  it("portals the full-screen preview out of the editor and navigates spreads", async () => {
    const book = createStarterDocument({
      projectId: "project-test",
      title: "Preview test",
      config,
      photos: [{ id: "photo-0", width: 2400, height: 1600, dpi: 300 }],
      now: "2026-12-04T00:00:00.000Z",
    });
    const host = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(host);

    render(
      <ClientCopyProvider messages={messages}>
        <div data-testid="editor-header">
          <BookPreview
            document={book}
            photos={{ "photo-0": "https://example.test/photo.jpg" }}
            title="Preview test"
            onClose={() => {}}
          />
        </div>
      </ClientCopyProvider>,
      { container: host },
    );

    const dialog = await screen.findByRole("dialog", { name: "Preview of Preview test" });
    expect(dialog.parentElement).toBe(globalThis.document.body);
    expect(screen.getByText(/Front cover/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next spread" }));
    expect(screen.getByText(/Spread 1/)).toBeInTheDocument();
    expect(screen.getByText(/Page 2 of/)).toBeInTheDocument();
  });

  it("flips storefront covers front first and back last without a spine page", async () => {
    const book = createStarterDocument({
      projectId: "project-storefront",
      title: "Storefront test",
      config,
      photos: [],
      now: "2026-12-14T00:00:00.000Z",
    });
    render(
      <ClientCopyProvider messages={messages}>
        <BookPreview
          document={book}
          photos={{}}
          title="Storefront test"
          onClose={() => {}}
          storefront
        />
      </ClientCopyProvider>,
    );

    expect(await screen.findByText(/Front cover/)).toBeInTheDocument();
    expect(screen.queryByText(/Spine/)).not.toBeInTheDocument();
    for (let index = 0; index <= book.spreads.length; index += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Next spread" }));
    }
    expect(await screen.findByRole("status", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next spread" })).toBeDisabled();
    expect(screen.getByText(/Page 6 of 6/)).toBeInTheDocument();
    expect(screen.queryByText(/Spine/)).not.toBeInTheDocument();
  });

  it("shows a loading surface instead of a blank preview", async () => {
    const book = createStarterDocument({
      projectId: "project-test",
      title: "Preview loading",
      config,
      photos: [],
      now: "2026-12-04T00:00:00.000Z",
    });
    render(
      <ClientCopyProvider messages={messages}>
        <BookPreview document={book} photos={{}} title="Preview loading" onClose={() => {}} />
      </ClientCopyProvider>,
    );

    expect(await screen.findByRole("status", { name: "Front cover" })).toBeInTheDocument();
  });
});
