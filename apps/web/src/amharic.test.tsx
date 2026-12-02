// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { tokens } from "@photobook/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../messages/en.json";

afterEach(cleanup);

describe("Amharic typography readiness", () => {
  it("keeps Ethiopic fallbacks in the design token font stacks", () => {
    expect(tokens.fontFamily.sans).toContain("var(--font-noto-sans-ethiopic)");
    expect(tokens.fontFamily.serif).toContain("var(--font-noto-serif-ethiopic)");
  });

  it("carries a Ge'ez sample string in the i18n catalogue and renders it with lang=am", () => {
    expect(messages.about.amharicSample).toMatch(/[\u1200-\u137f]/);
    render(
      <p lang="am" className="font-serif">
        {messages.about.amharicSample}
      </p>,
    );
    const sample = screen.getByText(messages.about.amharicSample);
    expect(sample).toHaveAttribute("lang", "am");
    expect(sample).toHaveClass("font-serif");
  });
});
