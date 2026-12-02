import { ArrowRightIcon } from "@photobook/ui";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import type { SiteSettings } from "@/lib/site-settings";

import { SocialLinks } from "./social-links";

const navItems = [
  { href: "/", key: "home" as const },
  { href: "/faq", key: "faq" as const },
  { href: "/about", key: "about" as const },
];

const legalItems = ["privacy", "terms", "cookies", "imprint"] as const;

export async function SiteFooter({ settings }: { settings: SiteSettings }) {
  const t = await getTranslations("footer");
  const nav = await getTranslations("nav");
  const a11y = await getTranslations("a11y");
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t border-white/10 bg-ink-950 text-surface-warm">
      <div className="mx-auto grid max-w-7xl gap-12 px-gutter py-14 md:grid-cols-[1.3fr_0.7fr_0.7fr] md:py-20">
        <div className="max-w-sm space-y-5">
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-serif text-3xl font-semibold"
          >
            {settings.brand.name}
            <span className="mt-2 h-1.5 w-1.5 rounded-full bg-brand-400" aria-hidden="true" />
          </Link>
          <p className="font-serif text-2xl leading-tight text-surface-warm/85">
            {settings.brand.secondarySlogan}
          </p>
          <p className="text-sm leading-relaxed text-surface-warm/60">
            {settings.brand.primarySlogan} {t("note")}
          </p>
          {settings.contactEmail ? (
            <a
              href={`mailto:${settings.contactEmail}`}
              className="inline-flex min-h-11 items-center gap-2 text-sm text-brand-200 underline decoration-brand-200/40 underline-offset-4 hover:decoration-brand-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              {t("contact")}
              <ArrowRightIcon className="h-4 w-4" />
            </a>
          ) : null}
        </div>

        <nav aria-label={t("explore")} className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-surface-warm/60">
            {t("explore")}
          </h2>
          <ul className="space-y-1">
            {navItems.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex min-h-11 items-center text-sm text-surface-warm/80 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                  {nav(item.key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-8">
          <nav aria-label={t("legal")} className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-surface-warm/60">
              {t("legal")}
            </h2>
            <ul className="space-y-1">
              {legalItems.map((item) => (
                <li key={item}>
                  <Link
                    href={`/legal/${item}`}
                    className="inline-flex min-h-11 items-center text-sm text-surface-warm/80 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    {t(item)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {settings.socials.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-surface-warm/60">
                {t("social")}
              </h2>
              <SocialLinks
                socials={settings.socials}
                label={t("social")}
                newTabLabel={a11y("opensNewTab")}
                className="flex flex-wrap gap-x-4 gap-y-1"
              />
            </div>
          ) : null}
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-gutter py-5 text-xs text-surface-warm/50 sm:flex-row sm:items-center sm:justify-between">
          <p>{t("rights", { year, brand: settings.brand.name })}</p>
          <p>{t("draftNote")}</p>
        </div>
      </div>
    </footer>
  );
}
