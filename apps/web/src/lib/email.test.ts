import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  serverEnv: {
    EMAIL_PROVIDER: "resend",
    EMAIL_FROM: "Luma <no-reply@luma.test>",
    RESEND_API_KEY: "test-resend-key",
    SMTP_HOST: "localhost",
    SMTP_PORT: 1025,
  },
}));

const { getEmailProvider } = await import("./email");

describe("email provider selection", () => {
  it("uses Resend when configured", () => {
    expect(getEmailProvider().id).toBe("resend");
  });
});
