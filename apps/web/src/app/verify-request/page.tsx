import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@photobook/ui";

export const metadata = {
  title: "Check your email",
  robots: { index: false, follow: false },
};

export default function VerifyRequestPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-gutter py-12">
      <Card>
        <CardHeader>
          <CardTitle>Check your email</CardTitle>
          <CardDescription>
            A sign-in link is on its way. It expires shortly, so use it soon.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-relaxed text-ink-700">
            If you do not see the message, check your spam folder. Local development uses Mailpit at{" "}
            <span className="font-medium">http://localhost:8025</span>.
          </p>
          <a
            className="mt-6 inline-block text-sm underline decoration-line underline-offset-4"
            href="/signin"
          >
            Use a different email
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
