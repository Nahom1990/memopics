import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Chip,
} from "@photobook/ui";

import { siteConfig } from "@/lib/site";

const series = ["Travel", "Romance", "Family", "Gifts", "Moments"];

const journey = [
  {
    title: "Choose a starting point",
    description:
      "Pick a curated series or start from a blank book. Every template can be reshaped.",
  },
  {
    title: "Design at your pace",
    description:
      "Upload in batches, arrange spreads, write captions and preview the finished book.",
  },
  {
    title: "Approve, print, receive",
    description:
      "Check a page-by-page proof, approve it, and the studio prints and binds your copy.",
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-gutter">
      <header className="flex items-center justify-between gap-4 py-6">
        <a href="/" className="font-serif text-xl font-semibold tracking-tight text-ink-950">
          {siteConfig.name}
        </a>
        <a
          href="/api/health"
          className="rounded-md px-2 py-1 text-sm text-ink-700 underline decoration-line underline-offset-4 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
        >
          System status
        </a>
      </header>

      <section className="grid gap-12 py-section lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
        <div className="space-y-6">
          <p className="text-sm font-medium uppercase tracking-[0.22em] text-brand-700">
            Photo books, made slowly
          </p>
          <h1 className="max-w-3xl font-serif text-4xl font-semibold leading-[1.05] tracking-tight text-ink-950 sm:text-5xl lg:text-6xl">
            Your memories, bound with care.
          </h1>
          <p className="max-w-prose text-lg text-ink-700">
            A quiet, considered place to turn the photos you already have into a book you will keep.
            Design it yourself, or let a smart first draft do the arranging.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <a href="#journey">See how it works</a>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <a href="/api/health">Check system health</a>
            </Button>
          </div>
          <div
            className="flex flex-wrap gap-2 pt-2"
            role="group"
            aria-label="Example template series"
          >
            <Chip selected>All</Chip>
            {series.map((name) => (
              <Chip key={name}>{name}</Chip>
            ))}
          </div>
        </div>

        <Card className="overflow-hidden">
          <div
            aria-hidden="true"
            className="h-36 bg-gradient-to-br from-brand-200 via-brand-100 to-surface-muted"
          />
          <CardHeader>
            <CardTitle>Foundations are in place</CardTitle>
            <CardDescription>
              Phase 0 sets up the monorepo, design system, health checks and quality gates.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm text-ink-700">
              <li>Typed monorepo with strict TypeScript and CI</li>
              <li>Accessible Radix component foundation</li>
              <li>Web, API, worker and AI health endpoints</li>
              <li>Local Postgres, Redis, MinIO and Mailpit</li>
            </ul>
          </CardContent>
        </Card>
      </section>

      <section
        id="journey"
        className="border-t border-line py-section"
        aria-labelledby="journey-title"
      >
        <div className="max-w-2xl space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.22em] text-brand-700">
            The whole journey
          </p>
          <h2
            id="journey-title"
            className="font-serif text-3xl font-semibold text-ink-950 sm:text-4xl"
          >
            From camera roll to a book on the shelf.
          </h2>
        </div>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {journey.map((step, index) => (
            <Card key={step.title}>
              <CardHeader>
                <p className="text-sm font-medium text-brand-700">Step {index + 1}</p>
                <CardTitle>{step.title}</CardTitle>
                <CardDescription>{step.description}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <footer className="mt-auto flex flex-col gap-4 border-t border-line py-8 text-sm text-ink-700 sm:flex-row sm:items-center sm:justify-between">
        <p>
          © {new Date().getFullYear()} {siteConfig.name}. Placeholder brand for owner review.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          {siteConfig.socials.map((social) => (
            <a
              key={social.label}
              href={social.href}
              className="underline decoration-line underline-offset-4 hover:text-brand-700"
              rel="noreferrer noopener"
              target="_blank"
            >
              {social.label}
            </a>
          ))}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="underline decoration-line underline-offset-4 hover:text-brand-700"
          >
            Contact
          </a>
        </div>
      </footer>
    </div>
  );
}
