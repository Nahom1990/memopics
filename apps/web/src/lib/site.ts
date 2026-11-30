import { publicEnv, serverEnv } from "@/env";

export interface SocialLink {
  label: string;
  href: string;
}

const socialCandidates: SocialLink[] = [
  { label: "TikTok", href: serverEnv.SOCIAL_TIKTOK ?? "" },
  { label: "Instagram", href: serverEnv.SOCIAL_INSTAGRAM ?? "" },
  { label: "Facebook", href: serverEnv.SOCIAL_FACEBOOK ?? "" },
  { label: "WhatsApp", href: serverEnv.SOCIAL_WHATSAPP ?? "" },
  { label: "Telegram", href: serverEnv.SOCIAL_TELEGRAM ?? "" },
  { label: "YouTube", href: serverEnv.SOCIAL_YOUTUBE ?? "" },
  { label: "Pinterest", href: serverEnv.SOCIAL_PINTEREST ?? "" },
];

export const siteConfig = {
  name: publicEnv.NEXT_PUBLIC_BRAND_NAME,
  primarySlogan: publicEnv.NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY,
  secondarySlogan: publicEnv.NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY,
  url: publicEnv.NEXT_PUBLIC_SITE_URL,
  canonicalUrl: serverEnv.SITE_CANONICAL_URL,
  domain: serverEnv.SITE_DOMAIN,
  apiUrl: publicEnv.NEXT_PUBLIC_API_URL,
  description: `${publicEnv.NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY} ${publicEnv.NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY} A warm, editorial photo book platform: design your book, approve a proof, and let a small studio print and bind it.`,
  currency: serverEnv.CURRENCY,
  locale: serverEnv.DEFAULT_LOCALE,
  legalReviewStatus: serverEnv.LEGAL_REVIEW_STATUS,
  contactEmail: serverEnv.CONTACT_EMAIL,
  socials: socialCandidates.filter((social) => social.href.length > 0),
} as const;
