import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@photobook/ui";
import { z } from "zod";

import { signIn } from "@/auth";
import { serverEnv } from "@/env";
import { siteConfig } from "@/lib/site";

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

export default function SignInPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-gutter py-12">
      <a href="/" className="mb-8 font-serif text-xl font-semibold text-ink-950">
        {siteConfig.name}
      </a>
      <Card>
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>
            We will email you a secure link. No password to remember.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form action={signInWithEmail} className="space-y-3">
            <label className="block text-sm font-medium text-ink-800" htmlFor="email">
              Email address
            </label>
            <input
              className="w-full rounded-md border border-line bg-surface-raised px-3 py-2 text-ink-950 outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
            />
            <Button type="submit" className="w-full">
              Email me a sign-in link
            </Button>
          </form>
          {serverEnv.GOOGLE_CLIENT_ID ? (
            <>
              <div className="flex items-center gap-3 text-xs uppercase tracking-[0.18em] text-ink-500">
                <span className="h-px flex-1 bg-line" />
                or
                <span className="h-px flex-1 bg-line" />
              </div>
              <form action={signInWithGoogle}>
                <Button type="submit" variant="secondary" className="w-full">
                  Continue with Google
                </Button>
              </form>
            </>
          ) : null}
          <p className="text-ink-600 text-xs leading-relaxed">
            By signing in you agree to the draft terms. Legal copy is marked DRAFT until the owner
            completes review.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
