"use client";

import { useSyncExternalStore } from "react";
import type { User } from "firebase/auth";
import { AnalyticsQueue, RageDetector, screenPattern, viewOf, type ClientAnalyticsEvent } from "@myhoodora/api-contract/analytics";
import { ANALYTICS_POLICY_VERSION, shouldAskAnalytics } from "@myhoodora/api-contract/app-config";
import { apiFetch } from "../api/client";
import { setUsageChoice, USAGE_KEY } from "./consent-flag";

/**
 * "Help improve myHoodora" on the web (contract §59; docs/compliance/ndpa.md: non-essential analytics is
 * opt-in). Screens are counted only after a yes: the screens they open (route patterns, never ids or
 * anything written) and how long they stay go to our own API, nowhere else. Actions (posted, reacted…)
 * are recorded by the API for everyone, tagged with this answer through the `X-Analytics: yes | no`
 * header (lib/analytics/consent-flag.ts). Each answer is logged on the server. The choice is kept in this browser, like the
 * app keeps it per phone, with when and under which policy it was made.
 */
export type UsageChoice = "granted" | "denied";
export interface UsageConsent {
  choice: UsageChoice;
  at: string;
  policy: string;
}
interface State {
  loaded: boolean;
  consent: UsageConsent | null;
}

const KEY = USAGE_KEY;
const SERVER: State = { loaded: false, consent: null };
let state: State = SERVER;
const listeners = new Set<() => void>();
let signedIn: User | null = null;

const queue = new AnalyticsQueue({
  send: (events: ClientAnalyticsEvent[]) => (signedIn ? apiFetch(signedIn, "/analytics/events", { method: "POST", json: { events }, keepalive: true }) : Promise.resolve()),
});

function parse(raw: string | null): UsageConsent | null {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<UsageConsent>) : null;
    return v && (v.choice === "granted" || v.choice === "denied") && typeof v.at === "string" && typeof v.policy === "string" ? (v as UsageConsent) : null;
  } catch {
    return null;
  }
}

function load(): State {
  if (!state.loaded && typeof window !== "undefined") {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch {
      // Storage blocked: treat as never asked, so nothing is sent.
    }
    state = { loaded: true, consent: parse(raw) };
    setUsageChoice(state.consent?.choice ?? null);
  }
  return state;
}

/** Logs the answer on the server (NDPA: a record of each yes and no). Never blocks or fails the choice. */
function logConsent(user: User, consent: UsageConsent, via: "card" | "settings" | "sync") {
  void apiFetch(user, "/analytics/consent", { method: "POST", json: { choice: consent.choice, policy: consent.policy, via, ...(via === "sync" && { at: consent.at }) } }).catch(() => undefined);
}
const synced = new Set<string>();

/** Yes or no, from the feed card or Settings → Privacy. A no drops anything not yet sent. */
export function setUsageConsent(choice: UsageChoice, via: "card" | "settings" = "settings"): void {
  const consent: UsageConsent = { choice, at: new Date().toISOString(), policy: ANALYTICS_POLICY_VERSION };
  state = { loaded: true, consent };
  setUsageChoice(choice);
  if (signedIn) {
    logConsent(signedIn, consent, via);
    synced.add(signedIn.uid);
  }
  if (choice === "denied") queue.clear();
  try {
    window.localStorage.setItem(KEY, JSON.stringify(consent));
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((l) => l());
}

export function useUsageConsent(): State {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    load,
    () => SERVER,
  );
}

/** Whether to show the question: never answered, or answered under an older analytics policy. */
export const shouldAskUsage = (consent: UsageConsent | null) => shouldAskAnalytics(consent, 0, new Date());

/** A page was shown to a signed-in person. Staff pages are never counted. */
export function trackPage(user: User | null, path: string): void {
  if (signedIn && user?.uid !== signedIn.uid) queue.clear();
  signedIn = user;
  const consent = load().consent;
  // An answer given on this browser before signing in (or before this update) is logged once per account.
  if (user && consent && !synced.has(user.uid)) {
    synced.add(user.uid);
    logConsent(user, consent, "sync");
  }
  if (!user || consent?.choice !== "granted" || path.startsWith("/admin")) return;
  queue.screen(path);
}

/** The tab was hidden or closed: ends the current page's time and sends what's waiting. */
export function pauseUsage(): void {
  void queue.pause();
}

/** Back on the tab: the page still showing counts again. */
export function resumeUsage(): void {
  if (signedIn && load().consent?.choice === "granted") queue.resume();
}

const INTERACTIVE = "a[href],button,[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=radio],[role=option],summary,input,select,textarea,label,[data-track]";
const rage = new RageDetector();

/**
 * What a tap hit, without anything a neighbour wrote: `data-track` if set; a link's destination as a
 * pattern ("link /p/[id]"); a field's kind ("input email"); otherwise a button's own short name, unless it
 * sits in content someone wrote (`data-private`, posts, comments, messages). Exported for tests.
 */
export function tapTarget(el: Element | null): string | undefined {
  if (!el) return undefined;
  const track = el.closest("[data-track]")?.getAttribute("data-track");
  if (track) return track;
  const hit = el.closest(INTERACTIVE);
  if (!hit) return undefined;
  const tag = hit.tagName.toLowerCase();
  if (tag === "a") {
    const href = hit.getAttribute("href") ?? "";
    if (/^(https?:)?\/\//i.test(href) && !href.includes(window.location.host)) return "link (other site)";
    try {
      return `link ${screenPattern(new URL(href, window.location.href).pathname)}`;
    } catch {
      return "link";
    }
  }
  if (tag === "input" || tag === "select" || tag === "textarea") return `${tag} ${(hit as HTMLInputElement).type || ""}`.trim();
  const role = hit.getAttribute("role") ?? tag;
  if (hit.closest("[data-private]")) return role;
  const name = (hit.getAttribute("aria-label") || hit.textContent || "").replace(/\s+/g, " ").trim();
  // Labels are sentence case ("Mark as sold"); two or more capitalised words is likely a person's name.
  const capitals = name.split(" ").filter((w) => /^[A-Z]/.test(w)).length;
  return name && name.length <= 30 && capitals <= 1 && !/\d{3,}/.test(name) ? `${role} ${name}` : role;
}

const KIND: Record<string, string> = { img: "photo", picture: "photo", svg: "icon", path: "icon", video: "video", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading", p: "text", span: "text", li: "text", strong: "text", em: "text", time: "date", small: "text", label: "text" };
const AREA: [string, string][] = [
  ["[data-area]", ""],
  ["[role=dialog]", "popup"],
  ["article", "card"],
  ["header", "top bar"],
  ["nav", "menu"],
  ["aside", "side panel"],
  ["footer", "footer"],
  ["form", "form"],
  ["main", "page"],
];

/**
 * A tap that did nothing: what kind of thing it landed on ("photo", "text", "heading", "empty space"),
 * where ("in post", "in top bar") and whether it looked tappable (a pointer cursor). Never the words on it.
 * Exported for tests.
 */
export function deadTarget(el: Element | null): string {
  if (!el) return "empty space";
  const kind = KIND[el.tagName.toLowerCase()] ?? "empty space";
  let where = "";
  for (const [sel, word] of AREA) {
    const hit = el.closest(sel);
    if (hit) {
      where = word || hit.getAttribute("data-area") || "";
      break;
    }
  }
  let looks = false;
  try {
    looks = window.getComputedStyle(el).cursor === "pointer";
  } catch {
    // No styles (tests): leave it out.
  }
  return `${kind}${where ? ` in ${where}` : ""}${looks ? " (looks tappable)" : ""}`;
}

/** A click or tap on a page, after a yes: what it hit (or nothing), where, and whether it was a rage tap. */
export function trackTap(e: MouseEvent): void {
  if (!signedIn || load().consent?.choice !== "granted" || window.location.pathname.startsWith("/admin")) return;
  const el = e.target instanceof Element ? e.target : null;
  const target = tapTarget(el);
  queue.tap({
    target: target ?? deadTarget(el),
    x: window.innerWidth ? Math.round((e.clientX / window.innerWidth) * 100) / 100 : 0,
    y: Math.round(e.pageY),
    view: viewOf(window.innerWidth),
    ...(rage.hit(e.timeStamp, e.clientX, e.clientY) && { rage: true }),
    ...(!target && { dead: true }),
  });
}

/** Signed out: forget anything not yet sent. */
export function forgetUsage(): void {
  queue.clear();
  signedIn = null;
}
