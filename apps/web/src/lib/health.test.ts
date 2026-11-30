import { describe, expect, it } from "vitest";

import { createHealthPayload } from "./health";

describe("createHealthPayload", () => {
  it("returns a stable liveness payload", () => {
    const payload = createHealthPayload("web", {
      version: "1.2.3",
      now: new Date("2026-01-01T00:00:00.000Z"),
      uptimeSeconds: 42,
    });

    expect(payload).toEqual({
      status: "ok",
      service: "web",
      version: "1.2.3",
      timestamp: "2026-01-01T00:00:00.000Z",
      uptimeSeconds: 42,
    });
  });
});
