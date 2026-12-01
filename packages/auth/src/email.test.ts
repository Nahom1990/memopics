import { describe, expect, it, vi } from "vitest";

import {
  createEmailProvider,
  magicLinkMessage,
  ResendEmailProvider,
  SmtpEmailProvider,
} from "./email";

describe("magic link email", () => {
  it("uses Luma branding and escapes the link", () => {
    const message = magicLinkMessage({
      to: "person@example.com",
      url: "https://luma.com.et/api/auth/callback/email?token=abc&email=a%40b",
    });

    expect(message.subject).toBe("Sign in to Luma");
    expect(message.text).toContain("https://luma.com.et");
    expect(message.html).toContain("&amp;");
    expect(message.html).not.toContain("&email");
    expect(message.to).toBe("person@example.com");
  });
});

describe("SmtpEmailProvider", () => {
  it("sends through the injected Mailpit-compatible transport", async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    const provider = new SmtpEmailProvider(
      { from: "Luma <no-reply@luma.test>", host: "localhost", port: 1025 },
      { sendMail },
    );

    await provider.sendMagicLink({ to: "person@example.com", url: "https://luma.test/magic" });

    expect(provider.id).toBe("smtp");
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Luma <no-reply@luma.test>",
        to: "person@example.com",
        subject: "Sign in to Luma",
      }),
    );
  });
});

describe("ResendEmailProvider", () => {
  it("sends through Resend and surfaces provider errors", async () => {
    const send = vi.fn().mockResolvedValue({ error: null });
    const provider = new ResendEmailProvider(
      { from: "Luma <no-reply@luma.com.et>", apiKey: "test-key" },
      { emails: { send } },
    );

    await provider.sendMagicLink({ to: "person@example.com", url: "https://luma.test/magic" });
    expect(provider.id).toBe("resend");
    expect(send).toHaveBeenCalledOnce();

    send.mockResolvedValueOnce({ error: { message: "rate limited" } });
    await expect(
      provider.send({ to: "x@example.com", subject: "Hi", text: "Hi", html: "<p>Hi</p>" }),
    ).rejects.toThrow("rate limited");
  });
});

describe("createEmailProvider", () => {
  it("creates the configured adapter", () => {
    expect(
      createEmailProvider({
        provider: "smtp",
        from: "Luma <no-reply@luma.test>",
        host: "localhost",
        port: 1025,
      }),
    ).toBeInstanceOf(SmtpEmailProvider);
    expect(
      createEmailProvider({
        provider: "resend",
        from: "Luma <no-reply@luma.com.et>",
        apiKey: "key",
      }),
    ).toBeInstanceOf(ResendEmailProvider);
  });
});
