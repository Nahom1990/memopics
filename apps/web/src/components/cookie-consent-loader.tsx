"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const CookieConsent = dynamic(
  () => import("./cookie-consent").then((module) => module.CookieConsent),
  { ssr: false },
);

/**
 * The consent notice is not needed for first paint. Load it once the browser
 * is idle so its UI code stays out of the initial JavaScript budget.
 */
export function CookieConsentLoader() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setReady(true), { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(() => setReady(true), 250);
    return () => window.clearTimeout(id);
  }, []);

  return ready ? <CookieConsent /> : null;
}
