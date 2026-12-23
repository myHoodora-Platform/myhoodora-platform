import { ANALYTICS_HEADER } from "@myhoodora/api-contract/analytics";

/** Where the browser keeps the "Help improve myHoodora" choice (lib/analytics/usage.ts). */
export const USAGE_KEY = "mh-usage-analytics.v1";

type Choice = "granted" | "denied" | null;
let choice: Choice | undefined;

/** Called by usage.ts whenever the choice is read or changes. */
export function setUsageChoice(next: Choice): void {
  choice = next;
}

function read(): Choice {
  if (choice !== undefined) return choice;
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(USAGE_KEY);
    const c = raw ? (JSON.parse(raw) as { choice?: string }).choice : null;
    choice = c === "granted" || c === "denied" ? c : null;
  } catch {
    choice = null;
  }
  return choice;
}

/** Tells the API this browser's answer, so each action is tagged with it (contract §59). None if never asked. */
export function analyticsHeader(): Record<string, string> {
  const c = read();
  return c ? { [ANALYTICS_HEADER]: c === "granted" ? "yes" : "no" } : {};
}
