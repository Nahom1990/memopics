import { afterEach, describe, expect, it, vi } from "vitest";

import { createHoverIntent } from "./photo-preview-hover";

describe("createHoverIntent", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows after the hover delay and hides after the leave delay", () => {
    vi.useFakeTimers();
    const onShow = vi.fn();
    const onHide = vi.fn();
    const intent = createHoverIntent({ onShow, onHide });
    intent.enter();
    vi.advanceTimersByTime(249);
    expect(onShow).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onShow).toHaveBeenCalledOnce();
    intent.leave();
    vi.advanceTimersByTime(79);
    expect(onHide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onHide).toHaveBeenCalledOnce();
  });

  it("cancels a pending show when the pointer leaves", () => {
    vi.useFakeTimers();
    const onShow = vi.fn();
    const onHide = vi.fn();
    const intent = createHoverIntent({ onShow, onHide });
    intent.enter();
    intent.leave();
    vi.advanceTimersByTime(1_000);
    expect(onShow).not.toHaveBeenCalled();
    expect(onHide).toHaveBeenCalledOnce();
  });

  it("cancels both timers explicitly", () => {
    vi.useFakeTimers();
    const onShow = vi.fn();
    const onHide = vi.fn();
    const intent = createHoverIntent({ onShow, onHide });
    intent.enter();
    intent.cancel();
    vi.advanceTimersByTime(1_000);
    expect(onShow).not.toHaveBeenCalled();
    expect(onHide).toHaveBeenCalledOnce();
    expect(intent.isOpen()).toBe(false);
  });
});
