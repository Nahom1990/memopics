import { publicEnv, serverEnv } from "@/env";

export interface SocialLink {
  label: string;
  href: string;
}

const socialCandidates: SocialLink[] = [
  { label: "TikTok", href: serverEnv.SOCIAL_TIKTOK },
  { label: "Instagram", href: serverEnv.SOCIAL_INSTAGRAM },
  { label: "Facebook", href: serverEnv.SOCIAL_FACEBOOK },
  { label: "WhatsApp", href: serverEnv.SOCIAL_WHATSAPP },
  { label: "Telegram", href: serverEnv.SOCIAL_TELEGRAM },
  { label: "YouTube", href: serverEnv.SOCIAL_YOUTUBE },
  { label: "Pinterest", href: serverEnv.SOCIAL_PINTEREST },
];

export const siteConfig = {
  name: publicEnv.NEXT_PUBLIC_BRAND_NAME,
  url: publicEnv.NEXT_PUBLIC_SITE_URL,
  apiUrl: publicEnv.NEXT_PUBLIC_API_URL,
  description:
    "A warm, editorial photo book platform. Design your book, approve a proof, and let a small studio print and bind it.",
  contactEmail: serverEnv.CONTACT_EMAIL,
  socials: socialCandidates.filter((social) => social.href.length > 0),
} as const;
