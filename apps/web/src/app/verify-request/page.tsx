import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@photobook/ui";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

export const metadata = {
  title: "Check your email",
  robots: { index: false, follow: false },
};

export default async function VerifyRequestPage() {
  const t = await getTranslations("auth");

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-gutter py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t("verifyTitle")}</CardTitle>
          <CardDescription>{t("verifyBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-relaxed text-ink-700">{t("verifySpam")}</p>
          {process.env.NODE_ENV !== "production" ? (
            <p className="mt-3 text-xs leading-relaxed text-ink-500">{t("verifyMailpit")}</p>
          ) : null}
          <Link
            className="mt-6 inline-flex min-h-11 items-center text-sm underline decoration-line underline-offset-4"
            href="/signin"
          >
            {t("differentEmail")}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
