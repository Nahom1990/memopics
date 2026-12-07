"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";

import {
  editorFontCategories,
  editorFontPreviewText,
  editorFonts,
  ethiopicFontPreviewText,
  fontCssStack,
  type EditorFont,
  type EditorFontCategory,
} from "./editor-fonts";

function LazyFontPreview({ font }: { font: EditorFont }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <span
      ref={ref}
      className="block truncate text-base leading-tight text-ink-900"
      style={visible ? { fontFamily: fontCssStack(font.id) } : undefined}
      lang={font.category === "Ethiopic" ? "am" : "en"}
    >
      {font.category === "Ethiopic" ? ethiopicFontPreviewText : editorFontPreviewText}
    </span>
  );
}

export function FontPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (fontId: string) => void;
}) {
  const t = useCopy("editor");
  const [query, setQuery] = useState("");
  const [ethiopicOnly, setEthiopicOnly] = useState(false);
  const [activeCategory, setActiveCategory] = useState<EditorFontCategory | "all">("all");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return editorFonts.filter((font) => {
      if (ethiopicOnly && font.category !== "Ethiopic") return false;
      if (activeCategory !== "all" && font.category !== activeCategory) return false;
      if (!needle) return true;
      return (
        font.label.toLowerCase().includes(needle) ||
        font.category.toLowerCase().includes(needle) ||
        font.licence.toLowerCase().includes(needle)
      );
    });
  }, [activeCategory, ethiopicOnly, query]);

  const groups = useMemo(
    () =>
      editorFontCategories
        .map((category) => ({
          category,
          fonts: filtered.filter((font) => font.category === category),
        }))
        .filter((group) => group.fonts.length > 0),
    [filtered],
  );

  return (
    <div className="space-y-2">
      <div className="flex gap-1.5">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("fontSearchPlaceholder")}
          aria-label={t("fontSearch")}
          className="min-h-8 min-w-0 flex-1 rounded-md border border-line bg-surface-raised px-2 text-xs text-ink-900"
        />
        <button
          type="button"
          aria-pressed={ethiopicOnly}
          onClick={() => {
            setEthiopicOnly((current) => !current);
            setActiveCategory("all");
          }}
          className={`min-h-8 shrink-0 rounded-md border px-2 text-[11px] font-semibold ${
            ethiopicOnly
              ? "border-brand-700 bg-brand-700 text-white"
              : "border-line bg-surface-raised text-ink-700"
          }`}
        >
          {t("amharicFilter")}
        </button>
      </div>
      <div className="flex flex-wrap gap-1" aria-label={t("fontCategories")}>
        <button
          type="button"
          aria-pressed={activeCategory === "all" && !ethiopicOnly}
          onClick={() => {
            setActiveCategory("all");
            setEthiopicOnly(false);
          }}
          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
            activeCategory === "all" && !ethiopicOnly
              ? "border-brand-700 bg-brand-50 text-brand-800"
              : "border-line text-ink-600"
          }`}
        >
          {t("allFonts")}
        </button>
        {editorFontCategories.map((category) => (
          <button
            key={category}
            type="button"
            aria-pressed={activeCategory === category && !ethiopicOnly}
            onClick={() => {
              setActiveCategory(category);
              setEthiopicOnly(false);
            }}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              activeCategory === category && !ethiopicOnly
                ? "border-brand-700 bg-brand-50 text-brand-800"
                : "border-line text-ink-600"
            }`}
          >
            {t(`fontCategory_${category}`)}
          </button>
        ))}
      </div>
      <p className="text-[10px] text-ink-500" aria-live="polite">
        {t("fontCount", { count: filtered.length })}
      </p>
      <div className="max-h-64 space-y-3 overflow-y-auto rounded-md border border-line bg-surface-raised p-2">
        {groups.length === 0 ? (
          <p className="p-2 text-xs text-ink-600">{t("noFonts")}</p>
        ) : (
          groups.map((group) => (
            <section key={group.category} aria-labelledby={`font-group-${group.category}`}>
              <h3
                id={`font-group-${group.category}`}
                className="sticky top-0 z-10 bg-surface-raised px-1 py-1 text-[10px] font-bold uppercase tracking-wide text-ink-500"
              >
                {t(`fontCategory_${group.category}`)}
              </h3>
              <div className="space-y-1">
                {group.fonts.map((font) => {
                  const selected = font.id === value;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onChange(font.id)}
                      className={`block w-full rounded-md border px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                        selected
                          ? "border-brand-700 bg-brand-50"
                          : "border-transparent hover:border-line hover:bg-surface-muted"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-semibold text-ink-800">
                          {font.label}
                        </span>
                        <span className="shrink-0 text-[9px] uppercase tracking-wide text-ink-600">
                          {font.category === "Ethiopic" ? t("ethiopicBadge") : font.category}
                        </span>
                      </span>
                      <LazyFontPreview font={font} />
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
