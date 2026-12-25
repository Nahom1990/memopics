import { Button } from "@photobook/ui";
import Link from "next/link";

import { signOut } from "@/auth";
import { AdminBreadcrumbs, AdminSidebar } from "@/components/admin/admin-nav";
import { requireStaffShell } from "@/lib/admin-session";

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/signin" });
}

export default async function AdminShellLayout({ children }: { children: React.ReactNode }) {
  const session = await requireStaffShell();

  return (
    <div className="min-h-dvh bg-surface-warm print:bg-white">
      <div className="flex min-h-dvh flex-col md:flex-row">
        <AdminSidebar role={session.role} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-line bg-surface-warm/95 backdrop-blur print:hidden">
            <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
              <div className="min-w-0">
                <AdminBreadcrumbs />
                <p className="mt-1 text-xs text-ink-500">Signed in as {session.email}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex min-h-8 items-center rounded-full border border-brand-300 bg-brand-50 px-3 text-xs font-semibold uppercase tracking-[0.12em] text-brand-800">
                  {session.role}
                </span>
                <Link
                  href="/"
                  className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  View site
                </Link>
                <form action={signOutAction}>
                  <Button type="submit" variant="secondary" size="sm">
                    Sign out
                  </Button>
                </form>
              </div>
            </div>
          </header>
          <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
