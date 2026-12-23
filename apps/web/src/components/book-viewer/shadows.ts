import { BOOK_VIEWER_CONFIG, type ViewerBinding } from "./config";
import type { ViewerState } from "./state-machine";

export interface ViewerShadowSpec {
  groundOpacity: number;
  groundBlurPx: number;
  groundScaleX: number;
  groundScaleY: number;
  groundYOffsetPx: number;
  contactOpacity: number;
  contactBlurPx: number;
  contactScaleX: number;
  contactHeightPx: number;
  contactYOffsetPx: number;
  bookShadowOpacity: number;
  bookShadowBlurPx: number;
  bookShadowYOffsetPx: number;
  gutterOpacity: number;
  gutterWidthRatio: number;
  seamOpacity: number;
  bindingStrength: number;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * State and binding specific contact/ground shadows. Closed books sit tighter
 * and darker; open spreads lift and spread wider; wire-o is lighter with a
 * narrow spine contact, hardcover is deepest and lay-flat stays almost flush.
 */
export function shadowForState(state: ViewerState, binding: ViewerBinding): ViewerShadowSpec {
  const base =
    state.kind === "spread" ? BOOK_VIEWER_CONFIG.shadows.open : BOOK_VIEWER_CONFIG.shadows.closed;
  const strength = BOOK_VIEWER_CONFIG.shadows.bindingModifier[binding];
  const profile = BOOK_VIEWER_CONFIG.binding[binding];
  return {
    groundOpacity: round(Math.min(1, base.groundOpacity * strength)),
    groundBlurPx: round(base.groundBlurPx * (binding === "wireo" ? 0.8 : strength)),
    groundScaleX: round(
      base.groundScaleX * (state.kind === "spread" && binding === "wireo" ? 0.86 : 1),
    ),
    groundScaleY: base.groundScaleY,
    groundYOffsetPx: base.groundYOffsetPx,
    contactOpacity: round(Math.min(1, base.contactOpacity * strength)),
    contactBlurPx: round(base.contactBlurPx * strength),
    contactScaleX: round(
      state.kind === "spread" && binding === "wireo" ? 0.86 : base.contactScaleX,
    ),
    contactHeightPx: base.contactHeightPx,
    contactYOffsetPx: base.contactYOffsetPx,
    bookShadowOpacity: round(Math.min(1, base.bookShadowOpacity * strength)),
    bookShadowBlurPx: round(base.bookShadowBlurPx * strength),
    bookShadowYOffsetPx: round(base.bookShadowYOffsetPx * strength),
    gutterOpacity: state.kind === "spread" ? profile.gutterOpacity : 0,
    gutterWidthRatio: state.kind === "spread" ? profile.gutterWidthRatio : 0,
    seamOpacity: state.kind === "spread" ? profile.seamOpacity : 0,
    bindingStrength: strength,
  };
}
