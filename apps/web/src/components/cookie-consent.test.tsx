// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CookieConsent } from "./cookie-consent";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("./client-copy", () => ({
  useCopy: () => (key: string) =>
    ({
      title: "A short note on cookies",
      body: "We only use essential cookies. No analytics are loaded.",
      accept: "Essential cookies only",
      policy: "Read the cookie notice",
    })[key] ?? key,
}));

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(cleanup);

describe("CookieConsent", () => {
  it("defaults to essential cookies only and remembers dismissal", () => {
    render(<CookieConsent />);

    expect(
      screen.getByRole("complementary", { name: "A short note on cookies" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Essential cookies only" }));

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("luma.cookie-consent")).toBe("essential");
  });

  it("stays hidden when consent was already stored", () => {
    window.localStorage.setItem("luma.cookie-consent", "essential");
    render(<CookieConsent />);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });
});
