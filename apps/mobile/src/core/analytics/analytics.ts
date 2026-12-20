import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import { AnalyticsQueue, RageDetector, viewOf } from "@myhoodora/api-contract/analytics";
import { currentLegalVersion } from "@myhoodora/api-contract/legal";
import { getAnalytics, logEvent, logScreenView, resetAnalyticsData, setAnalyticsCollectionEnabled } from "@react-native-firebase/analytics";
import { useSyncExternalStore } from "react";
import { AppState, Dimensions } from "react-native";
import type { ClientAnalyticsEvent } from "@myhoodora/api-contract/analytics";
import { setAnalyticsChoice } from "./consent-flag";
import type { AppConfig } from "@/core/config/env";
import { reportError } from "@/core/monitoring/monitoring";

/**
 * Usage analytics (Firebase Analytics, Google). Crashes stay with Sentry. Off until the person says yes
 * (docs/compliance/ndpa.md: non-essential analytics is opt-in), and only in production builds, so
 * development and QA never count as real use; firebase.json keeps it off until then and turns off the
 * advertising ID, Android ID and ad storage. Nothing personal is sent: no uid, no email, and screen
 * names are route patterns ("p/[id]"), never ids or text someone wrote.
 *
 * The choice is per phone (Firebase counts app installs, not accounts) and kept after logout: the
 * feed asks once (features/account/analytics-consent-card), Settings → Privacy changes it.
 */
export type AnalyticsChoice = "granted" | "denied";

/** Proof of the choice (NDPA: records of consent): what, when, and under which privacy policy. */
export interface AnalyticsConsent {
  choice: AnalyticsChoice;
  at: string;
  policy: string;
}

interface ConsentState {
  /** False until storage has been read: nothing is asked or sent before then. */
  loaded: boolean;
  consent: AnalyticsConsent | null;
}

const KEY = "analytics.consent.v1";

let production = false;
let state: ConsentState = { loaded: false, consent: null };
const listeners = new Set<() => void>();

export function analyticsEnabled(config: Pick<AppConfig, "appEnv">, consent: AnalyticsConsent | null): boolean {
  return config.appEnv === "production" && consent?.choice === "granted";
}

const enabled = () => analyticsEnabled({ appEnv: production ? "production" : "development" }, state.consent);

/**
 * Our own analytics (contract §59): the same screens, sent to our API under the same yes, in every build
 * (each build talks to its own API, and Admin → Analytics leaves staff and test accounts out). Signed-in
 * screens only: the events belong to the account, so they're deleted with it.
 */
/** Who is signed in and how to reach our API: set once by the root layout (connectOwnAnalytics). */
let own: {
  uid: () => string | null;
  send: (events: ClientAnalyticsEvent[]) => Promise<unknown>;
  /** Logs a yes or no on the server (POST /analytics/consent). */
  logConsent: (body: { choice: AnalyticsChoice; policy: string; via: "card" | "settings" | "sync"; at?: string }) => Promise<unknown>;
} | null = null;
const synced = new Set<string>();

function logConsent(consent: AnalyticsConsent, via: "card" | "settings" | "sync") {
  const uid = safeUid();
  if (!uid || !own) return;
  synced.add(uid);
  void own.logConsent({ choice: consent.choice, policy: consent.policy, via, ...(via === "sync" && { at: consent.at }) }).catch(() => undefined);
}
const ownQueue = new AnalyticsQueue({
  send: (events) => own?.send(events) ?? Promise.resolve(),
  appVersion: Application.nativeApplicationVersion ? `${Application.nativeApplicationVersion} (${Application.nativeBuildVersion ?? "?"})` : undefined,
});
let ownUid: string | null = null;

export function connectOwnAnalytics(connection: NonNullable<typeof own>): () => void {
  own = connection;
  // The background ends the screen's time and sends; coming back counts the screen again.
  const sub = AppState.addEventListener("change", (next) => {
    if (next === "background") void ownQueue.pause();
    else if (next === "active" && state.consent?.choice === "granted" && safeUid()) ownQueue.resume();
  });
  return () => sub.remove();
}

function trackOwn(name: string) {
  const uid = safeUid();
  if (uid !== ownUid) ownQueue.clear();
  ownUid = uid;
  // An answer given before signing in (or before this update) is logged once per account.
  if (uid && state.consent && !synced.has(uid)) logConsent(state.consent, "sync");
  if (!uid || state.consent?.choice !== "granted") return;
  ownQueue.screen(name);
}

function safeUid(): string | null {
  try {
    return own?.uid() ?? null;
  } catch {
    return null;
  }
}

function setState(next: ConsentState) {
  state = next;
  // The API tags each action with this answer (core/analytics/consent-flag).
  setAnalyticsChoice(next.consent?.choice ?? null);
  // Without the Firebase files the native app isn't configured and every call throws: stay off.
  safely(() => setAnalyticsCollectionEnabled(getAnalytics(), enabled()));
  listeners.forEach((l) => l());
}

function parse(raw: string | null): AnalyticsConsent | null {
  try {
    const value = raw ? (JSON.parse(raw) as Partial<AnalyticsConsent>) : null;
    return value && (value.choice === "granted" || value.choice === "denied") && value.at && value.policy ? (value as AnalyticsConsent) : null;
  } catch {
    return null;
  }
}

export async function initAnalytics(config: Pick<AppConfig, "appEnv">): Promise<void> {
  production = config.appEnv === "production";
  // If storage can't be read, treat it as "not asked": collection stays off.
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  setState({ loaded: true, consent: parse(raw) });
}

/** Yes or no, from the feed card or Settings. Saying no also clears what Firebase holds on this phone. */
export async function setAnalyticsConsent(choice: AnalyticsChoice, via: "card" | "settings" = "settings"): Promise<void> {
  const wasGranted = state.consent?.choice === "granted";
  const consent: AnalyticsConsent = { choice, at: new Date().toISOString(), policy: currentLegalVersion("privacy").version };
  setState({ loaded: true, consent });
  logConsent(consent, via);
  if (choice === "denied") ownQueue.clear();
  if (choice === "denied" && wasGranted) safely(() => resetAnalyticsData(getAnalytics()));
  await AsyncStorage.setItem(KEY, JSON.stringify(consent)).catch(() => undefined);
}

export function useAnalyticsConsent(): ConsentState {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => state,
  );
}

/** The route pattern for analytics: groups like "(app)" dropped, dynamic segments kept as "[id]". */
export function screenName(segments: readonly string[]): string {
  const name = segments.filter((s) => !(s.startsWith("(") && s.endsWith(")"))).join("/");
  return name || "index";
}

const rage = new RageDetector();

/**
 * Where on the screen a tap landed, after a yes (contract §59): across 0 to 1, down in points from the top
 * of the screen, and whether it was a rage tap. The app keeps no element names: position only.
 */
export function trackTouch(pageX: number, pageY: number, at: number): void {
  if (state.consent?.choice !== "granted" || !safeUid()) return;
  const { width } = Dimensions.get("window");
  ownQueue.tap({
    x: width ? Math.round((pageX / width) * 100) / 100 : 0,
    y: Math.round(pageY),
    view: viewOf(width),
    ...(rage.hit(at, pageX, pageY) && { rage: true }),
  });
}

export function trackScreen(segments: readonly string[]): void {
  const name = screenName(segments);
  trackOwn(name);
  if (!enabled()) return;
  safely(() => logScreenView(getAnalytics(), { screen_name: name, screen_class: name }));
}

/** A named product event. Parameters must never hold personal data or anything a neighbour wrote. */
export function trackEvent(name: string, params?: Record<string, string | number | boolean>): void {
  if (!enabled()) return;
  safely(async () => logEvent(getAnalytics(), name, params));
}

function safely(call: () => Promise<void>): void {
  try {
    void call().catch((error: unknown) => reportError(error, "analytics"));
  } catch (error) {
    reportError(error, "analytics");
  }
}
