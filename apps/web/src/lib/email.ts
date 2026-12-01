import { createEmailProvider, type EmailProvider } from "@photobook/auth";

import { serverEnv } from "@/env";

let provider: EmailProvider | undefined;

export function getEmailProvider(): EmailProvider {
  if (provider) {
    return provider;
  }

  provider =
    serverEnv.EMAIL_PROVIDER === "resend"
      ? createEmailProvider({
          provider: "resend",
          from: serverEnv.EMAIL_FROM,
          apiKey: serverEnv.RESEND_API_KEY ?? "",
        })
      : createEmailProvider({
          provider: "smtp",
          from: serverEnv.EMAIL_FROM,
          host: serverEnv.SMTP_HOST,
          port: serverEnv.SMTP_PORT,
        });

  return provider;
}
