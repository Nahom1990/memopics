"use client";

import { Button } from "@photobook/ui";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { browserApi } from "@/lib/api-client";
import type { CatalogGroup, TemplateSummary } from "@/lib/catalog-types";

import { CatalogSkeleton } from "./catalog-skeleton";
import { ButtonLink } from "./button-link";
import { useCopy } from "./client-copy";
import { TemplateCard } from "./template-card";

const TemplateQuickView = dynamic(
  () => import("./template-quick-view").then((module) => module.TemplateQuickView),
  { ssr: false },
);

interface TemplateBrowserProps {
  groups: CatalogGroup[];
  initialItems: TemplateSummary[];
  customItems: TemplateSummary[];
  initialGroupSlug: string | null;
  initialSubSlug: string | null;
  currency: string;
  locale: string;
}

interface Selection {
  group: CatalogGroup | null;
  sub: CatalogGroup["children"][number] | null;
}

function resolveSelection(
  groups: CatalogGroup[],
  groupSlug: string | null,
  subSlug: string | null,
): Selection {
  const group = groups.find((item) => item.slug === groupSlug) ?? null;
  const sub = group?.children.find((item) => item.slug === subSlug) ?? null;
  return { group, sub: sub ?? null };
}

function selectionPath(group: CatalogGroup | null, sub: Selection["sub"]): string {
  if (!group) return "/";
  const params = new URLSearchParams({ group: group.slug });
  if (sub) params.set("sub", sub.slug);
  return `/?${params.toString()}`;
}

function mergeShelf(filtered: TemplateSummary[], custom: TemplateSummary[]): TemplateSummary[] {
  const seen = new Set(filtered.map((item) => item.id));
  return [...filtered, ...custom.filter((item) => !seen.has(item.id))];
}

export function TemplateBrowser({
  groups,
  initialItems,
  customItems,
  initialGroupSlug,
  initialSubSlug,
  currency,
  locale,
}: TemplateBrowserProps) {
  const t = useCopy("catalog");
  const [items, setItems] = useState(initialItems);
  const [groupSlug, setGroupSlug] = useState(initialGroupSlug);
  const [subSlug, setSubSlug] = useState(initialSubSlug);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [quickView, setQuickView] = useState<TemplateSummary | null>(null);
  const requestId = useRef(0);

  const selection = resolveSelection(groups, groupSlug, subSlug);
  const regularItems = items.filter((item) => !item.isCustom);
  const visibleCustomItems = items.filter((item) => item.isCustom);

  const load = useCallback(
    async (nextGroupSlug: string | null, nextSubSlug: string | null) => {
      const request = ++requestId.current;
      setLoading(true);
      setError(false);
      try {
        const queryGroup = nextSubSlug ?? nextGroupSlug;
        const { data, response } = await browserApi.GET("/v1/catalog/templates", {
          params: {
            query: { ...(queryGroup ? { group: queryGroup } : {}), limit: 48 },
          },
        });
        if (!response.ok || !data) {
          throw new Error(`Catalog request failed (${response.status})`);
        }
        if (request === requestId.current) {
          setItems(mergeShelf(data.items, customItems));
        }
      } catch {
        if (request === requestId.current) setError(true);
      } finally {
        if (request === requestId.current) setLoading(false);
      }
    },
    [customItems],
  );

  useEffect(() => {
    function onPopState() {
      const params = new URL(window.location.href).searchParams;
      const nextGroupSlug = params.get("group");
      const nextSubSlug = params.get("sub");
      setGroupSlug(nextGroupSlug);
      setSubSlug(nextSubSlug);
      void load(nextGroupSlug, nextSubSlug);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [load]);

  function choose(group: CatalogGroup | null, sub: Selection["sub"] = null) {
    setGroupSlug(group?.slug ?? null);
    setSubSlug(sub?.slug ?? null);
    window.history.replaceState(null, "", selectionPath(group, sub));
    void load(group?.slug ?? null, sub?.slug ?? null);
  }

  return (
    <div id="templates" className="scroll-mt-24">
      <nav aria-label={t("filtersLabel")} className="border-y border-line py-5">
        <ul className="flex flex-wrap gap-2">
          <li>
            <Link
              href="/"
              aria-current={!selection.group ? "true" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                choose(null);
              }}
              className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 ${
                !selection.group
                  ? "border-ink-950 bg-ink-950 text-surface-warm"
                  : "border-line bg-surface-raised text-ink-700 hover:border-brand-300 hover:text-ink-950"
              }`}
            >
              {t("all")}
            </Link>
          </li>
          {groups.map((group) => {
            const active = selection.group?.slug === group.slug && !selection.sub;
            return (
              <li key={group.key}>
                <Link
                  href={selectionPath(group, null)}
                  aria-current={active ? "true" : undefined}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    choose(group);
                  }}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 ${
                    active
                      ? "border-ink-950 bg-ink-950 text-surface-warm"
                      : "border-line bg-surface-raised text-ink-700 hover:border-brand-300 hover:text-ink-950"
                  }`}
                >
                  {group.name}
                  <span className={`text-xs ${active ? "text-surface-warm/60" : "text-ink-500"}`}>
                    {group.templateCount}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>

        {selection.group && selection.group.children.length > 0 ? (
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-ink-500">
              {t("subFiltersLabel")}
            </p>
            <ul className="flex flex-wrap gap-2" aria-label={t("subFiltersLabel")}>
              {selection.group.children.map((sub) => {
                const active = selection.sub?.slug === sub.slug;
                return (
                  <li key={sub.key}>
                    <Link
                      href={selectionPath(selection.group, sub)}
                      aria-current={active ? "true" : undefined}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                          return;
                        event.preventDefault();
                        choose(selection.group, sub);
                      }}
                      className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 ${
                        active
                          ? "border-brand-700 bg-brand-700 text-white"
                          : "border-line bg-transparent text-ink-700 hover:border-brand-300 hover:text-ink-950"
                      }`}
                    >
                      {sub.name}
                      <span className={active ? "text-white/65" : "text-ink-500"}>
                        {sub.templateCount}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </nav>

      <div className="flex flex-col gap-1 py-6 sm:flex-row sm:items-end sm:justify-between">
        <p aria-live="polite" className="text-sm text-ink-600">
          {selection.group
            ? t("resultFor", {
                count: regularItems.length,
                group: selection.sub?.name ?? selection.group.name,
              })
            : t("results", { count: regularItems.length })}
        </p>
        {loading ? <p className="text-xs text-ink-500">{t("loadingBody")}</p> : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-6 flex flex-col gap-3 rounded-lg border border-line bg-surface-muted p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="text-sm font-semibold text-ink-950">{t("errorTitle")}</p>
            <p className="text-sm text-ink-700">{t("errorBody")}</p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void load(groupSlug, subSlug)}
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div role="status">
          <span className="sr-only">{t("loading")}</span>
          <CatalogSkeleton />
        </div>
      ) : (
        <>
          {!error && regularItems.length === 0 ? (
            <div className="mb-8 rounded-xl border border-dashed border-line bg-surface-raised px-6 py-10 text-center">
              <p className="font-serif text-2xl font-semibold text-ink-950">{t("emptyTitle")}</p>
              <p className="mx-auto mt-2 max-w-prose text-sm leading-relaxed text-ink-700">
                {t("emptyBody")}
              </p>
              <ButtonLink
                href="/"
                variant="secondary"
                className="mt-5"
                onClick={(event) => {
                  event.preventDefault();
                  choose(null);
                }}
              >
                {t("emptyAction")}
              </ButtonLink>
            </div>
          ) : null}

          <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {regularItems.map((template) => (
              <TemplateCard
                key={template.id}
                template={template}
                currency={currency}
                locale={locale}
                onQuickView={setQuickView}
              />
            ))}
            {visibleCustomItems.map((template) => (
              <TemplateCard
                key={template.id}
                template={template}
                currency={currency}
                locale={locale}
                onQuickView={setQuickView}
              />
            ))}
          </div>
        </>
      )}

      {quickView ? (
        <TemplateQuickView
          template={quickView}
          currency={currency}
          locale={locale}
          onClose={() => setQuickView(null)}
        />
      ) : null}
    </div>
  );
}
