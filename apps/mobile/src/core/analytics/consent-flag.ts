import { ANALYTICS_HEADER } from "@myhoodora/api-contract/analytics";

/**
 * This phone's "Help improve myHoodora" answer, for the API client: no imports, so the client doesn't
 * load the analytics SDK. Set by core/analytics/analytics.ts whenever the choice is read or changed.
 */
let choice: "granted" | "denied" | null = null;

export function setAnalyticsChoice(next: "granted" | "denied" | null): void {
  choice = next;
}

/** Tells the API this phone's answer, so each action is tagged with it (contract §59). None if never asked. */
export function analyticsHeader(): Record<string, string> {
  return choice ? { [ANALYTICS_HEADER]: choice === "granted" ? "yes" : "no" } : {};
}
