import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@photobook/ui";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

export const metadata = {
  title: "Sign-in problem",
  robots: { index: false, follow: false },
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ error }, t] = await Promise.all([searchParams, getTranslations("auth")]);

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-gutter py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t("errorTitle")}</CardTitle>
          <CardDescription>{t("errorBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? <p className="mb-4 text-sm text-ink-700">{t("reference", { error })}</p> : null}
          <Link className="text-sm underline decoration-line underline-offset-4" href="/signin">
            {t("tryAgain")}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
