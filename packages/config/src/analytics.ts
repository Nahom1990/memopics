export type AnalyticsProviderId = "none" | "cloudflare";

export interface ConsentState {
  /** Essential cookies never require consent, but analytics must be explicit. */
  analytics: boolean;
  marketing: boolean;
}

export interface AnalyticsEvent {
  name: string;
  properties?: Record<string, string | number | boolean>;
}

export interface AnalyticsProvider {
  readonly id: AnalyticsProviderId;
  readonly enabled: boolean;
  track(event: AnalyticsEvent, consent: ConsentState): void;
  pageView(path: string, consent: ConsentState): void;
}

export class NoopAnalyticsProvider implements AnalyticsProvider {
  readonly id = "none" as const;
  readonly enabled = false;

  track(): void {
    // Intentionally empty: analytics are disabled by default.
  }

  pageView(): void {
    // Intentionally empty: analytics are disabled by default.
  }
}

/**
 * Consent gate shared by future adapters. The default provider is disabled and
 * no analytics dependency is loaded until the owner enables one.
 */
export function shouldTrack(consent: ConsentState): boolean {
  return consent.analytics === true;
}

export function createAnalyticsProvider(provider: AnalyticsProviderId): AnalyticsProvider {
  switch (provider) {
    case "none":
      return new NoopAnalyticsProvider();
    case "cloudflare":
      // Cloudflare Web Analytics is the preferred future adapter. It is not
      // implemented until the owner opts in and a consent UI exists.
      return new NoopAnalyticsProvider();
    default: {
      const exhaustive: never = provider;
      throw new Error(`Unsupported analytics provider: ${String(exhaustive)}`);
    }
  }
}
