/** Push to the mobile app (docs/api-contract.md §30). */

/** "web": a browser on the website, whose token is its PushSubscription as JSON. */
export type PushPlatform = "ios" | "android" | "web";

/** `PUT /push/devices` body. */
export interface RegisterPushDeviceInput {
  token: string;
  platform: PushPlatform;
}

/** The `data` every push carries. `href` is the in-app route, the same path the web uses (e.g. /p/<id>). */
export interface PushData {
  href: string;
  type: string;
  kind?: string;
  subjectId?: string;
  /** Sent back with `POST /push/opened { id }` when the push is tapped. Missing from older APIs. */
  pushId?: string;
}

// ── Asking for notifications at a good moment (contract §60) ────────────────────

/** Something someone just did that a notification would follow up on. */
export type AskMoment = "post" | "comment" | "message" | "rsvp" | "group";

/** What this phone or browser remembers about asking. */
export interface AskState {
  /** How many times we've asked here (our own sheet, before the system's prompt). */
  asks: number;
  /** When we last asked, in ms since the epoch. */
  lastAskAt: number | null;
}

export const NO_ASKS: AskState = { asks: 0, lastAskAt: null };
/** After "Not now", the next good moment at least this much later. */
export const ASK_AGAIN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** And no more than this many times in all: after that, Settings is the way. */
export const MAX_ASKS = 3;

/**
 * Whether to ask now. Only while the phone or browser hasn't been asked by the system yet
 * ("undetermined" in the app, "default" in a browser): after a yes there's nothing to ask, and after a
 * no only the phone's or browser's settings can change it.
 */
export function shouldAsk(permission: "granted" | "denied" | "undetermined" | "unsupported", state: AskState, now: number): boolean {
  if (permission !== "undetermined" || state.asks >= MAX_ASKS) return false;
  return state.lastAskAt === null || now - state.lastAskAt >= ASK_AGAIN_AFTER_MS;
}

export function afterAsking(state: AskState, now: number): AskState {
  return { asks: state.asks + 1, lastAskAt: now };
}

/** Each moment's words: what a notification would tell them next, not a general "turn on notifications". */
export const ASK_WORDS: Record<AskMoment, { title: string; body: string }> = {
  post: { title: "Know when neighbours reply", body: "Turn on notifications and we'll tell you when someone answers your post, and when there's an urgent alert on your street." },
  comment: { title: "Follow the conversation", body: "Turn on notifications to hear when someone replies to you, without having to check back." },
  message: { title: "Don't miss their reply", body: "Turn on notifications to know as soon as they write back." },
  rsvp: { title: "Get a reminder before it starts", body: "Turn on notifications and we'll remind you before the event, and tell you if anything changes." },
  group: { title: "Hear what's new in the group", body: "Turn on notifications to know when neighbours post in groups you've joined." },
};

// ── Welcome back (contract §60) ──────────────────────────────────────────────

/** Someone returning after this long sees what they missed at the top of the feed. */
export const WELCOME_BACK_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

/** True when the previous visit on this phone or browser was long enough ago. */
export function isWelcomeBack(previousVisitAt: number | null, now: number): boolean {
  return previousVisitAt !== null && now - previousVisitAt >= WELCOME_BACK_AFTER_MS;
}
