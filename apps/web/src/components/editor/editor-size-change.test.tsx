// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { createStarterDocument, frameDpi, type PhotoBookDocument } from "@photobook/document";
import { getProductRules, type ProductConfig } from "@photobook/projects";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  changeProjectSize,
  fetchProjectSizeChangeContext,
  fetchProjectSizeOptions,
  SizeChangeConflictError,
  type ProjectDetail,
  type ProjectSizeChangeResult,
  type ProjectSizeOptions,
} from "@/lib/project-client";
import { runSizeChangeOnClient } from "@/lib/size-change-client";

import { EditorSizeChangeDialog } from "./editor-size-change";
import { useEditorStore } from "./editor-store";

vi.mock("@/lib/project-client", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    fetchProjectSizeOptions: vi.fn(),
    fetchProjectSizeChangeContext: vi.fn(),
    changeProjectSize: vi.fn(),
  };
});

vi.mock("@/lib/size-change-client", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, runSizeChangeOnClient: vi.fn() };
});

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

const now = "2026-12-15T00:00:00.000Z";

function sourceDocument(): PhotoBookDocument {
  const document = createStarterDocument({
    projectId: "project-size-dialog",
    title: "Size dialog test",
    config,
    photos: [{ id: "photo-0", width: 240, height: 180, dpi: 300 }],
    now,
  });
  const frame = document.spreads[0]!.elements.find((element) => element.type === "photo-frame");
  if (frame?.type === "photo-frame") frame.photoId = "photo-0";
  return document;
}

function mappedDocument(document: PhotoBookDocument): PhotoBookDocument {
  const mapped = structuredClone(document);
  mapped.product.size = "a5";
  mapped.product.trimWidthMm = 148;
  mapped.product.trimHeightMm = 210;
  mapped.product.sizeLabel = "A5";
  const frame = [mapped.cover, ...mapped.spreads]
    .flatMap((spread) => spread.elements)
    .find((element) => element.type === "photo-frame");
  if (frame?.type === "photo-frame") frame.photoId = "photo-0";
  return mapped;
}

function projectFixture(): ProjectDetail {
  return {
    id: "project-size-dialog",
    title: "Size dialog test",
    status: "draft",
    template: null,
    productConfig: config,
    photoCount: 1,
    readyCount: 1,
    warningCount: 0,
    failedCount: 0,
    lastEditedAt: now,
    createdAt: now,
    thumbnailUrl: null,
    autoFill: false,
    ownerEmail: "owner@example.com",
    staffLocked: false,
    photos: [
      {
        id: "photo-0",
        state: "ready",
        filename: "tiny-print.jpg",
        width: 240,
        height: 180,
        warnings: [],
        failureReason: null,
        thumbUrl: null,
        previewUrl: null,
        createdAt: now,
        capturedAt: null,
        blurScore: null,
        dpi: {},
      },
    ],
    staffMode: false,
    lastStaffEdit: null,
    activity: [],
  };
}

function optionsFixture(): ProjectSizeOptions {
  return {
    projectId: "project-size-dialog",
    baseSizeId: "20x20",
    currentSize: "20x20",
    binding: "hardcover",
    coverType: "softcover",
    pageCount: 24,
    options: [
      {
        sizeKey: "20x20",
        label: "20 × 20 cm",
        orientation: "square",
        trimWidthMm: 200,
        trimHeightMm: 200,
        current: true,
        available: false,
        offered: true,
        reason: "Current book size",
      },
      {
        sizeKey: "a5",
        label: "A5 (148 × 210 mm)",
        orientation: "portrait",
        trimWidthMm: 148,
        trimHeightMm: 210,
        current: false,
        available: true,
        offered: true,
        reason: null,
      },
      {
        sizeKey: "a4",
        label: "A4 (210 × 297 mm)",
        orientation: "portrait",
        trimWidthMm: 210,
        trimHeightMm: 297,
        current: false,
        available: false,
        offered: false,
        reason: "Not printable with this binding.",
      },
    ],
  };
}

function sizeChangePayload(flaggedPageKeys: string[]) {
  return {
    fromSize: "20x20",
    toSize: "a5",
    fromLabel: "20 × 20 cm",
    toLabel: "A5 (148 × 210 mm)",
    mode: "geometric" as const,
    tier: "uniform",
    mappedTemplateElements: 0,
    mappedCustomerElements: 2,
    flaggedPages: flaggedPageKeys.length,
    flaggedPageKeys,
    revision: 6,
    adaptation: {
      status: "adapted" as const,
      tier: "uniform" as const,
      quality: { score: 92, label: "good" as const, errors: 0, warnings: 0, info: 0 },
      issueCount: 0,
      issues: [],
    },
  };
}

function mockPreview(document: PhotoBookDocument) {
  const mapped = mappedDocument(document);
  vi.mocked(runSizeChangeOnClient).mockResolvedValue({
    document: mapped,
    report: {
      version: 1,
      status: "adapted",
      tier: "uniform",
      deterministic: true,
      source: {},
      target: {},
      selectedLayoutIds: [],
      metrics: {},
      quality: { score: 92, label: "good", errors: 0, warnings: 0, info: 0 },
      issues: [],
      elements: [],
    },
    tier: "uniform",
    mode: "geometric",
    mappedTemplateElements: 0,
    mappedCustomerElements: 2,
    flaggedPages: 0,
    issues: [],
  } as never);
  return mapped;
}

function renderDialog(
  overrides: {
    flushSave?: () => Promise<boolean>;
    getBaseRevision?: () => number;
    onApplied?: (result: ProjectSizeChangeResult) => void;
    onOpenChange?: (open: boolean) => void;
  } = {},
) {
  const flushSave = overrides.flushSave ?? vi.fn(async () => true);
  const getBaseRevision = overrides.getBaseRevision ?? vi.fn(() => 5);
  const onApplied = overrides.onApplied ?? vi.fn();
  const onOpenChange = overrides.onOpenChange ?? vi.fn();
  render(
    <EditorSizeChangeDialog
      project={projectFixture()}
      open
      onOpenChange={onOpenChange}
      flushSave={flushSave}
      getBaseRevision={getBaseRevision}
      onApplied={onApplied}
    />,
  );
  return { flushSave, getBaseRevision, onApplied, onOpenChange };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            currency: "ETB",
            locale: "en-ET",
            pageCount: 24,
            sheets: 12,
            lines: [],
            subtotalMinor: 58_000,
            roundingMinor: 0,
            totalMinor: 58_000,
            depositMinor: 43_500,
            balanceMinor: 14_500,
            selections: {
              paperKey: "matte",
              bindingVariantKey: "classic-hardcover",
              coverVariantKey: "softcover",
              premiumBoard: false,
              extras: [],
            },
            warnings: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    ),
  );
  vi.mocked(fetchProjectSizeOptions).mockReset();
  vi.mocked(fetchProjectSizeChangeContext).mockReset();
  vi.mocked(changeProjectSize).mockReset();
  vi.mocked(runSizeChangeOnClient).mockReset();
  vi.mocked(fetchProjectSizeOptions).mockResolvedValue(optionsFixture());
  vi.mocked(fetchProjectSizeChangeContext).mockResolvedValue({
    projectId: "project-size-dialog",
    targetSize: "a5",
    currentSize: "20x20",
    baseSizeId: "20x20",
    sourceVariantDocument: null,
    targetVariantDocument: null,
    targetVariantFlaggedPageKeys: [],
  });
  useEditorStore.getState().initialize("project-size-dialog", sourceDocument(), "Size dialog test");
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("editor size change dialog", () => {
  it("shows DPI and cover preview warnings, applies once and creates one undoable milestone", async () => {
    const document = useEditorStore.getState().document!;
    const mapped = mockPreview(document);
    const flaggedKey =
      mapped.spreads[0]!.pages[0]!.sourcePageKey ?? mapped.spreads[0]!.pages[0]!.id;
    const project = projectFixture();
    vi.mocked(changeProjectSize).mockImplementation(async (_projectId, input) => ({
      saved: {
        document: input.document!,
        revision: 6,
        updatedAt: now,
      },
      project: {
        ...project,
        productConfig: { ...config, size: "a5" },
      },
      sizeChange: sizeChangePayload([flaggedKey]),
    }));
    const { flushSave, onApplied, onOpenChange } = renderDialog();

    await waitFor(() => expect(screen.getByLabelText(/A5 \(148/)).toBeChecked());
    await waitFor(() => expect(screen.getByText(/New cover wrap:/)).toBeInTheDocument());
    await waitFor(() => expect(screen.getAllByText(/tiny-print.jpg/).length).toBeGreaterThan(0));
    const previewRules = getProductRules();
    const frame = mapped.spreads[0]!.elements.find((element) => element.type === "photo-frame");
    if (frame?.type === "photo-frame") {
      const dpi = frameDpi({
        widthPx: 240,
        heightPx: 180,
        frameWidthMm: frame.w,
        frameHeightMm: frame.h,
        crop: frame.crop,
        good: previewRules.dpi.good,
        caution: previewRules.dpi.caution,
      });
      expect(dpi.status === "low" || dpi.status === "caution").toBe(true);
      expect(screen.getAllByText(/zone/).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(/Spine width:/)).toBeInTheDocument();
    expect(screen.getByLabelText(/A4 \(210/)).toBeDisabled();
    expect(screen.getByText("Not printable with this binding.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Apply size change" }));
    await waitFor(() => expect(changeProjectSize).toHaveBeenCalledTimes(1));
    expect(flushSave).toHaveBeenCalledTimes(1);
    const [projectId, input] = vi.mocked(changeProjectSize).mock.calls[0]!;
    expect(projectId).toBe("project-size-dialog");
    expect(input).toMatchObject({
      config: { ...config, size: "a5" },
      baseRevision: 5,
    });
    expect(input.document?.milestones.at(-1)).toMatchObject({
      label: expect.stringContaining("Size changed:"),
    });
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    const state = useEditorStore.getState();
    expect(state.document?.product.size).toBe("a5");
    expect(state.saveStatus).toBe("saved");
    expect(state.historyItems.at(-1)?.label).toBe("Change book size");
    expect(state.historyItems.at(-1)?.milestone).toContain("Size changed:");
    expect(state.historyItems.at(-1)?.milestone).toContain("A5");

    state.undo();
    expect(useEditorStore.getState().document?.product.size).toBe("20x20");
    expect(useEditorStore.getState().historyItems).toHaveLength(0);
  });

  it("blocks offline apply, reports save failure, and surfaces size-change conflicts", async () => {
    mockPreview(useEditorStore.getState().document!);
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false });
    const offline = renderDialog();
    await waitFor(() => expect(screen.getByLabelText(/A5 \(148/)).toBeChecked());
    await waitFor(() => expect(screen.getByText(/New cover wrap:/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Apply size change" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/You are offline/i));
    expect(offline.flushSave).not.toHaveBeenCalled();
    expect(changeProjectSize).not.toHaveBeenCalled();
    cleanup();

    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
    mockPreview(useEditorStore.getState().document!);
    renderDialog({ flushSave: vi.fn(async () => false) });
    await waitFor(() => expect(screen.getByLabelText(/A5 \(148/)).toBeChecked());
    await waitFor(() => expect(screen.getByText(/New cover wrap:/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Apply size change" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/latest edits could not be saved/i),
    );
    expect(changeProjectSize).not.toHaveBeenCalled();
    cleanup();

    mockPreview(useEditorStore.getState().document!);
    vi.mocked(changeProjectSize).mockRejectedValue(
      new SizeChangeConflictError(9, {
        document: mappedDocument(useEditorStore.getState().document!),
        revision: 9,
        updatedAt: now,
      }),
    );
    renderDialog();
    await waitFor(() => expect(screen.getByLabelText(/A5 \(148/)).toBeChecked());
    await waitFor(() => expect(screen.getByText(/New cover wrap:/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Apply size change" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/changed in another tab or device/i),
    );
    expect(useEditorStore.getState().document?.product.size).toBe("20x20");
  });
});
