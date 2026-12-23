/**
 * Product analytics rules (docs/api-contract.md §59). Mirrors `@myhoodora/api-contract/analytics` (the API
 * doesn't import the contract). Pure, so they're tested without a database.
 */

export const SERVER_EVENTS = [
  "post_created",
  "comment_created",
  "reaction_added",
  "poll_voted",
  "event_rsvp",
  "post_shared",
  "post_saved",
  "conversation_started",
  "group_chat_created",
  "message_sent",
  "listing_created",
  "group_created",
  "group_joined",
  "group_post_created",
  "report_filed",
  "search",
  "invite_claimed",
  "festive_play",
  "push_opened",
] as const;
/** The person's yes, on every request from their browser or phone (contract: ANALYTICS_HEADER). */
export const CONSENT_HEADER = "x-analytics";
export const consented = (value: string | string[] | undefined) => value === "yes";
export type ConsentTag = "yes" | "no" | "unset";
/** What the person chose on that browser or phone: "unset" if never asked, or an app from before the question. */
export const consentOf = (value: string | string[] | undefined): ConsentTag => (value === "yes" ? "yes" : value === "no" ? "no" : "unset");

export const CLIENT_EVENTS = ["screen_view", "app_open", "session_pause", "tap"] as const;

/**
 * What a tap hit, safe to keep: a button's name, "link /p/[id]", "input text". Numbers become "#",
 * anything that looks like an email or a long word run is dropped, so no names, phone numbers or post text.
 */
export function cleanTarget(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const t = raw.replace(/\s+/g, " ").trim();
  if (!t || /@|https?:/i.test(t)) return t.startsWith("link ") ? "link (other site)" : undefined;
  const masked = t.replace(/\d+/g, "#").slice(0, 60);
  // A sentence isn't a button name: more than 6 words is someone's words.
  return masked.split(" ").length > 6 ? undefined : masked;
}

export const VIEWS = ["phone", "tablet", "desktop"] as const;
export const DERIVED_EVENTS = ["signed_up", "verified", "active"] as const;

export type ServerEvent = (typeof SERVER_EVENTS)[number];
export type ClientEvent = (typeof CLIENT_EVENTS)[number];
export type DerivedEvent = (typeof DERIVED_EVENTS)[number];
export type AnalyticsEventName = ServerEvent | ClientEvent | DerivedEvent;
export const ANALYTICS_EVENTS: readonly AnalyticsEventName[] = [...DERIVED_EVENTS, ...SERVER_EVENTS, ...CLIENT_EVENTS];
export const isDerived = (e: string): e is DerivedEvent => (DERIVED_EVENTS as readonly string[]).includes(e);

/** 13 months, then each event deletes itself (TTL index). */
export const ANALYTICS_RETENTION_DAYS = 395;

/**
 * Which successful requests are which action. Keys are "METHOD path" with the route's own pattern, as
 * Express matched it, without `/api` and the version. Anything not listed isn't recorded: reading a feed,
 * editing a profile and every staff page say nothing about how neighbours use myHoodora.
 */
const ROUTES: Record<string, ServerEvent> = {
  "POST /posts": "post_created",
  "POST /posts/:id/comments": "comment_created",
  "PUT /posts/:id/reaction": "reaction_added",
  "PATCH /posts/:id/like": "reaction_added",
  "PUT /posts/:id/poll/vote": "poll_voted",
  "PUT /posts/:id/rsvp": "event_rsvp",
  "POST /posts/:id/share": "post_shared",
  "PUT /posts/:id/save": "post_saved",
  "POST /conversations": "conversation_started",
  "POST /conversations/groups": "group_chat_created",
  "POST /conversations/for-group/:groupId": "group_chat_created",
  "POST /conversations/:id/messages": "message_sent",
  "POST /listings": "listing_created",
  "POST /groups": "group_created",
  "POST /groups/:id/join": "group_joined",
  "POST /groups/:id/posts": "group_post_created",
  "POST /reports": "report_filed",
  "GET /search": "search",
  "POST /invites/claim": "invite_claimed",
  "POST /campaigns/play": "festive_play",
  "POST /push/opened": "push_opened",
};

/** The action a request was, from its method and matched route pattern; null for anything else. */
export function eventForRoute(method: string, routePath: string | undefined): ServerEvent | null {
  if (!routePath) return null;
  const path = routePath.replace(/^\/api(\/v\d+)?/, "").replace(/\/$/, "") || "/";
  return ROUTES[`${method.toUpperCase()} ${path}`] ?? null;
}

/** Post kinds worth splitting by (the composer's categories); anything else isn't kept. */
const POST_CATEGORIES = new Set(["general", "recommendation", "for_sale", "alert", "event", "lost_found", "thanks", "poll"]);
export function postCategory(body: unknown): string | undefined {
  const c = (body as { category?: unknown } | undefined)?.category;
  return typeof c === "string" && POST_CATEGORIES.has(c) ? c : undefined;
}

/** "/p/6650a1…" → "/p/[id]": ids, numbers and tokens become placeholders, query and hash are dropped. */
export function screenPattern(path: string): string {
  const clean = path.split(/[?#]/)[0] || "/";
  const parts = clean
    .split("/")
    .filter(Boolean)
    .map((p) => (/^[a-f0-9]{24}$/i.test(p) || /^\d+$/.test(p) ? "[id]" : /^[A-Za-z0-9_-]{20,}$/.test(p) ? "[token]" : p.slice(0, 40)));
  return `/${parts.join("/")}`.slice(0, 120);
}

/** An app version as the app reports it ("1.0.1" or "1.0.1 (5b605b11)"); anything else is dropped. */
export function cleanVersion(v: unknown): string | undefined {
  return typeof v === "string" && /^[\w.+() -]{1,40}$/.test(v) ? v.trim() : undefined;
}

/**
 * A client's clock can be wrong: its time is used only if it's within the last day and not in the future
 * (a minute's grace); otherwise the server's.
 */
export function eventTime(at: unknown, now: Date): Date {
  const t = typeof at === "string" ? Date.parse(at) : NaN;
  if (Number.isNaN(t) || t > now.getTime() + 60_000 || t < now.getTime() - 86_400_000) return now;
  return new Date(t);
}

/**
 * How many people got through each step, in order: step k counts someone only if they did it after their
 * step k-1, and within `withinMs` of their first step. `times` holds each step's times per person.
 */
export function funnel(times: Map<string, number[]>[], withinMs: number): number[] {
  const out = times.map(() => 0);
  if (!times.length) return out;
  for (const [uid, firsts] of times[0]!) {
    const start = Math.min(...firsts);
    let at = start;
    out[0]!++;
    for (let k = 1; k < times.length; k++) {
      const next = (times[k]!.get(uid) ?? []).filter((t) => t >= at && t - start <= withinMs).sort((a, b) => a - b)[0];
      if (next === undefined) break;
      out[k]!++;
      at = next;
    }
  }
  return out;
}

/** Middle value of a list (0 when empty). */
export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}
