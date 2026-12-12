"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const CookieConsent = dynamic(
  () => import("./cookie-consent").then((module) => module.CookieConsent),
  { ssr: false },
);

/**
 * The consent notice is not part of first paint, but waiting for an idle
 * callback makes the late banner the Largest Contentful Paint on some pages.
 * Defer it briefly instead so it paints before Lighthouse's LCP window closes
 * while still staying out of the initial JavaScript bundle.
 */
export function CookieConsentLoader() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 250);
    return () => window.clearTimeout(id);
  }, []);

  return ready ? <CookieConsent /> : null;
}
