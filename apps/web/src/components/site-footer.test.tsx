// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SiteSettings } from "@/lib/site-settings";

import { SiteFooter } from "./site-footer";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const labels: Record<string, Record<string, string>> = {
  footer: {
    explore: "Explore",
    legal: "Legal",
    social: "Follow",
    contact: "Contact",
    rights: "© {year} {brand}. All rights reserved.",
    draftNote: "Legal pages are drafts pending review.",
    privacy: "Privacy",
    terms: "Terms",
    cookies: "Cookies",
    imprint: "Imprint",
    note: "A small studio for photographs.",
  },
  nav: { home: "Home", faq: "FAQ", about: "About" },
  a11y: { opensNewTab: "opens in a new tab" },
};

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) => {
    return (key: string, values?: Record<string, string | number>) => {
      let value = labels[namespace]?.[key] ?? key;
      for (const [name, replacement] of Object.entries(values ?? {})) {
        value = value.replaceAll(`{${name}}`, String(replacement));
      }
      return value;
    };
  },
}));

const baseSettings: SiteSettings = {
  brand: {
    name: "Luma",
    primarySlogan: "Life, in pages.",
    secondarySlogan: "Moments into memories.",
  },
  currency: { code: "ETB", locale: "en-ET" },
  contactEmail: undefined,
  socials: [],
};

afterEach(cleanup);

describe("SiteFooter", () => {
  it("renders no social section when every URL is empty", async () => {
    render(await SiteFooter({ settings: baseSettings }));

    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.queryByText("Follow")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /instagram/i })).not.toBeInTheDocument();
    expect(screen.getByText("Moments into memories.")).toBeInTheDocument();
  });

  it("renders only configured socials when all are set", async () => {
    const settings: SiteSettings = {
      ...baseSettings,
      contactEmail: "hello@example.com",
      socials: [
        { key: "tiktok", label: "TikTok", href: "https://tiktok.example/luma" },
        { key: "instagram", label: "Instagram", href: "https://instagram.example/luma" },
        { key: "facebook", label: "Facebook", href: "https://facebook.example/luma" },
        { key: "whatsapp", label: "WhatsApp", href: "https://wa.example/luma" },
        { key: "telegram", label: "Telegram", href: "https://t.me/luma" },
        { key: "youtube", label: "YouTube", href: "https://youtube.example/luma" },
        { key: "pinterest", label: "Pinterest", href: "https://pinterest.example/luma" },
      ],
    };

    render(await SiteFooter({ settings }));

    expect(screen.getByText("Follow")).toBeInTheDocument();
    for (const social of settings.socials) {
      const link = screen.getByRole("link", { name: new RegExp(social.label, "i") });
      expect(link).toHaveAttribute("href", social.href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noreferrer noopener");
    }
    expect(screen.getByRole("link", { name: /contact/i })).toHaveAttribute(
      "href",
      "mailto:hello@example.com",
    );
  });
});
