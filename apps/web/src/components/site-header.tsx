"use client";

import { ArrowRightIcon, Button, CloseIcon, MenuIcon } from "@photobook/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useCopy } from "./client-copy";
import { ButtonLink } from "./button-link";

interface SessionUser {
  name: string | null;
  email: string;
}

const navItems = [
  { href: "/", key: "home" as const },
  { href: "/projects", key: "projects" as const },
  { href: "/orders", key: "orders" as const },
  { href: "/faq", key: "faq" as const },
  { href: "/about", key: "about" as const },
];

function AccountEntry({ compact = false }: { compact?: boolean }) {
  const t = useCopy("nav");
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/session", { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: unknown) => {
        if (cancelled) return;
        const session = (payload as { session?: { kind?: string; user?: SessionUser } } | null)
          ?.session;
        if (session?.kind === "user" && session.user) {
          setUser({ name: session.user.name, email: session.user.email });
        }
      })
      .catch(() => {
        // Header account state is progressive. A failed probe leaves Sign in visible.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!user) {
    return (
      <Link
        href="/signin"
        className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-ink-700 transition-colors hover:bg-white/60 hover:text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
      >
        {t("signIn")}
      </Link>
    );
  }

  const initial = (user.name ?? user.email).slice(0, 1).toUpperCase();

  return (
    <Link
      href="/account"
      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface-raised py-1 pl-1 pr-3 text-sm font-medium text-ink-800 transition-colors hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
    >
      <span className="sr-only">{t("account")}: </span>
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 font-serif text-sm font-semibold text-brand-800">
        {initial}
      </span>
      {compact ? null : <span className="max-w-28 truncate">{user.name ?? user.email}</span>}
    </Link>
  );
}

function MobileMenu({ brand }: { brand: string }) {
  const t = useCopy("nav");
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const panel = panelRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? []);

    focusable()[0]?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, [open]);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t("menu")}
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen(true)}
      >
        <MenuIcon className="h-5 w-5" />
      </Button>

      {open ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label={t("close")}
            className="absolute inset-0 bg-ink-950/50 backdrop-blur-[2px]"
            onClick={() => setOpen(false)}
          />
          <div
            id="mobile-menu"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={t("menu")}
            className="absolute inset-y-0 right-0 flex w-[min(92vw,24rem)] flex-col gap-4 overflow-y-auto border-l border-line bg-surface-warm p-6 shadow-lift"
          >
            <div className="flex items-start justify-between gap-4">
              <p className="font-serif text-3xl font-semibold text-ink-950">{brand}</p>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("close")}
                onClick={() => setOpen(false)}
              >
                <CloseIcon className="h-5 w-5" />
              </Button>
            </div>
            <nav aria-label={t("mobile")} className="mt-2 flex flex-col">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="border-b border-line py-4 font-serif text-2xl text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  {t(item.key)}
                </Link>
              ))}
              <Link
                href="/account"
                onClick={() => setOpen(false)}
                className="border-b border-line py-4 text-sm font-medium text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                {t("account")}
              </Link>
            </nav>
            <ButtonLink
              href="/start"
              size="lg"
              className="mt-4 w-full"
              onClick={() => setOpen(false)}
            >
              {t("start")}
              <ArrowRightIcon className="h-4 w-4" />
            </ButtonLink>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function SiteHeader({ brand }: { brand: string }) {
  const t = useCopy("nav");
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-surface-warm/90 backdrop-blur">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-5 px-gutter">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-serif text-2xl font-semibold tracking-tight text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          {brand}
          <span className="mt-2 h-1.5 w-1.5 rounded-full bg-brand-500" aria-hidden="true" />
        </Link>

        <nav aria-label={t("primary")} className="hidden items-center gap-1 md:flex">
          {navItems.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={item.href === "/orders" || item.href === "/projects" ? false : null}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                  active
                    ? "bg-white/70 text-ink-950"
                    : "text-ink-700 hover:bg-white/60 hover:text-ink-950"
                }`}
              >
                {t(item.key)}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <AccountEntry />
          <ButtonLink href="/start">
            {t("start")}
            <ArrowRightIcon className="h-4 w-4" />
          </ButtonLink>
        </div>

        <div className="flex items-center gap-1 md:hidden">
          <AccountEntry compact />
          <MobileMenu brand={brand} />
        </div>
      </div>
    </header>
  );
}
