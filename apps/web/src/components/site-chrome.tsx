"use client";

import { usePathname } from "next/navigation";

/**
 * The admin area has its own shell. Keep the root document and providers, but
 * hide the customer header, footer, skip link and cookie banner on /admin.
 */
export function SiteChrome({
  header,
  footer,
  utilities,
  skipLink,
  children,
}: {
  header: React.ReactNode;
  footer: React.ReactNode;
  utilities: React.ReactNode;
  skipLink: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const admin = pathname.startsWith("/admin");

  if (admin) {
    return (
      <main id="main" tabIndex={-1} className="min-h-dvh">
        {children}
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-md focus:bg-surface-raised focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lift"
      >
        {skipLink}
      </a>
      {header}
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      {footer}
      {utilities}
    </div>
  );
}
