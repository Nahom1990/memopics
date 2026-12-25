"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/admin", label: "Dashboard", adminOnly: false },
  { href: "/admin/orders", label: "Orders", adminOnly: false },
  { href: "/admin/templates", label: "Templates", adminOnly: false },
  { href: "/admin/catalog", label: "Catalog groups", adminOnly: false },
  { href: "/admin/pricing", label: "Pricing", adminOnly: false },
  { href: "/admin/assets", label: "Assets", adminOnly: false },
  { href: "/admin/projects", label: "Projects", adminOnly: false },
  { href: "/admin/settings/print", label: "Print settings", adminOnly: true },
  { href: "/admin/settings/payment", label: "Payment settings", adminOnly: true },
  { href: "/admin/users", label: "Users", adminOnly: true },
  { href: "/admin/audit", label: "Audit log", adminOnly: true },
] as const;

const labels: Record<string, string> = {
  admin: "Admin",
  orders: "Orders",
  "order-sheet": "Order sheet",
  production: "Production copy",
  templates: "Templates",
  catalog: "Catalog groups",
  pricing: "Pricing",
  assets: "Assets",
  projects: "Projects",
  users: "Users",
  audit: "Audit log",
  settings: "Settings",
  print: "Print settings",
  payment: "Payment settings",
  invite: "Invitation",
};

function active(pathname: string, href: string): boolean {
  return href === "/admin" ? pathname === href : pathname.startsWith(href);
}

export function AdminSidebar({ role }: { role: "designer" | "admin" }) {
  const pathname = usePathname();
  const visible = items.filter((item) => !item.adminOnly || role === "admin");

  return (
    <>
      <nav
        aria-label="Admin sections"
        className="flex gap-1 overflow-x-auto border-b border-line bg-surface-raised px-3 py-2 md:hidden"
      >
        {visible.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active(pathname, item.href) ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
              active(pathname, item.href)
                ? "bg-brand-700 text-white"
                : "text-ink-700 hover:bg-surface-muted"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <aside className="hidden w-64 shrink-0 border-r border-line bg-surface-raised md:block">
        <div className="sticky top-0 flex min-h-dvh flex-col p-4">
          <Link href="/admin" className="px-3 py-2 font-serif text-2xl font-semibold text-ink-950">
            Luma <span className="font-sans text-sm font-medium text-ink-500">admin</span>
          </Link>
          <nav aria-label="Admin sections" className="mt-4 flex flex-col gap-1">
            {visible.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active(pathname, item.href) ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                  active(pathname, item.href)
                    ? "bg-brand-700 text-white"
                    : "text-ink-700 hover:bg-surface-muted"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <p className="mt-auto rounded-lg border border-line bg-surface-warm p-3 text-xs leading-relaxed text-ink-600">
            Staff actions are audited. Sensitive changes ask for a fresh authenticator code.
          </p>
        </div>
      </aside>
    </>
  );
}

export function AdminBreadcrumbs() {
  const pathname = usePathname();
  const parts = pathname.split("/").filter(Boolean);

  return (
    <nav aria-label="Breadcrumb" className="text-xs text-ink-600">
      <ol className="flex flex-wrap items-center gap-1.5">
        {parts.map((part, index) => {
          const href = `/${parts.slice(0, index + 1).join("/")}`;
          const last = index === parts.length - 1;
          return (
            <li key={href} className="flex items-center gap-1.5">
              {index > 0 ? <span aria-hidden="true">/</span> : null}
              {last ? (
                <span aria-current="page">{labels[part] ?? part}</span>
              ) : (
                <Link href={href} className="underline decoration-line underline-offset-2">
                  {labels[part] ?? part}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
