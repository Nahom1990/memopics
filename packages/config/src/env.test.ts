import { describe, expect, it } from "vitest";
import { z } from "zod";

import { baseServerEnvSchema, emptyStringToUndefined, optionalUrl, parseEnv } from "./env";

describe("parseEnv", () => {
  it("applies defaults for an empty environment", () => {
    const env = parseEnv(baseServerEnvSchema, {});

    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_VERSION).toBe("0.0.0");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.SENTRY_DSN).toBeUndefined();
  });

  it("treats an empty Sentry DSN as disabled", () => {
    const env = parseEnv(baseServerEnvSchema, { SENTRY_DSN: "" });

    expect(env.SENTRY_DSN).toBeUndefined();
  });

  it("accepts a valid Sentry DSN", () => {
    const env = parseEnv(baseServerEnvSchema, { SENTRY_DSN: "https://key@sentry.example.com/1" });

    expect(env.SENTRY_DSN).toBe("https://key@sentry.example.com/1");
  });

  it("rejects invalid values with a message that omits the value", () => {
    const schema = z.object({ PORT: z.coerce.number().int().positive() });

    expect(() => parseEnv(schema, { PORT: "not-a-port" })).toThrow(
      /Invalid environment configuration: PORT:/,
    );
    expect(() => parseEnv(schema, { PORT: "not-a-port" })).not.toThrow(/not-a-port/);
  });
});

describe("emptyStringToUndefined", () => {
  it("maps blank strings to undefined and keeps other values", () => {
    expect(emptyStringToUndefined("  ")).toBeUndefined();
    expect(emptyStringToUndefined("value")).toBe("value");
    expect(emptyStringToUndefined(42)).toBe(42);
  });
});

describe("optionalUrl", () => {
  it("rejects malformed URLs", () => {
    expect(() => optionalUrl.parse("not a url")).toThrow();
  });
});
