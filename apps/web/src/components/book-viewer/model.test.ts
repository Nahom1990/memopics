import type { Spread } from "@photobook/document";
import { defaultProductRules } from "@photobook/projects";
import { describe, expect, it } from "vitest";

import { BOOK_VIEWER_CONFIG } from "./config";
import {
  clampViewerZoom,
  dragDecision,
  dragOffsetPx,
  isHorizontalSwipe,
  panViewerBy,
  pinchMetrics,
  resetZoomState,
  zoomViewerAt,
} from "./drag";
import { bookShiftDeltaMm, bookShiftMm, edgeStackThicknessMm, fitBookToStage } from "./geometry";
import { shadowForState } from "./shadows";
import {
  applyViewerAction,
  createViewerMachine,
  describeViewerState,
  formatSpreadLabel,
  totalInteriorPages,
  totalViewerStates,
  transitionBetween,
  viewerStateAt,
  viewerStateIndex,
  type ViewerState,
} from "./state-machine";

const OPTIONS = { pageWidthMm: 200, pagesPerSpread: 2 };

function spreads(count: number, pages = 2): Array<Pick<Spread, "pages">> {
  return Array.from({ length: count }, (_, index) => ({
    pages: Array.from(
      { length: pages },
      (_, page) => ({ id: `${index}-${page}` }) as unknown as Spread["pages"][number],
    ),
  }));
}

describe("book viewer state machine", () => {
  it("walks front cover, spreads and back cover with limits", () => {
    let machine = createViewerMachine(3);
    expect(machine.state).toEqual({ kind: "front" });
    expect(totalViewerStates(3)).toBe(5);
    expect(viewerStateIndex(machine.state, 3)).toBe(0);

    for (let step = 0; step < 4; step += 1) {
      machine = applyViewerAction(machine, { type: "next" }, OPTIONS);
    }
    expect(machine.state).toEqual({ kind: "back" });
    expect(viewerStateIndex(machine.state, 3)).toBe(4);

    const atEnd = applyViewerAction(machine, { type: "next" }, OPTIONS);
    expect(atEnd).toBe(machine);

    for (let step = 0; step < 4; step += 1) {
      machine = applyViewerAction(machine, { type: "previous" }, OPTIONS);
    }
    expect(machine.state).toEqual({ kind: "front" });
    expect(applyViewerAction(machine, { type: "previous" }, OPTIONS)).toBe(machine);
  });

  it("clamps and resolves state indices including empty books", () => {
    expect(viewerStateAt(0, 2)).toEqual({ kind: "front" });
    expect(viewerStateAt(1, 2)).toEqual({ kind: "spread", index: 0 });
    expect(viewerStateAt(2, 2)).toEqual({ kind: "spread", index: 1 });
    expect(viewerStateAt(99, 2)).toEqual({ kind: "back" });
    expect(createViewerMachine(0).state).toEqual({ kind: "front" });
    expect(totalViewerStates(0)).toBe(2);
  });

  it("plans exact open/close shifts and flips", () => {
    const open = transitionBetween({ kind: "front" }, { kind: "spread", index: 0 }, 3, OPTIONS)!;
    expect(open.kind).toBe("open");
    expect(open.flip).toBe("cover-open");
    expect(open.shiftFromMm).toBe(-100);
    expect(open.shiftToMm).toBe(0);
    expect(open.shiftDeltaMm).toBe(100);

    const close = transitionBetween({ kind: "spread", index: 0 }, { kind: "front" }, 3, OPTIONS)!;
    expect(close.kind).toBe("close");
    expect(close.flip).toBe("cover-close");
    expect(close.shiftDeltaMm).toBe(-100);

    const backClose = transitionBetween(
      { kind: "spread", index: 2 },
      { kind: "back" },
      3,
      OPTIONS,
    )!;
    expect(backClose.flip).toBe("back-close");
    expect(backClose.shiftDeltaMm).toBe(100);

    const backOpen = transitionBetween({ kind: "back" }, { kind: "spread", index: 2 }, 3, OPTIONS)!;
    expect(backOpen.flip).toBe("back-open");
    expect(backOpen.shiftDeltaMm).toBe(-100);
  });

  it("keeps interior spreads centred and flanks forward/backward around the centre", () => {
    const forward = transitionBetween(
      { kind: "spread", index: 0 },
      { kind: "spread", index: 1 },
      3,
      OPTIONS,
    )!;
    expect(forward.kind).toBe("next");
    expect(forward.flip).toBe("spread-forward");
    expect(forward.shiftDeltaMm).toBe(0);
    expect(forward.shiftFromMm).toBe(0);
    expect(forward.shiftToMm).toBe(0);

    const backward = transitionBetween(
      { kind: "spread", index: 1 },
      { kind: "spread", index: 0 },
      3,
      OPTIONS,
    )!;
    expect(backward.kind).toBe("previous");
    expect(backward.flip).toBe("spread-backward");
    expect(backward.shiftDeltaMm).toBe(0);
  });

  it("does not shift single-page wire-o books", () => {
    const wireo = { pageWidthMm: 200, pagesPerSpread: 1 };
    expect(bookShiftMm({ kind: "front" }, 200, 1)).toBe(0);
    expect(bookShiftMm({ kind: "spread", index: 0 }, 200, 1)).toBe(0);
    expect(bookShiftMm({ kind: "back" }, 200, 1)).toBe(0);
    expect(bookShiftDeltaMm({ kind: "front" }, { kind: "spread", index: 0 }, 200, 1)).toBe(0);
    const transition = transitionBetween(
      { kind: "front" },
      { kind: "spread", index: 0 },
      2,
      wireo,
    )!;
    expect(transition.shiftDeltaMm).toBe(0);
  });

  it("retargets an in-flight transition from the logical target and ignores stale finishes", () => {
    let machine = createViewerMachine(3);
    machine = applyViewerAction(machine, { type: "next" }, OPTIONS);
    const first = machine.transition!;
    expect(first.id).toBe(1);
    expect(machine.state).toEqual({ kind: "spread", index: 0 });

    machine = applyViewerAction(machine, { type: "next" }, OPTIONS);
    const second = machine.transition!;
    expect(second.id).toBe(2);
    expect(second.from).toEqual({ kind: "spread", index: 0 });
    expect(second.to).toEqual({ kind: "spread", index: 1 });
    expect(machine.state).toEqual({ kind: "spread", index: 1 });

    const stale = applyViewerAction(machine, { type: "finish", id: first.id }, OPTIONS);
    expect(stale).toBe(machine);
    const finished = applyViewerAction(machine, { type: "finish", id: second.id }, OPTIONS);
    expect(finished.transition).toBeNull();
    expect(finished.state).toEqual({ kind: "spread", index: 1 });
  });

  it("uses a jump transition for non-adjacent page jumps", () => {
    const jump = transitionBetween({ kind: "front" }, { kind: "spread", index: 2 }, 4, OPTIONS)!;
    expect(jump.kind).toBe("open");
    expect(jump.flip).toBe("jump");
    expect(jump.shiftDeltaMm).toBe(100);
    const interiorJump = transitionBetween(
      { kind: "spread", index: 0 },
      { kind: "spread", index: 3 },
      4,
      OPTIONS,
    )!;
    expect(interiorJump.flip).toBe("jump");
    expect(interiorJump.shiftDeltaMm).toBe(0);
  });

  it("describes spread ranges, single pages and live-region copy", () => {
    const two = spreads(2);
    expect(totalInteriorPages(two)).toBe(4);
    expect(formatSpreadLabel({ from: 2, to: 3, pages: 2 })).toBe("Pages 2\u20133");
    expect(formatSpreadLabel({ from: 4, to: 4, pages: 1 })).toBe("Page 4");

    const front = describeViewerState({ kind: "front" }, two);
    expect(front.labelKey).toBe("previewFrontCover");
    expect(front.liveKey).toBe("previewFrontCover");

    const spread = describeViewerState({ kind: "spread", index: 1 }, two);
    expect(spread.kind).toBe("spread");
    if (spread.kind === "spread") {
      expect(spread.labelKey).toBe("pagesRange");
      expect(spread.labelValues).toEqual({ from: "3", to: "4" });
      expect(spread.liveKey).toBe("previewLivePages");
      expect(spread.liveValues).toMatchObject({ from: 3, to: 4, total: 4 });
    }

    const single = describeViewerState({ kind: "spread", index: 0 }, spreads(2, 1));
    expect(single.kind).toBe("spread");
    if (single.kind === "spread") {
      expect(single.labelKey).toBe("previewSinglePage");
      expect(single.labelValues).toEqual({ number: "1" });
      expect(single.liveKey).toBe("previewLivePage");
      expect(single.liveValues).toMatchObject({ number: 1, total: 2 });
    }

    expect(describeViewerState({ kind: "back" }, two).labelKey).toBe("previewBackCover");
  });
});

describe("book viewer geometry", () => {
  it("preserves the exact page aspect ratio while fitting either orientation", () => {
    const portrait = fitBookToStage({
      viewportWidth: 1200,
      viewportHeight: 800,
      paddingPx: 20,
      geometry: { pageAspect: 200 / 300, pagesPerSpread: 2 },
    });
    expect(portrait.pageWidthPx / portrait.pageHeightPx).toBeCloseTo(2 / 3, 10);
    expect(portrait.spreadWidthPx).toBeCloseTo(portrait.pageWidthPx * 2, 10);
    expect(portrait.pageHeightPx).toBeLessThanOrEqual(760);

    const landscape = fitBookToStage({
      viewportWidth: 390,
      viewportHeight: 700,
      paddingPx: 12,
      geometry: { pageAspect: 300 / 200, pagesPerSpread: 2 },
    });
    expect(landscape.pageWidthPx / landscape.pageHeightPx).toBeCloseTo(1.5, 10);
    expect(landscape.spreadWidthPx).toBeLessThanOrEqual(366);
  });

  it("preserves the exact catalog trim aspect for every size, orientation and binding", () => {
    const rules = defaultProductRules();
    for (const size of rules.sizes) {
      for (const binding of size.allowedBindings) {
        const pages = binding === "wireo" ? 1 : 2;
        const aspect = size.trimWidthMm / size.trimHeightMm;
        const fitted = fitBookToStage({
          viewportWidth: 1280,
          viewportHeight: 900,
          paddingPx: 28,
          geometry: { pageAspect: aspect, pagesPerSpread: pages },
        });
        expect(Math.abs(fitted.pageWidthPx / fitted.pageHeightPx - aspect)).toBeLessThan(1e-9);
        expect(fitted.spreadWidthPx).toBeCloseTo(fitted.pageWidthPx * pages, 9);
        expect(fitted.pageHeightPx).toBeLessThanOrEqual(900 - 56 + 1e-9);
        expect(fitted.spreadWidthPx).toBeLessThanOrEqual(1280 - 56 + 1e-9);
      }
    }
  });

  it("scales edge stacks with page count and binding", () => {
    const thin = edgeStackThicknessMm(4, "hardcover");
    const thick = edgeStackThicknessMm(60, "hardcover");
    expect(thick).toBeGreaterThan(thin);
    expect(edgeStackThicknessMm(60, "hardcover")).toBeGreaterThan(
      edgeStackThicknessMm(60, "layflat"),
    );
    expect(edgeStackThicknessMm(60, "layflat")).toBeGreaterThan(edgeStackThicknessMm(60, "wireo"));
    expect(edgeStackThicknessMm(500, "hardcover")).toBeLessThanOrEqual(22);
  });
});

describe("book viewer shadows", () => {
  it("maps closed/open and binding strength to distinct shadow specs", () => {
    const closedHardcover = shadowForState({ kind: "front" }, "hardcover");
    const openHardcover = shadowForState({ kind: "spread", index: 0 }, "hardcover");
    expect(closedHardcover.groundOpacity).toBeGreaterThan(openHardcover.groundOpacity);
    expect(closedHardcover.groundScaleX).toBeLessThan(openHardcover.groundScaleX);
    expect(openHardcover.gutterOpacity).toBeGreaterThan(0);
    expect(closedHardcover.gutterOpacity).toBe(0);

    const openLayflat = shadowForState({ kind: "spread", index: 0 }, "layflat");
    const openWireo = shadowForState({ kind: "spread", index: 0 }, "wireo");
    expect(openHardcover.groundOpacity).toBeGreaterThan(openLayflat.groundOpacity);
    expect(openLayflat.groundOpacity).toBeGreaterThan(openWireo.groundOpacity);
    expect(openLayflat.seamOpacity).toBeGreaterThan(0);
    expect(openWireo.seamOpacity).toBe(0);
    expect(openWireo.groundOpacity).toBeGreaterThan(0);
  });
});

describe("book viewer drag and zoom helpers", () => {
  it("uses a 35% distance threshold and velocity flick with snap-back", () => {
    expect(dragDecision({ deltaX: -69, elapsedMs: 800, spanPx: 200 })).toBe("snap-back");
    expect(dragDecision({ deltaX: -70, elapsedMs: 800, spanPx: 200 })).toBe("next");
    expect(dragDecision({ deltaX: 70, elapsedMs: 800, spanPx: 200 })).toBe("previous");
    expect(dragDecision({ deltaX: -30, elapsedMs: 40, spanPx: 200 })).toBe("next");
    expect(dragDecision({ deltaX: -10, elapsedMs: 10, spanPx: 200 })).toBe("snap-back");
    expect(dragDecision({ deltaX: -30, elapsedMs: 100, spanPx: 200 })).toBe("snap-back");
    expect(dragDecision({ deltaX: 0, elapsedMs: 10, spanPx: 200 })).toBe("snap-back");
    expect(BOOK_VIEWER_CONFIG.drag.distanceRatio).toBe(0.35);
  });

  it("clamps visual drag offset and detects horizontal swipes", () => {
    expect(dragOffsetPx(-500, 200)).toBe(-70);
    expect(dragOffsetPx(500, 200)).toBe(70);
    expect(dragOffsetPx(20, 200)).toBe(20);
    expect(isHorizontalSwipe(-60, 20)).toBe(true);
    expect(isHorizontalSwipe(-30, 5)).toBe(false);
    expect(isHorizontalSwipe(-60, 80)).toBe(false);
  });

  it("zooms around a point, clamps pan and reuses pinch metrics", () => {
    const viewport = { width: 800, height: 600 };
    const viewSize = { width: 600, height: 400 };
    const reset = resetZoomState();
    expect(reset).toEqual({ zoom: 1, pan: { x: 0, y: 0 } });

    const zoomed = zoomViewerAt({
      viewport,
      viewSize,
      point: { x: 400, y: 300 },
      zoom: 1,
      pan: { x: 0, y: 0 },
      nextZoom: 2,
    });
    expect(zoomed.zoom).toBe(2);
    expect(Number.isFinite(zoomed.pan.x)).toBe(true);
    expect(clampViewerZoom(99)).toBe(BOOK_VIEWER_CONFIG.zoom.max);
    expect(clampViewerZoom(-1)).toBe(1);

    const panned = panViewerBy({
      viewport,
      viewSize,
      zoom: zoomed.zoom,
      pan: zoomed.pan,
      deltaX: 9999,
      deltaY: -9999,
    });
    expect(Number.isFinite(panned.x)).toBe(true);
    expect(Number.isFinite(panned.y)).toBe(true);
    expect(
      panViewerBy({ viewport, viewSize, zoom: 1, pan: { x: 0, y: 0 }, deltaX: 20, deltaY: 0 }),
    ).toEqual({ x: 0, y: 0 });

    const pinch = pinchMetrics({ x: 0, y: 0 }, { x: 6, y: 8 });
    expect(pinch.distance).toBe(10);
    expect(pinch.center).toEqual({ x: 3, y: 4 });
  });
});

describe("book shift geometry", () => {
  it("matches half a page width for two-page books", () => {
    const front: ViewerState = { kind: "front" };
    const open: ViewerState = { kind: "spread", index: 0 };
    const back: ViewerState = { kind: "back" };
    expect(bookShiftMm(front, 210, 2)).toBe(-105);
    expect(bookShiftMm(open, 210, 2)).toBe(0);
    expect(bookShiftMm(back, 210, 2)).toBe(105);
    expect(bookShiftDeltaMm(front, open, 210, 2)).toBe(105);
    expect(bookShiftDeltaMm(open, back, 210, 2)).toBe(105);
  });
});
