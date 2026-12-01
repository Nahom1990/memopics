import { createTransport, type Transporter } from "nodemailer";
import { Resend } from "resend";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MagicLinkEmail {
  to: string;
  url: string;
  expiresMinutes?: number;
  brandName?: string;
}

export interface EmailProvider {
  readonly id: "smtp" | "resend";
  send(message: EmailMessage): Promise<void>;
  sendMagicLink(input: MagicLinkEmail): Promise<void>;
}

export type EmailProviderConfig =
  | {
      provider: "smtp";
      from: string;
      host: string;
      port: number;
      secure?: boolean;
    }
  | {
      provider: "resend";
      from: string;
      apiKey: string;
    };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function magicLinkMessage(input: MagicLinkEmail): EmailMessage {
  const brand = input.brandName ?? "Luma";
  const minutes = input.expiresMinutes ?? 15;
  const safeUrl = escapeHtml(input.url);

  return {
    to: input.to,
    subject: `Sign in to ${brand}`,
    text: `Use this link to sign in to ${brand}:\n\n${input.url}\n\nThis link expires in ${minutes} minutes. If you did not request it, you can ignore this email.`,
    html: `<p>Use this link to sign in to <strong>${escapeHtml(brand)}</strong>:</p><p><a href="${safeUrl}">Sign in to ${escapeHtml(brand)}</a></p><p>This link expires in ${minutes} minutes. If you did not request it, you can ignore this email.</p>`,
  };
}

type MailTransport = Pick<Transporter, "sendMail">;

export class SmtpEmailProvider implements EmailProvider {
  readonly id = "smtp" as const;
  private readonly transport: MailTransport;
  private readonly from: string;

  constructor(
    config: { from: string; host: string; port: number; secure?: boolean },
    transport?: MailTransport,
  ) {
    this.from = config.from;
    this.transport =
      transport ??
      createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure ?? config.port === 465,
      });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }

  async sendMagicLink(input: MagicLinkEmail): Promise<void> {
    await this.send(magicLinkMessage(input));
  }
}

export interface ResendClientLike {
  emails: {
    send(input: {
      from: string;
      to: string;
      subject: string;
      text: string;
      html: string;
    }): Promise<{ error?: { message?: string } | null }>;
  };
}

export class ResendEmailProvider implements EmailProvider {
  readonly id = "resend" as const;
  private readonly client: ResendClientLike;
  private readonly from: string;

  constructor(config: { from: string; apiKey: string }, client?: ResendClientLike) {
    this.from = config.from;
    this.client = client ?? (new Resend(config.apiKey) as unknown as ResendClientLike);
  }

  async send(message: EmailMessage): Promise<void> {
    const result = await this.client.emails.send({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });

    if (result.error) {
      throw new Error(`Resend rejected the email: ${result.error.message ?? "unknown error"}`);
    }
  }

  async sendMagicLink(input: MagicLinkEmail): Promise<void> {
    await this.send(magicLinkMessage(input));
  }
}

export function createEmailProvider(config: EmailProviderConfig): EmailProvider {
  switch (config.provider) {
    case "smtp":
      return new SmtpEmailProvider(config);
    case "resend":
      return new ResendEmailProvider(config);
    default: {
      const exhaustive: never = config;
      throw new Error(`Unsupported email provider: ${JSON.stringify(exhaustive)}`);
    }
  }
}
