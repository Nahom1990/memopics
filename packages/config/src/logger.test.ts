import { describe, expect, it } from "vitest";

import { createLogger, createRequestId, resolveRequestId } from "./logger";

describe("request ids", () => {
  it("generates unique UUIDs", () => {
    const first = createRequestId();
    const second = createRequestId();

    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(first).not.toBe(second);
  });

  it("keeps a safe caller-provided request id", () => {
    expect(resolveRequestId("req-12345678")).toBe("req-12345678");
  });

  it("rejects unsafe request ids", () => {
    const id = resolveRequestId("bad id with spaces");

    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveRequestId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("handles array headers", () => {
    expect(resolveRequestId(["req-abcdefgh", "other"])).toBe("req-abcdefgh");
  });
});

describe("createLogger", () => {
  it("creates a silent logger for tests", () => {
    const logger = createLogger({ name: "test-service", level: "silent" });

    expect(logger.level).toBe("silent");
    expect(() => logger.info({ password: "secret" }, "redaction configured")).not.toThrow();
  });
});
