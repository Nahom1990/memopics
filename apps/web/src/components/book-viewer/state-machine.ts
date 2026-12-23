import type { Spread } from "@photobook/document";

import { bookShiftDeltaMm, bookShiftMm } from "./geometry";

export type ViewerState = { kind: "front" } | { kind: "spread"; index: number } | { kind: "back" };

export type ViewerTransitionKind = "open" | "close" | "next" | "previous" | "jump";

export type ViewerFlipKind =
  | "cover-open"
  | "cover-close"
  | "back-open"
  | "back-close"
  | "spread-forward"
  | "spread-backward"
  | "jump"
  | "none";

export interface TransitionGeometryOptions {
  pageWidthMm: number;
  pagesPerSpread: number;
}

export interface ViewerTransition {
  id: number;
  kind: ViewerTransitionKind;
  direction: "forward" | "backward" | "none";
  flip: ViewerFlipKind;
  from: ViewerState;
  to: ViewerState;
  shiftFromMm: number;
  shiftToMm: number;
  shiftDeltaMm: number;
}

export interface ViewerMachine {
  /** Logical state is the target; transitions animate toward it. */
  state: ViewerState;
  transition: ViewerTransition | null;
  spreadCount: number;
  nextTransitionId: number;
}

export type ViewerAction =
  | { type: "next" }
  | { type: "previous" }
  | { type: "go"; state: ViewerState }
  | { type: "finish"; id: number };

export type ViewerStateAction = Exclude<ViewerAction, { type: "finish" }>;

export interface SpreadRange {
  from: number;
  to: number;
  pages: number;
}

export type ViewerDescriptor =
  | {
      kind: "front";
      labelKey: "previewFrontCover";
      labelValues: Record<string, never>;
      liveKey: "previewFrontCover";
      liveValues: Record<string, never>;
    }
  | {
      kind: "back";
      labelKey: "previewBackCover";
      labelValues: Record<string, never>;
      liveKey: "previewBackCover";
      liveValues: Record<string, never>;
    }
  | {
      kind: "spread";
      labelKey: "pagesRange" | "previewSinglePage";
      labelValues: Record<string, string>;
      liveKey: "previewLivePages" | "previewLivePage";
      liveValues: { from: number; to: number; total: number; number: number };
      range: SpreadRange;
    };

export function clampSpreadIndex(index: number, spreadCount: number): number {
  const max = Math.max(0, spreadCount - 1);
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(max, Math.round(index)));
}

export function clampViewerState(state: ViewerState, spreadCount: number): ViewerState {
  if (state.kind === "spread") {
    if (spreadCount <= 0) return { kind: "front" };
    return { kind: "spread", index: clampSpreadIndex(state.index, spreadCount) };
  }
  return state;
}

export function createViewerMachine(
  spreadCount: number,
  initial: ViewerState = { kind: "front" },
): ViewerMachine {
  return {
    state: clampViewerState(initial, spreadCount),
    transition: null,
    spreadCount: Math.max(0, spreadCount),
    nextTransitionId: 0,
  };
}

export function nextViewerState(state: ViewerState, spreadCount: number): ViewerState {
  if (spreadCount <= 0) return { kind: "back" };
  if (state.kind === "front") return { kind: "spread", index: 0 };
  if (state.kind === "spread") {
    return state.index >= spreadCount - 1
      ? { kind: "back" }
      : { kind: "spread", index: state.index + 1 };
  }
  return { kind: "back" };
}

export function previousViewerState(state: ViewerState, spreadCount: number): ViewerState {
  if (spreadCount <= 0) return { kind: "front" };
  if (state.kind === "back") return { kind: "spread", index: spreadCount - 1 };
  if (state.kind === "spread") {
    return state.index <= 0 ? { kind: "front" } : { kind: "spread", index: state.index - 1 };
  }
  return { kind: "front" };
}

export function viewerStateIndex(state: ViewerState, spreadCount: number): number {
  if (state.kind === "front") return 0;
  if (state.kind === "back") return spreadCount + 1;
  return clampSpreadIndex(state.index, spreadCount) + 1;
}

export function viewerStateAt(index: number, spreadCount: number): ViewerState {
  if (index <= 0) return { kind: "front" };
  if (index >= spreadCount + 1) return { kind: "back" };
  return { kind: "spread", index: index - 1 };
}

export function totalViewerStates(spreadCount: number): number {
  return Math.max(0, spreadCount) + 2;
}

export function resolveViewerState(
  state: ViewerState,
  action: ViewerStateAction,
  spreadCount: number,
): ViewerState {
  const current = clampViewerState(state, spreadCount);
  if (action.type === "next") return nextViewerState(current, spreadCount);
  if (action.type === "previous") return previousViewerState(current, spreadCount);
  return clampViewerState(action.state, spreadCount);
}

function sameState(left: ViewerState, right: ViewerState): boolean {
  if (left.kind !== right.kind) return false;
  return left.kind !== "spread" || left.index === (right as { index: number }).index;
}

function flipFor(
  from: ViewerState,
  to: ViewerState,
  spreadCount: number,
): { kind: ViewerTransitionKind; direction: ViewerTransition["direction"]; flip: ViewerFlipKind } {
  const fromIndex = viewerStateIndex(from, spreadCount);
  const toIndex = viewerStateIndex(to, spreadCount);
  const direction: ViewerTransition["direction"] =
    toIndex > fromIndex ? "forward" : toIndex < fromIndex ? "backward" : "none";

  if (from.kind === "front" && to.kind === "spread" && to.index === 0) {
    return { kind: "open", direction: "forward", flip: "cover-open" };
  }
  if (from.kind === "spread" && from.index === 0 && to.kind === "front") {
    return { kind: "close", direction: "backward", flip: "cover-close" };
  }
  if (from.kind === "spread" && to.kind === "back" && from.index === Math.max(0, spreadCount - 1)) {
    return { kind: "close", direction: "forward", flip: "back-close" };
  }
  if (from.kind === "back" && to.kind === "spread" && to.index === Math.max(0, spreadCount - 1)) {
    return { kind: "open", direction: "backward", flip: "back-open" };
  }
  if (from.kind === "spread" && to.kind === "spread" && Math.abs(to.index - from.index) === 1) {
    return to.index > from.index
      ? { kind: "next", direction: "forward", flip: "spread-forward" }
      : { kind: "previous", direction: "backward", flip: "spread-backward" };
  }
  if (from.kind === "spread" && to.kind === "front") {
    return { kind: "close", direction: "backward", flip: "jump" };
  }
  if (from.kind === "spread" && to.kind === "back") {
    return { kind: "close", direction: "forward", flip: "jump" };
  }
  if (from.kind === "front" || from.kind === "back") {
    return { kind: "open", direction, flip: "jump" };
  }
  return { kind: "jump", direction, flip: "jump" };
}

export function transitionBetween(
  from: ViewerState,
  to: ViewerState,
  spreadCount: number,
  options: TransitionGeometryOptions,
): ViewerTransition | null {
  if (sameState(from, to)) return null;
  const plan = flipFor(from, to, spreadCount);
  const shiftFromMm = bookShiftMm(from, options.pageWidthMm, options.pagesPerSpread);
  const shiftToMm = bookShiftMm(to, options.pageWidthMm, options.pagesPerSpread);
  return {
    id: 0,
    kind: plan.kind,
    direction: plan.direction,
    flip: plan.flip,
    from,
    to,
    shiftFromMm,
    shiftToMm,
    shiftDeltaMm: bookShiftDeltaMm(from, to, options.pageWidthMm, options.pagesPerSpread),
  };
}

export function applyViewerAction(
  machine: ViewerMachine,
  action: ViewerAction,
  options: TransitionGeometryOptions,
): ViewerMachine {
  if (action.type === "finish") {
    if (!machine.transition || machine.transition.id !== action.id) return machine;
    return { ...machine, transition: null };
  }
  const spreadCount = machine.spreadCount;
  const from = machine.state;
  const to = resolveViewerState(from, action, spreadCount);
  if (sameState(from, to)) return machine;
  const plan = transitionBetween(from, to, spreadCount, options);
  if (!plan) return machine;
  const nextTransitionId = machine.nextTransitionId + 1;
  const transition: ViewerTransition = { ...plan, id: nextTransitionId };
  return {
    ...machine,
    state: to,
    transition,
    nextTransitionId,
  };
}

export function spreadPageRanges(spreads: ReadonlyArray<Pick<Spread, "pages">>): SpreadRange[] {
  let cursor = 1;
  return spreads.map((spread) => {
    const pages = Math.max(1, spread.pages.length);
    const range = { from: cursor, to: cursor + pages - 1, pages };
    cursor += pages;
    return range;
  });
}

export function totalInteriorPages(spreads: ReadonlyArray<Pick<Spread, "pages">>): number {
  return spreads.reduce((sum, spread) => sum + Math.max(1, spread.pages.length), 0);
}

/**
 * Copy descriptors for a state. The component passes these keys to the
 * existing editor i18n catalogue, so labels stay translated and testable.
 */
export function describeViewerState(
  state: ViewerState,
  spreads: ReadonlyArray<Pick<Spread, "pages">>,
): ViewerDescriptor {
  if (state.kind === "front") {
    return {
      kind: "front",
      labelKey: "previewFrontCover",
      labelValues: {},
      liveKey: "previewFrontCover",
      liveValues: {},
    };
  }
  if (state.kind === "back") {
    return {
      kind: "back",
      labelKey: "previewBackCover",
      labelValues: {},
      liveKey: "previewBackCover",
      liveValues: {},
    };
  }
  const ranges = spreadPageRanges(spreads);
  const total = totalInteriorPages(spreads);
  const index = Math.max(0, Math.min(ranges.length - 1, state.index));
  const range = ranges[index] ?? { from: 1, to: 1, pages: 1 };
  if (range.pages <= 1) {
    return {
      kind: "spread",
      labelKey: "previewSinglePage",
      labelValues: { number: String(range.from) },
      liveKey: "previewLivePage",
      liveValues: { from: range.from, to: range.to, total, number: range.from },
      range,
    };
  }
  return {
    kind: "spread",
    labelKey: "pagesRange",
    labelValues: { from: String(range.from), to: String(range.to) },
    liveKey: "previewLivePages",
    liveValues: { from: range.from, to: range.to, total, number: range.from },
    range,
  };
}

export function formatSpreadLabel(range: SpreadRange): string {
  if (range.pages <= 1) return `Page ${range.from}`;
  return `Pages ${range.from}\u2013${range.to}`;
}
