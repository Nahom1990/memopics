import { Button, Card } from "@photobook/ui";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getSignedInSession } from "@/lib/admin-session";

import { acceptInvitationAction } from "./actions";

export const metadata = {
  title: "Accept team invitation",
  robots: { index: false, follow: false, nocache: true },
};

export default async function AcceptInvitationPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ token }, { error }] = await Promise.all([params, searchParams]);
  const session = await getSignedInSession();

  if (!session) {
    const callbackUrl = `/admin/invite/${encodeURIComponent(token)}`;
    redirect(`/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Card className="p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
          Team invitation
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-ink-950">
          Accept designer or admin access
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-700">
          You are signed in as <strong>{session.email}</strong>. Accepting grants the role chosen by
          the admin who invited this address. You will then set up an authenticator before opening
          the admin area.
        </p>
        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}
        <form action={acceptInvitationAction} className="mt-6">
          <input type="hidden" name="token" value={token} />
          <Button type="submit" className="w-full">
            Accept invitation
          </Button>
        </form>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-11 items-center text-sm underline underline-offset-4"
        >
          Not now
        </Link>
      </Card>
    </div>
  );
}
