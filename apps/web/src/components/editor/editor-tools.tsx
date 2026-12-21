"use client";

import { useEditorStore } from "./editor-store";
import {
  CircleIcon,
  CopyIcon,
  FullPhotoIcon,
  HandIcon,
  LayoutIcon,
  LockIcon,
  MinusIcon,
  QrIcon,
  SquareIcon,
  StickerIcon,
  TextIcon,
  TrashIcon,
  UnlockIcon,
} from "./editor-icons";
import { ImagesIcon } from "./editor-icons";
import { useCopy } from "@/components/client-copy";

function ToolButton({
  label,
  onClick,
  disabled,
  active,
  keepPan = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  keepPan?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
        active
          ? "bg-brand-700 text-white"
          : "text-ink-700 hover:bg-surface-muted hover:text-ink-950"
      } disabled:pointer-events-none disabled:opacity-35`}
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={() => {
        if (!keepPan) useEditorStore.getState().setPanTool(false);
        onClick();
      }}
    >
      {children}
    </button>
  );
}

export function EditorTools() {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const view = useEditorStore((state) => state.view);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const panel = useEditorStore((state) => state.panel);
  const setPanel = useEditorStore((state) => state.setPanel);
  const addText = useEditorStore((state) => state.addText);
  const addShape = useEditorStore((state) => state.addShape);
  const addQr = useEditorStore((state) => state.addQr);
  const addSpineText = useEditorStore((state) => state.addSpineText);
  const showFullPhoto = useEditorStore((state) => state.showFullPhoto);
  const duplicateSelected = useEditorStore((state) => state.duplicateSelected);
  const removeSelected = useEditorStore((state) => state.removeSelected);
  const toggleLockSelected = useEditorStore((state) => state.toggleLockSelected);
  const reorderSelected = useEditorStore((state) => state.reorderSelected);
  const copySelected = useEditorStore((state) => state.copySelected);
  const paste = useEditorStore((state) => state.paste);
  const clipboard = useEditorStore((state) => state.clipboard);
  const panTool = useEditorStore((state) => state.panTool);
  const togglePanTool = useEditorStore((state) => state.togglePanTool);

  const selected = document
    ? [document.cover, ...document.spreads]
        .flatMap((spread) => spread.elements)
        .filter((element) => selectedIds.includes(element.id))
    : [];
  const allLocked = selected.length > 0 && selected.every((element) => element.locked);
  const hasSelection = selected.length > 0;
  const selectedPhoto = selected.find(
    (element) => element.type === "photo-frame" && Boolean(element.photoId),
  );
  const canUseSpine = view.kind === "cover" && document?.product.binding !== "wireo";

  return (
    <div
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t("toolsLabel")}
      className="absolute left-3 top-1/2 z-10 flex max-h-[calc(100%-1.5rem)] -translate-y-1/2 flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface-raised/95 p-1.5 shadow-lift backdrop-blur"
    >
      <ToolButton label={t("panToolHint")} active={panTool} keepPan onClick={togglePanTool}>
        <HandIcon className="h-4 w-4" />
      </ToolButton>
      <span className="my-1 h-px bg-line" aria-hidden />
      <ToolButton label={t("addText")} onClick={() => addText()}>
        <TextIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        label={t("addPhoto")}
        active={panel === "images"}
        onClick={() => setPanel("images")}
      >
        <ImagesIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton label={t("addQr")} onClick={() => addQr()}>
        <QrIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        label={t("addSticker")}
        active={panel === "stickers"}
        onClick={() => setPanel("stickers")}
      >
        <StickerIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton label={t("addLayout")} onClick={() => setPanel("layouts")}>
        <LayoutIcon className="h-4 w-4" />
      </ToolButton>
      {canUseSpine ? (
        <ToolButton label={t("addSpineText")} onClick={() => addSpineText()}>
          <TextIcon className="h-4 w-4 rotate-90" />
        </ToolButton>
      ) : null}
      {selectedPhoto ? (
        <ToolButton label={t("showFullPhoto")} onClick={() => showFullPhoto(selectedPhoto.id)}>
          <FullPhotoIcon className="h-4 w-4" />
        </ToolButton>
      ) : null}
      <span className="my-1 h-px bg-line" aria-hidden />
      <ToolButton label={t("addRectangle")} onClick={() => addShape("rectangle")}>
        <SquareIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton label={t("addEllipse")} onClick={() => addShape("ellipse")}>
        <CircleIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton label={t("addLine")} onClick={() => addShape("line")}>
        <MinusIcon className="h-4 w-4" />
      </ToolButton>
      <span className="my-1 h-px bg-line" aria-hidden />
      <ToolButton
        label={allLocked ? t("unlock") : t("lock")}
        onClick={toggleLockSelected}
        disabled={!hasSelection}
        active={allLocked}
      >
        {allLocked ? <UnlockIcon className="h-4 w-4" /> : <LockIcon className="h-4 w-4" />}
      </ToolButton>
      <ToolButton label={t("duplicate")} onClick={duplicateSelected} disabled={!hasSelection}>
        <CopyIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton label={t("delete")} onClick={removeSelected} disabled={!hasSelection}>
        <TrashIcon className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        label={t("bringForward")}
        onClick={() => reorderSelected("forward")}
        disabled={!hasSelection}
      >
        <span className="text-[10px] font-bold">↑</span>
      </ToolButton>
      <ToolButton
        label={t("sendBackward")}
        onClick={() => reorderSelected("backward")}
        disabled={!hasSelection}
      >
        <span className="text-[10px] font-bold">↓</span>
      </ToolButton>
      <span className="my-1 h-px bg-line" aria-hidden />
      <ToolButton label={t("copy")} onClick={copySelected} disabled={!hasSelection}>
        <span className="text-[10px] font-bold">C</span>
      </ToolButton>
      <ToolButton label={t("paste")} onClick={paste} disabled={clipboard.length === 0}>
        <span className="text-[10px] font-bold">V</span>
      </ToolButton>
      <p className="sr-only" aria-live="polite">
        {hasSelection ? t("selectedCount", { count: selected.length }) : t("noneSelected")}
      </p>
    </div>
  );
}
