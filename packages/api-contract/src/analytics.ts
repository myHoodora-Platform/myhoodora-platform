/**
 * myHoodora's own product analytics (contract §59): what neighbours do and which screens they use, kept in
 * our own database, never sent to anyone else. Actions are recorded by the API from requests it already
 * answers; screen views come from the web and the app only after the person says yes to "Help improve
 * myHoodora". Admin → Analytics reads them, leaving out staff, test accounts, demo Hoods and the Hood Team
 * unless asked to count everyone.
 */

/** Recorded by the API when a request succeeds, only if it carries ANALYTICS_HEADER (the person's yes). */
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

/**
 * Sent on every API request from a browser or phone whose person said yes to "Help improve myHoodora".
 * The API records actions only from requests that carry it, so one yes covers actions and screens alike.
 */
export const ANALYTICS_HEADER = "X-Analytics";
export const ANALYTICS_HEADER_YES = "yes";

/** Sent by the web and the app, only with the person's yes. */
/** `session_pause`: the tab was hidden or the app went to the background; it ends the last screen's time. */
export const CLIENT_EVENTS = ["screen_view", "app_open", "session_pause", "tap"] as const;

/** Read from records we already keep, so their history goes back before analytics began. */
export const DERIVED_EVENTS = ["signed_up", "verified", "active"] as const;

export type ServerEvent = (typeof SERVER_EVENTS)[number];
export type ClientEvent = (typeof CLIENT_EVENTS)[number];
export type DerivedEvent = (typeof DERIVED_EVENTS)[number];
export type AnalyticsEventName = ServerEvent | ClientEvent | DerivedEvent;
export const ANALYTICS_EVENTS: readonly AnalyticsEventName[] = [...DERIVED_EVENTS, ...SERVER_EVENTS, ...CLIENT_EVENTS];

/** The admin's words for each event. */
export const EVENT_LABELS: Record<AnalyticsEventName, string> = {
  signed_up: "Signed up",
  verified: "Verified their address",
  active: "Opened myHoodora",
  post_created: "Posted",
  comment_created: "Commented",
  reaction_added: "Reacted to a post",
  poll_voted: "Voted in a poll",
  event_rsvp: "Answered an event",
  post_shared: "Shared a post",
  post_saved: "Saved a post",
  conversation_started: "Started a chat",
  group_chat_created: "Started a group chat",
  message_sent: "Sent a message",
  listing_created: "Listed an item for sale or free",
  group_created: "Created a group",
  group_joined: "Joined a group",
  group_post_created: "Posted in a group",
  report_filed: "Reported something",
  search: "Searched",
  invite_claimed: "Joined with an invite",
  festive_play: "Played the festive surprise",
  push_opened: "Opened a push notification",
  screen_view: "Viewed a screen",
  app_open: "Started a session",
  session_pause: "Left the app or tab",
  tap: "Tapped",
};

export type AnalyticsPlatform = "web" | "android" | "ios";

/** One event from the web or the app (`POST /analytics/events`, up to 50 at a time). */
export interface ClientAnalyticsEvent {
  name: ClientEvent;
  /** Route pattern, never the real address: "/p/[id]", not "/p/6650…". */
  screen?: string;
  /** When it happened (ISO); the server's time if missing or far off. */
  at?: string;
  /** Random per session (a tab, or an app launch until 30 minutes in the background). */
  sessionId: string;
  appVersion?: string;
  /** Taps: what was hit (a button's name, "link /path", "input text"; never words someone wrote), where, and how. */
  target?: string;
  /** Across, 0 to 1. */
  x?: number;
  /** Down, px from the top of the page. */
  y?: number;
  view?: "phone" | "tablet" | "desktop";
  /** Three or more quick taps in one spot. */
  rage?: boolean;
  /** A tap on nothing that responds. */
  dead?: boolean;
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

export type AnalyticsBreakdown = "none" | "platform" | "hood" | "appVersion" | "category";

/** Who is counted. Our own people are left out unless `everyone` is asked for. */
export interface AudienceNote {
  everyone: boolean;
  /** The saved group the figures are narrowed to, if any. */
  cohort?: { id: string; name: string; size: number };
  /** How many accounts were left out, by reason (an account can have more than one). */
  left: { staff: number; test: number; demo: number };
}

export interface AnalyticsOverview {
  audience: AudienceNote;
  days: { day: string; active: number; platforms: Record<AnalyticsPlatform, number> }[];
  /** Different people active on the last day, in the last 7 and the last 30 days. */
  dau: number;
  wau: number;
  mau: number;
  /** New accounts and new verified neighbours in the period. */
  signedUp: number;
  verified: number;
  topEvents: { event: AnalyticsEventName; count: number; people: number }[];
  appVersions: { version: string; people: number }[];
  /** When screen views and actions began to be recorded (null: nothing yet). */
  since: string | null;
}

export interface AnalyticsTrend {
  audience: AudienceNote;
  event: AnalyticsEventName;
  days: { day: string; count: number; people: number }[];
  total: { count: number; people: number };
  breakdown: { key: string; label: string; count: number; people: number }[];
}

export interface AnalyticsFunnel {
  audience: AudienceNote;
  withinDays: number;
  steps: { event: AnalyticsEventName; people: number }[];
}

export interface AnalyticsRetention {
  audience: AudienceNote;
  returnEvent: AnalyticsEventName;
  cohorts: { week: string; joined: number; returned: (number | null)[] }[];
}

/** Sessions in a period: how many, screens and time on screens in the middle one, and one-screen sessions (0 to 1). */
export interface AnalyticsSessions {
  count: number;
  medianScreens: number;
  medianEngagedMs: number;
  singleScreenShare: number;
}

export interface AnalyticsScreens {
  audience: AudienceNote;
  /** `medianMs` and `totalMs` from `timed` views (time to the next screen or pause, up to 30 minutes); `entries` started a session, `leaves` ended one. */
  screens: { screen: string; views: number; people: number; platforms: Partial<Record<AnalyticsPlatform, number>>; medianMs: number; totalMs: number; timed: number; entries: number; leaves: number }[];
  sessions: AnalyticsSessions;
  byPlatform: (AnalyticsSessions & { platform: AnalyticsPlatform })[];
}

/** One person's activity, for support or abuse cases. Owner and admins only, and every look is audited. */
export interface AnalyticsTimeline {
  person: { uid: string; displayName: string; hood: string | null; role: string; testAccount: boolean; joinedAt: string | null; lastSeenAt: string | null };
  activeDays: number;
  /** `ms`: time on that screen, when known; `session`: the session's short id, for replaying it. */
  events: {
    at: string;
    event: AnalyticsEventName;
    platform?: AnalyticsPlatform;
    screen?: string;
    category?: string;
    appVersion?: string;
    ms?: number;
    session?: string;
    target?: string;
    rage?: boolean;
    dead?: boolean;
    consent?: "yes" | "no" | "unset";
  }[];
}

/** Where people go between screens. `"(left)"` means they left the app or tab from there. */
export interface AnalyticsFlows {
  audience: AudienceNote;
  /** The most viewed screens, to choose from. */
  screens: string[];
  paths: { from: string; to: string; count: number }[];
  focus: { screen: string; views: number; entries: number; leaves: number; medianMs: number; cameFrom: { screen: string; count: number }[]; wentTo: { screen: string; count: number }[] } | null;
}

/** "Help improve myHoodora" answers: people by their latest one, per platform, and per day (30 days). */
export interface AnalyticsConsentSummary {
  audience: AudienceNote;
  people: { granted: number; denied: number };
  byPlatform: { platform: AnalyticsPlatform; granted: number; denied: number }[];
  recent: { day: string; granted: number; denied: number }[];
}
export interface AnalyticsConsentPeople {
  choice: "granted" | "denied";
  total: number;
  page: number;
  pageSize: number;
  items: { uid: string; displayName: string; at: string; platform: AnalyticsPlatform; via: "card" | "settings" | "sync" }[];
}

export interface AnalyticsTaps {
  audience: AudienceNote;
  screens: { screen: string; taps: number; rage: number; dead: number }[];
  /** Taps that did nothing, on any screen, most first: what kind of thing ("photo in post (looks tappable)") and where. Web only. */
  deadEnds: { screen: string; target: string; taps: number; people: number }[];
  focus: {
    screen: string;
    view: "phone" | "tablet" | "desktop" | null;
    views: { view: string; taps: number }[];
    targets: { target: string; taps: number; people: number; rage: number; dead: number }[];
    /** Where taps land: `cols` across, rows of `rowPx` down the page. */
    grid: { cols: number; rowPx: number; cells: { col: number; row: number; taps: number; rage: number }[] };
  } | null;
}

/** A saved group of people by traits. */
export interface CohortRules {
  joinedFrom?: string;
  joinedTo?: string;
  hoodIds?: string[];
  verified?: boolean;
  platforms?: AnalyticsPlatform[];
  did?: { event: AnalyticsEventName; days: number; min?: number };
  didNot?: { event: AnalyticsEventName; days: number };
  answer?: "granted" | "denied";
}
export interface AnalyticsCohort {
  id: string;
  name: string;
  rules: CohortRules;
  createdAt: string | null;
}

/** A chart on the team's board, with the settings it was saved with. */
export interface AnalyticsChart {
  id: string;
  title: string;
  kind: "trend" | "funnel" | "retention";
  params: {
    event?: AnalyticsEventName;
    breakdown?: AnalyticsBreakdown;
    steps?: AnalyticsEventName[];
    within?: number;
    weeks?: number;
    days?: number;
    everyone?: boolean;
    cohort?: string;
  };
  createdByName: string;
}

export interface AnalyticsFinding {
  id: string;
  tone: "good" | "watch" | "info";
  title: string;
  detail: string;
  tab: "screens" | "flows" | "funnels" | "retention" | "overview";
  screen?: string;
}
export interface AnalyticsFindings {
  audience: AudienceNote;
  findings: AnalyticsFinding[];
}

/** How long events are kept before they are deleted on their own (13 months). */
export const ANALYTICS_RETENTION_DAYS = 395;

/** A new session after this long with no screen (an app in the background, a tab left open). */
export const ANALYTICS_SESSION_GAP_MS = 30 * 60_000;
const SEND_AT = 20;
const SEND_AFTER_MS = 10_000;
const KEEP_AT_MOST = 200;

export interface AnalyticsQueueOptions {
  /** POST /analytics/events with up to 50 events. A failure drops them: counting is never worth a retry storm. */
  send: (events: ClientAnalyticsEvent[]) => Promise<unknown>;
  appVersion?: string;
  now?: () => number;
  random?: () => number;
}

/** Timers from whatever runs this (browser, React Native or Node): the contract itself assumes no platform. */
const timers = globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void };

/**
 * Screen views and session starts, batched for our own API (§59). The same queue on the web and in the
 * app. The caller checks the person's yes before calling `screen`, and calls `clear` on a no or sign-out.
 */
export class AnalyticsQueue {
  private events: ClientAnalyticsEvent[] = [];
  private sessionId = "";
  private lastAt = 0;
  private timer: unknown = null;
  private lastScreen = "";
  private paused = false;

  constructor(private readonly options: AnalyticsQueueOptions) {}

  /** A screen was shown: a real path or a route pattern; ids are taken out either way. */
  screen(path: string): void {
    const now = (this.options.now ?? Date.now)();
    const screen = screenPattern(path);
    const fresh = !this.sessionId || now - this.lastAt > ANALYTICS_SESSION_GAP_MS;
    this.lastAt = now;
    this.paused = false;
    if (fresh) {
      this.sessionId = this.newSessionId();
      this.lastScreen = "";
      this.push({ name: "app_open", at: new Date(now).toISOString() });
    }
    // The same screen again (a re-render, a refresh of the route) isn't a new view.
    if (screen === this.lastScreen) return;
    this.lastScreen = screen;
    this.push({ name: "screen_view", screen, at: new Date(now).toISOString() });
  }

  /** A tap on the screen showing (only while a session is going). */
  tap(input: Pick<ClientAnalyticsEvent, "target" | "x" | "y" | "view" | "rage" | "dead">): void {
    if (!this.sessionId || !this.lastScreen || this.paused) return;
    const now = (this.options.now ?? Date.now)();
    this.lastAt = now;
    this.push({ name: "tap", screen: this.lastScreen, at: new Date(now).toISOString(), ...input });
  }

  /** The tab was hidden or the app went to the background: ends the current screen's time, and sends. */
  pause(): Promise<void> {
    if (this.sessionId && this.lastScreen && !this.paused) {
      const now = (this.options.now ?? Date.now)();
      this.lastAt = now;
      this.paused = true;
      this.push({ name: "session_pause", screen: this.lastScreen, at: new Date(now).toISOString() });
    }
    return this.flush();
  }

  /** Back to the tab or the app: the screen still showing counts again (a new session after 30 minutes). */
  resume(): void {
    if (!this.paused || !this.lastScreen) return;
    const screen = this.lastScreen;
    this.paused = false;
    this.lastScreen = "";
    this.screen(screen);
  }

  /** Send what's waiting now. */
  flush(): Promise<void> {
    if (this.timer) timers.clearTimeout(this.timer);
    this.timer = null;
    const batch = this.events.splice(0, 50);
    if (!batch.length) return Promise.resolve();
    return this.options
      .send(batch)
      .then(() => (this.events.length ? this.flush() : undefined))
      .catch(() => undefined);
  }

  /** Forget everything waiting and the session: after a no, or on sign-out. */
  clear(): void {
    if (this.timer) timers.clearTimeout(this.timer);
    this.timer = null;
    this.events = [];
    this.sessionId = "";
    this.lastScreen = "";
    this.paused = false;
  }

  get pending(): number {
    return this.events.length;
  }

  private push(e: Omit<ClientAnalyticsEvent, "sessionId" | "appVersion">) {
    this.events.push({ ...e, sessionId: this.sessionId, ...(this.options.appVersion && { appVersion: this.options.appVersion }) });
    if (this.events.length > KEEP_AT_MOST) this.events.splice(0, this.events.length - KEEP_AT_MOST);
    if (this.events.length >= SEND_AT) void this.flush();
    else if (!this.timer) this.timer = timers.setTimeout(() => void this.flush(), SEND_AFTER_MS);
  }

  private newSessionId(): string {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const random = this.options.random ?? Math.random;
    return Array.from({ length: 20 }, () => chars[Math.floor(random() * chars.length)]).join("");
  }
}

/**
 * Spots rage taps: three or more taps within a second, each within 30 px of the first. Feed it every tap;
 * it says whether this one is part of a rage burst.
 */
export class RageDetector {
  private taps: { at: number; x: number; y: number }[] = [];
  hit(at: number, x: number, y: number): boolean {
    this.taps = this.taps.filter((t) => at - t.at <= 1000 && Math.hypot(t.x - x, t.y - y) <= 30);
    this.taps.push({ at, x, y });
    return this.taps.length >= 3;
  }
}

/** Phone, tablet or desktop, by the width in CSS pixels (pages are laid out differently on each). */
export const viewOf = (width: number): "phone" | "tablet" | "desktop" => (width < 640 ? "phone" : width < 1024 ? "tablet" : "desktop");
