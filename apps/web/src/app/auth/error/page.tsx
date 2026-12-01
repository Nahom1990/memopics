import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@photobook/ui";

export const metadata = {
  title: "Sign-in problem",
  robots: { index: false, follow: false },
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-gutter py-12">
      <Card>
        <CardHeader>
          <CardTitle>We could not sign you in</CardTitle>
          <CardDescription>The link may have expired or already been used.</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? <p className="mb-4 text-sm text-ink-700">Reference: {error}</p> : null}
          <a className="text-sm underline decoration-line underline-offset-4" href="/signin">
            Try signing in again
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
