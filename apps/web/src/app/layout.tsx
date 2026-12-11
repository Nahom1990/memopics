import type { Metadata, Viewport } from "next";
import { getMessages, getTranslations } from "next-intl/server";

import { ClientCopyProvider } from "@/components/client-copy";
import { CookieConsentLoader } from "@/components/cookie-consent-loader";
import { JsonLd } from "@/components/json-ld";
import { SiteChrome } from "@/components/site-chrome";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { fraunces, manrope, notoSansEthiopic, notoSerifEthiopic } from "@/fonts";
import { getSiteSettings } from "@/lib/site-settings";
import { siteConfig } from "@/lib/site";

import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  const settings = await getSiteSettings();
  const title = `${settings.brand.name} — ${settings.brand.primarySlogan}`;

  return {
    metadataBase: new URL(siteConfig.canonicalUrl),
    title: {
      default: title,
      template: `%s · ${settings.brand.name}`,
    },
    description: t("homeDescription"),
    applicationName: settings.brand.name,
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      siteName: settings.brand.name,
      title,
      description: t("homeDescription"),
      url: "/",
      locale: "en_ET",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: t("homeDescription"),
    },
    robots: { index: true, follow: true },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f4ede3",
  colorScheme: "light",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [settings, messages, t, nav] = await Promise.all([
    getSiteSettings(),
    getMessages(),
    getTranslations("meta"),
    getTranslations("nav"),
  ]);

  const organization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: settings.brand.name,
    url: siteConfig.canonicalUrl,
    slogan: settings.brand.primarySlogan,
    description: t("homeDescription"),
    ...(settings.contactEmail ? { email: settings.contactEmail } : {}),
    ...(settings.socials.length > 0
      ? { sameAs: settings.socials.map((social) => social.href) }
      : {}),
  };

  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${manrope.variable} ${notoSansEthiopic.variable} ${notoSerifEthiopic.variable}`}
    >
      <body>
        <ClientCopyProvider messages={messages}>
          <SiteChrome
            header={<SiteHeader brand={settings.brand.name} />}
            footer={<SiteFooter settings={settings} />}
            utilities={<CookieConsentLoader />}
            skipLink={nav("skip")}
          >
            {children}
          </SiteChrome>
        </ClientCopyProvider>
        <JsonLd data={organization} />
      </body>
    </html>
  );
}
