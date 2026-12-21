export interface HoverIntentOptions {
  showDelay?: number;
  hideDelay?: number;
  onShow: () => void;
  onHide: () => void;
}

export interface HoverIntent {
  enter(): void;
  leave(): void;
  cancel(): void;
  clear(): void;
  isOpen(): boolean;
}

/**
 * Small, testable hover-intent timer. Entering waits before showing; leaving
 * waits briefly so moving between adjacent thumbnails does not flicker.
 */
export function createHoverIntent(options: HoverIntentOptions): HoverIntent {
  const showDelay = options.showDelay ?? 250;
  const hideDelay = options.hideDelay ?? 80;
  let showTimer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let open = false;

  function clearShow() {
    if (showTimer) clearTimeout(showTimer);
    showTimer = null;
  }
  function clearHide() {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = null;
  }

  return {
    enter() {
      clearHide();
      clearShow();
      showTimer = setTimeout(() => {
        showTimer = null;
        open = true;
        options.onShow();
      }, showDelay);
    },
    leave() {
      clearShow();
      clearHide();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        open = false;
        options.onHide();
      }, hideDelay);
    },
    cancel() {
      clearShow();
      clearHide();
      open = false;
      options.onHide();
    },
    clear() {
      clearShow();
      clearHide();
    },
    isOpen() {
      return open;
    },
  };
}
