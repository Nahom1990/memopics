import "server-only";

import { cache } from "react";
import { z } from "zod";

import { siteConfig } from "./site";
import { fetchContentSettings } from "./content-service";

const brandSchema = z
  .object({
    name: z.string().optional(),
    primarySlogan: z.string().optional(),
    secondarySlogan: z.string().optional(),
  })
  .passthrough();

const currencySchema = z
  .object({
    code: z.string().optional(),
    locale: z.string().optional(),
  })
  .passthrough();

const socialsSchema = z
  .object({
    tiktok: z.string().optional(),
    instagram: z.string().optional(),
    facebook: z.string().optional(),
    whatsapp: z.string().optional(),
    telegram: z.string().optional(),
    youtube: z.string().optional(),
    pinterest: z.string().optional(),
  })
  .passthrough();

export interface SocialLink {
  key: string;
  label: string;
  href: string;
}

function safeHttpUrl(value: string | undefined): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

const socialOrder: Array<[keyof typeof socialsSchema.shape, string]> = [
  ["tiktok", "TikTok"],
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["whatsapp", "WhatsApp"],
  ["telegram", "Telegram"],
  ["youtube", "YouTube"],
  ["pinterest", "Pinterest"],
];

const envSocials: Record<string, string | undefined> = {
  tiktok: process.env.SOCIAL_TIKTOK,
  instagram: process.env.SOCIAL_INSTAGRAM,
  facebook: process.env.SOCIAL_FACEBOOK,
  whatsapp: process.env.SOCIAL_WHATSAPP,
  telegram: process.env.SOCIAL_TELEGRAM,
  youtube: process.env.SOCIAL_YOUTUBE,
  pinterest: process.env.SOCIAL_PINTEREST,
};

export interface SiteSettings {
  brand: {
    name: string;
    primarySlogan: string;
    secondarySlogan: string;
  };
  currency: {
    code: string;
    locale: string;
  };
  contactEmail: string | undefined;
  socials: SocialLink[];
}

export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  let raw: Record<string, unknown> = {};
  try {
    raw = await fetchContentSettings();
  } catch {
    raw = {};
  }

  const brand = brandSchema.safeParse(raw.brand).success ? brandSchema.parse(raw.brand) : {};
  const currency = currencySchema.safeParse(raw.currency).success
    ? currencySchema.parse(raw.currency)
    : {};
  const socials = socialsSchema.safeParse(raw.socials).success
    ? socialsSchema.parse(raw.socials)
    : {};

  const contact = z.object({ email: z.string().optional() }).passthrough().safeParse(raw.contact);
  const contactEmail =
    (contact.success ? contact.data.email?.trim() : undefined) || siteConfig.contactEmail;

  return {
    brand: {
      name: brand.name?.trim() || siteConfig.name,
      primarySlogan: brand.primarySlogan?.trim() || siteConfig.primarySlogan,
      secondarySlogan: brand.secondarySlogan?.trim() || siteConfig.secondarySlogan,
    },
    currency: {
      code: currency.code?.trim() || siteConfig.currency,
      locale: currency.locale?.trim() || siteConfig.locale,
    },
    contactEmail: contactEmail || undefined,
    socials: socialOrder.flatMap(([key, label]) => {
      const href = safeHttpUrl(socials[key]?.trim() || envSocials[key]?.trim());
      return href ? [{ key, label, href }] : [];
    }),
  };
});

/** Pure helper used by footer tests and the fallback renderer. */
export function socialLinksFromValues(values: Record<string, string | undefined>): SocialLink[] {
  return socialOrder.flatMap(([key, label]) => {
    const href = safeHttpUrl(values[key]?.trim());
    return href ? [{ key, label, href }] : [];
  });
}
