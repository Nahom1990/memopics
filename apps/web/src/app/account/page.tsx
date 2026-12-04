import { Button } from "@photobook/ui";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { ButtonLink } from "@/components/button-link";
import { auth, signOut } from "@/auth";

export const metadata: Metadata = {
  title: "Account",
  robots: { index: false, follow: false },
};

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/" });
}

export default async function AccountPage() {
  const [session, t] = await Promise.all([auth(), getTranslations("account")]);

  if (!session?.user) {
    redirect("/signin?callbackUrl=/account");
  }

  return (
    <div className="mx-auto max-w-3xl px-gutter py-16">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
        {t("eyebrow")}
      </p>
      <h1 className="mt-4 font-serif text-4xl font-semibold text-ink-950 sm:text-5xl">
        {t("title")}
      </h1>
      <p className="mt-4 text-base leading-relaxed text-ink-700">{t("body")}</p>

      <dl className="mt-8 grid gap-4 rounded-xl border border-line bg-surface-raised p-6 shadow-soft sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
            {t("email")}
          </dt>
          <dd className="mt-1 text-sm text-ink-900">{session.user.email}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
            {t("role")}
          </dt>
          <dd className="mt-1 text-sm capitalize text-ink-900">{session.user.role}</dd>
        </div>
      </dl>

      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href="/projects">{t("projects")}</ButtonLink>
        <form action={signOutAction}>
          <Button type="submit" variant="secondary">
            {t("signOut")}
          </Button>
        </form>
      </div>
    </div>
  );
}
