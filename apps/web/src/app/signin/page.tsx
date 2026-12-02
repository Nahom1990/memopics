import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@photobook/ui";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { signIn } from "@/auth";
import { serverEnv } from "@/env";

export const metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

const emailSchema = z.email();

async function signInWithEmail(formData: FormData) {
  "use server";
  const parsed = emailSchema.safeParse(String(formData.get("email") ?? "").trim());
  if (!parsed.success) {
    return;
  }
  await signIn("email", { email: parsed.data, redirectTo: "/" });
}

async function signInWithGoogle() {
  "use server";
  await signIn("google", { redirectTo: "/" });
}

export default async function SignInPage() {
  const t = await getTranslations("auth");

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-gutter py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t("signInTitle")}</CardTitle>
          <CardDescription>{t("signInBody")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form action={signInWithEmail} className="space-y-3">
            <label className="block text-sm font-medium text-ink-800" htmlFor="email">
              {t("emailLabel")}
            </label>
            <input
              className="w-full rounded-md border border-line bg-surface-raised px-3 py-2 text-ink-950 outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder={t("emailPlaceholder")}
            />
            <Button type="submit" className="w-full">
              {t("emailButton")}
            </Button>
          </form>
          {serverEnv.GOOGLE_CLIENT_ID ? (
            <>
              <div className="flex items-center gap-3 text-xs uppercase tracking-[0.18em] text-ink-500">
                <span className="h-px flex-1 bg-line" />
                {t("or")}
                <span className="h-px flex-1 bg-line" />
              </div>
              <form action={signInWithGoogle}>
                <Button type="submit" variant="secondary" className="w-full">
                  {t("googleButton")}
                </Button>
              </form>
            </>
          ) : null}
          <p className="text-xs leading-relaxed text-ink-600">{t("legalNote")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
