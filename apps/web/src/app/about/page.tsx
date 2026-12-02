import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ApiErrorState } from "@/components/api-error-state";
import { parseAbout, type AboutContent } from "@/lib/about";
import { fetchContent } from "@/lib/content-service";
import { getSiteSettings } from "@/lib/site-settings";

export const revalidate = 600;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: t("aboutTitle"),
    description: t("aboutDescription"),
    alternates: { canonical: "/about" },
    openGraph: {
      title: t("aboutTitle"),
      description: t("aboutDescription"),
      url: "/about",
      type: "website",
    },
  };
}

export default async function AboutPage() {
  const [t, settings, content] = await Promise.all([
    getTranslations("about"),
    getSiteSettings(),
    fetchContent().catch(() => null),
  ]);

  let about: AboutContent | null = null;
  try {
    about = content ? parseAbout(content.about) : null;
  } catch {
    about = null;
  }

  if (!about) {
    return (
      <div className="mx-auto max-w-4xl px-gutter py-16">
        <ApiErrorState compact />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-gutter py-12 sm:py-16">
      <section className="grid gap-8 lg:grid-cols-[1fr_0.8fr] lg:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
            {t("eyebrow")}
          </p>
          <h1 className="mt-4 max-w-3xl font-serif text-5xl font-semibold leading-[1.02] tracking-[-0.02em] text-ink-950 sm:text-6xl lg:text-7xl">
            {about.title ?? settings.brand.primarySlogan}
          </h1>
        </div>
        {about.intro ? (
          <p className="text-base leading-relaxed text-ink-700 sm:text-lg">{about.intro}</p>
        ) : null}
      </section>

      <section
        aria-labelledby="story-title"
        className="mt-16 grid gap-8 border-t border-line pt-10 lg:grid-cols-[0.45fr_1fr]"
      >
        <h2 id="story-title" className="font-serif text-3xl font-semibold text-ink-950">
          {t("storyLabel")}
        </h2>
        <div className="space-y-5 text-base leading-relaxed text-ink-700">
          {about.story.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </section>

      {about.vision ? (
        <section
          aria-labelledby="vision-title"
          className="mt-14 rounded-2xl bg-ink-950 px-6 py-10 text-surface-warm sm:px-10 sm:py-14"
        >
          <h2
            id="vision-title"
            className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-300"
          >
            {t("visionLabel")}
          </h2>
          <p className="mt-5 max-w-4xl font-serif text-3xl leading-tight sm:text-4xl lg:text-5xl">
            {about.vision}
          </p>
        </section>
      ) : null}

      <div className="mt-14 grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
        <section aria-labelledby="values-title">
          <h2 id="values-title" className="font-serif text-3xl font-semibold text-ink-950">
            {t("valuesLabel")}
          </h2>
          <div className="mt-6 space-y-5">
            {about.values.map((value) => (
              <div key={value.title} className="border-t border-line pt-5">
                <h3 className="font-serif text-xl font-semibold text-ink-950">{value.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-700">{value.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="team-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="team-title" className="font-serif text-3xl font-semibold text-ink-950">
              {t("teamLabel")}
            </h2>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
              {t("teamPlaceholder")}
            </p>
          </div>
          {about.teamNotice ? (
            <p className="mt-4 rounded-lg border border-dashed border-brand-300 bg-brand-50/60 p-4 text-sm leading-relaxed text-ink-700">
              {about.teamNotice}
            </p>
          ) : null}
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {about.team.map((member) => (
              <article
                key={member.name}
                className="rounded-xl border border-line bg-surface-raised p-5 shadow-soft"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sage font-serif text-lg font-semibold text-moss">
                  {member.name.slice(0, 1)}
                </div>
                <h3 className="mt-4 font-serif text-xl font-semibold text-ink-950">
                  {member.name}
                </h3>
                <p className="mt-1 text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">
                  {member.role}
                </p>
                {member.bio ? (
                  <p className="mt-3 text-sm leading-relaxed text-ink-700">{member.bio}</p>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      </div>

      <section aria-labelledby="amharic-title" className="mt-14 border-t border-line pt-10">
        <div className="grid gap-6 rounded-xl bg-sage/60 p-6 sm:grid-cols-[0.6fr_1fr] sm:p-8">
          <h2 id="amharic-title" className="font-serif text-2xl font-semibold text-ink-950">
            {t("amharicLabel")}
          </h2>
          <div>
            <p lang="am" className="font-serif text-3xl leading-snug text-ink-950">
              {t("amharicSample")}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-ink-700">{t("amharicNote")}</p>
          </div>
        </div>
      </section>

      <section className="mt-14 border-t border-line pt-8">
        <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-500">
          {settings.brand.primarySlogan}
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-700">
          {about.paragraphs.join(" ")}
        </p>
      </section>
    </div>
  );
}
