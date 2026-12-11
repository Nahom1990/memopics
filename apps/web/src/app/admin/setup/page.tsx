import { Card } from "@photobook/ui";
import Link from "next/link";

export const metadata = {
  title: "Admin setup",
  robots: { index: false, follow: false, nocache: true },
};

export default async function AdminSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Card className="p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
          Admin setup
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-ink-950">
          {error ? "This setup link is not valid" : "Open your one-time setup link"}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-700">
          {error
            ? "The link was already used, expired, or was copied incorrectly. Ask an existing admin to invite you, or run the bootstrap command again on the server if no admin exists."
            : "The bootstrap command prints a single-use link. Open it on the same deployment, then enrol an authenticator. Links expire after 30 minutes by default."}
        </p>
        <Link
          href="/signin?callbackUrl=/admin"
          className="mt-6 inline-flex min-h-11 items-center rounded-md bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          Go to sign in
        </Link>
      </Card>
    </div>
  );
}
