"use client";

import type { ProjectDetail } from "@/lib/project-client";

import { useCopy } from "@/components/client-copy";

import {
  AdjustIcon,
  ImagesIcon,
  LayoutIcon,
  PaletteIcon,
  StickerIcon,
  TemplateIcon,
} from "./editor-icons";
import { EditorAdjustPanel } from "./editor-adjust-panel";
import {
  BackgroundsPanel,
  ImagesPanel,
  LayoutsPanel,
  StickersPanel,
  TemplatesPanel,
} from "./editor-panels";
import { useEditorStore, type EditorPanel } from "./editor-store";

const tabs: Array<{ id: EditorPanel; label: string; icon: typeof ImagesIcon }> = [
  { id: "images", label: "images", icon: ImagesIcon },
  { id: "templates", label: "templates", icon: TemplateIcon },
  { id: "layouts", label: "layouts", icon: LayoutIcon },
  { id: "backgrounds", label: "backgrounds", icon: PaletteIcon },
  { id: "stickers", label: "stickers", icon: StickerIcon },
  { id: "adjust", label: "adjust", icon: AdjustIcon },
];

export function EditorLeftRail({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const panel = useEditorStore((state) => state.panel);
  const setPanel = useEditorStore((state) => state.setPanel);

  return (
    <aside
      className="flex min-h-0 border-r border-line bg-surface-raised"
      aria-label={t("tabsLabel")}
    >
      <div
        role="tablist"
        aria-label={t("tabsLabel")}
        aria-orientation="vertical"
        className="flex w-16 shrink-0 flex-col gap-1 border-r border-line bg-surface-muted/60 p-1.5 lg:w-20"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = panel === tab.id;
          return (
            <button
              key={tab.id}
              id={`editor-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-label={t(tab.label)}
              aria-selected={selected}
              aria-controls={`editor-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                selected
                  ? "bg-brand-700 text-white shadow-soft"
                  : "text-ink-600 hover:bg-surface-raised hover:text-ink-950"
              }`}
              onClick={() => setPanel(tab.id)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const index = tabs.findIndex((entry) => entry.id === tab.id);
                const next =
                  event.key === "ArrowDown"
                    ? (index + 1) % tabs.length
                    : (index - 1 + tabs.length) % tabs.length;
                const target = tabs[next];
                if (target) {
                  setPanel(target.id);
                  document.getElementById(`editor-tab-${target.id}`)?.focus();
                }
              }}
            >
              <Icon className="h-5 w-5" />
              <span className="hidden leading-tight lg:block">{t(tab.label)}</span>
            </button>
          );
        })}
      </div>

      <section
        id={`editor-panel-${panel}`}
        role="tabpanel"
        aria-labelledby={`editor-tab-${panel}`}
        className="flex min-h-0 w-56 flex-col sm:w-64 lg:w-72"
      >
        {panel === "images" ? <ImagesPanel project={project} /> : null}
        {panel === "templates" ? <TemplatesPanel /> : null}
        {panel === "layouts" ? <LayoutsPanel project={project} /> : null}
        {panel === "backgrounds" ? <BackgroundsPanel /> : null}
        {panel === "stickers" ? <StickersPanel /> : null}
        {panel === "adjust" ? <EditorAdjustPanel project={project} /> : null}
      </section>
    </aside>
  );
}
