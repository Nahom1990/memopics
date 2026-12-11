// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ClientCopyProvider } from "@/components/client-copy";
import messages from "../../../messages/en.json";

import { FontPicker } from "./editor-font-picker";

beforeAll(() => {
  class MockIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
    root = null;
    rootMargin = "";
    thresholds = [];
  }
  vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
});

afterEach(cleanup);

describe("font picker", () => {
  it("groups fonts, searches, and filters to Amharic families", () => {
    render(
      <ClientCopyProvider messages={messages}>
        <FontPicker value="Manrope" onChange={() => {}} />
      </ClientCopyProvider>,
    );

    expect(screen.getByRole("heading", { name: "Serif" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ethiopic" })).toBeInTheDocument();
    expect(screen.getByText("Fraunces")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search fonts"), { target: { value: "Lora" } });
    expect(screen.getByText("Lora")).toBeInTheDocument();
    expect(screen.queryByText("Inter")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search fonts"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Amharic" }));
    expect(screen.getByText("Abyssinica SIL")).toBeInTheDocument();
    expect(screen.getByText("Noto Sans Ethiopic")).toBeInTheDocument();
    expect(screen.queryByText("Inter")).not.toBeInTheDocument();
  });
});
