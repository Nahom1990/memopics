import { createEmailProvider, type EmailProvider } from "@photobook/auth";

import { env } from "../env";

let provider: EmailProvider | undefined;

export function getEmailProvider(): EmailProvider {
  if (provider) return provider;

  if (env.NODE_ENV === "test") {
    provider = {
      id: "smtp",
      async send() {},
      async sendMagicLink() {},
    };
    return provider;
  }

  provider =
    env.EMAIL_PROVIDER === "resend"
      ? createEmailProvider({
          provider: "resend",
          from: env.EMAIL_FROM,
          apiKey: env.RESEND_API_KEY ?? "",
        })
      : createEmailProvider({
          provider: "smtp",
          from: env.EMAIL_FROM,
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
        });

  return provider;
}
