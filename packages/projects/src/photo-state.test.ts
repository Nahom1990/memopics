import { describe, expect, it } from "vitest";

import { canTransitionPhoto, nextStateForPipeline, transitionPhoto } from "./photo-state";

describe("photo state machine", () => {
  it("moves through upload and processing into a terminal display state", () => {
    expect(transitionPhoto("uploading", "processing")).toBe("processing");
    expect(transitionPhoto("processing", "ready")).toBe("ready");
    expect(transitionPhoto("processing", "warning")).toBe("warning");
    expect(transitionPhoto("processing", "failed")).toBe("failed");
    expect(transitionPhoto("failed", "processing")).toBe("processing");
  });

  it("rejects impossible transitions", () => {
    expect(canTransitionPhoto("uploading", "ready")).toBe(false);
    expect(() => transitionPhoto("ready", "processing")).toThrow(/Invalid/);
  });

  it("maps pipeline results to ready, warning or failed", () => {
    expect(nextStateForPipeline({ warnings: [] })).toBe("ready");
    expect(nextStateForPipeline({ warnings: ["low-resolution"] })).toBe("warning");
    expect(nextStateForPipeline({ warnings: [], failure: "corrupt" })).toBe("failed");
  });
});
