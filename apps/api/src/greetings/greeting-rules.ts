import { lagos } from "../seasons/seasons-rules";

/**
 * Announcements (contract §54, called "greetings" in the API since they began as festive greetings):
 * a pop-up, a sheet or a strip in the apps and on the website, with an optional push, for whoever staff
 * choose. The rules for who sees what, and how often, are here and pure, so they're tested without a database.
 */

/** Mirrors packages/api-contract/src/greetings.ts (the API doesn't import the contract package). "none": words only. */
export const GREETING_ARTS = ["hoodmas", "win", "join-in", "christmas", "boxing-day", "new-year", "celebrate", "none"] as const;
export type GreetingArt = (typeof GREETING_ARTS)[number];
/** Mirrors GREETING_LAYOUTS: a pop-up (the default, and all older apps know), a strip atop the feed, a bottom sheet. */
export const GREETING_LAYOUTS = ["popup", "strip", "sheet"] as const;
export type GreetingLayout = (typeof GREETING_LAYOUTS)[number];
/** From myHoodora, or paid for by a sponsor (always labelled "Sponsored", never pushed). */
export const ANNOUNCEMENT_KINDS = ["official", "sponsored"] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];
/** The colours around it, named so each app maps them to its own light and dark. */
export const ANNOUNCEMENT_ACCENTS = ["festive", "brand", "gold", "calm"] as const;
export type AnnouncementAccent = (typeof ANNOUNCEMENT_ACCENTS)[number];
export const ANNOUNCEMENT_PLATFORMS = ["web", "app"] as const;
export type AnnouncementPlatform = (typeof ANNOUNCEMENT_PLATFORMS)[number];
/** The broadcasts' audiences that make sense for an announcement. "all" is every verified neighbour, as for a push. */
export type AnnouncementAudience = { type: "all" } | { type: "hood"; hoodIds: string[] } | { type: "unverified" };

/** The words drawn in each picture, for screen readers. */
export const GREETING_TEXT: Record<GreetingArt, string> = {
  hoodmas: "12 Days of Hoodmas",
  win: "Stand a chance to win",
  "join-in": "Don't just watch, join in",
  christmas: "Merry Christmas",
  "boxing-day": "Boxing Day. Share it!",
  "new-year": "Happy New Year! Welcome to 2027",
  celebrate: "Happy holidays, neighbour",
  none: "",
};

/** A push goes out only this soon after its time: switching Christmas on in the evening shouldn't wake anyone. */
export const PUSH_GRACE_MS = 3 * 60 * 60 * 1000;

/**
 * How often anyone is interrupted, whatever staff switch on. A strip on the feed doesn't interrupt, so it
 * doesn't count; a pop-up and a sheet do.
 */
export const ANNOUNCEMENT_CAPS = {
  /** Pop-ups or sheets a person sees in any 24 hours. */
  perDay: 1,
  /** …and in any 7 days. */
  perWeek: 3,
  /** Sponsored ones in any 7 days. */
  sponsoredPerWeek: 1,
  /** Nothing in someone's first day: they're finding their way. */
  newAccountHours: 24,
  /** One announcement can come back at most this many times… */
  maxTimes: 5,
  /** …at least this many days apart (1 to 30). */
  maxGapDays: 30,
  /** Seen again within this long is the same showing on another device, not a second one. */
  sameShowingMs: 10 * 60_000,
  /** Pushes from announcements: at most one a Lagos day, never at night. */
  quietFrom: 21,
  quietUntil: 8,
} as const;

const DAY = 86_400_000;
/** Lagos is UTC+1 all year. */
const lagosHour = (d: Date) => (d.getUTCHours() + 1) % 24;
const lagosDay = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);

/** 21:00 to 08:00 in Lagos: no announcement wakes anyone. */
export function inQuietHours(now: Date): boolean {
  const h = lagosHour(now);
  return h >= ANNOUNCEMENT_CAPS.quietFrom || h < ANNOUNCEMENT_CAPS.quietUntil;
}

/** Another announcement's push already went out today (Lagos): this one waits, and its window may pass. */
export function pushedToday(pushedAt: readonly (Date | null | undefined)[], now: Date): boolean {
  return pushedAt.some((d) => d && lagosDay(d) === lagosDay(now));
}

/** What one person has seen of one announcement. Older rows have only `at` (one showing, a pop-up). */
export interface ViewRow {
  key: string;
  at: Date;
  count?: number;
  lastAt?: Date;
  /** The last few showings. */
  shows?: Date[];
  intrusive?: boolean;
  sponsored?: boolean;
}

const showsOf = (v: ViewRow) => v.shows ?? [v.lastAt ?? v.at];
const countOf = (v: ViewRow) => v.count ?? 1;

/** Who it's for, against the person asking. */
export function audienceMatches(a: AnnouncementAudience | undefined, who: { verificationStatus: string; hoodId: string | null }): boolean {
  const audience = a ?? { type: "all" };
  if (audience.type === "unverified") return who.verificationStatus === "unverified";
  if (who.verificationStatus !== "verified" || !who.hoodId) return false;
  return audience.type === "all" || audience.hoodIds.includes(who.hoodId);
}

export interface AnnouncementRule {
  key: string;
  enabled: boolean;
  startsAt: Date;
  endsAt: Date;
  layout?: GreetingLayout;
  kind?: AnnouncementKind;
  audience?: AnnouncementAudience;
  platforms?: AnnouncementPlatform[];
  repeat?: { times: number; gapDays: number };
}

export interface AskContext {
  now: Date;
  who: { verificationStatus: string; hoodId: string | null; createdAt?: Date | null };
  /** Null: an older app or website, which doesn't say. */
  platform: AnnouncementPlatform | null;
  /** An older client: it can't label a sponsored one or show one without a picture. */
  legacy: boolean;
  /** Everything this person has seen (any announcement). */
  views: readonly ViewRow[];
}

const intrusive = (g: Pick<AnnouncementRule, "layout">) => (g.layout ?? "popup") !== "strip";

/**
 * May this one be shown to this person now? Its own window, audience and platform; how many times it may
 * come back and how far apart; then the caps on everything together.
 */
export function eligible(g: AnnouncementRule, ctx: AskContext, hasPicture = true): boolean {
  const { now } = ctx;
  if (!g.enabled || g.startsAt > now || now >= g.endsAt) return false;
  if (ctx.legacy && (g.kind === "sponsored" || !hasPicture)) return false;
  if (ctx.platform && !(g.platforms ?? ANNOUNCEMENT_PLATFORMS).includes(ctx.platform)) return false;
  if (!audienceMatches(g.audience, ctx.who)) return false;
  // Older clients remember "seen" on the device after the first showing, so a repeat only reaches new ones.
  const times = ctx.legacy ? 1 : Math.min(g.repeat?.times ?? 1, ANNOUNCEMENT_CAPS.maxTimes);
  const mine = ctx.views.find((v) => v.key === g.key);
  if (mine) {
    if (countOf(mine) >= times) return false;
    const gap = Math.max(1, g.repeat?.gapDays ?? 1) * DAY;
    if (now.getTime() - (mine.lastAt ?? mine.at).getTime() < gap) return false;
  }
  if (ctx.who.createdAt && now.getTime() - ctx.who.createdAt.getTime() < ANNOUNCEMENT_CAPS.newAccountHours * 3_600_000) return false;
  if (intrusive(g)) {
    const shown = ctx.views.filter((v) => v.intrusive !== false).flatMap(showsOf);
    if (shown.filter((d) => now.getTime() - d.getTime() < DAY).length >= ANNOUNCEMENT_CAPS.perDay) return false;
    if (shown.filter((d) => now.getTime() - d.getTime() < 7 * DAY).length >= ANNOUNCEMENT_CAPS.perWeek) return false;
  }
  if (g.kind === "sponsored") {
    const sponsored = ctx.views.filter((v) => v.sponsored).flatMap(showsOf);
    if (sponsored.filter((d) => now.getTime() - d.getTime() < 7 * DAY).length >= ANNOUNCEMENT_CAPS.sponsoredPerWeek) return false;
  }
  return true;
}

/** The one to show: of those that may be, the one that began last. Official ones before sponsored. */
export function pickAnnouncement<T extends AnnouncementRule>(all: readonly T[], ctx: AskContext, hasPicture: (g: T) => boolean = () => true): T | null {
  return (
    all
      .filter((g) => eligible(g, ctx, hasPicture(g)))
      .sort((a, b) => Number(a.kind === "sponsored") - Number(b.kind === "sponsored") || b.startsAt.getTime() - a.startsAt.getTime())[0] ?? null
  );
}

/** The one to show: on at this moment, and begun last (the rule before announcements; kept for the banner). */
export function greetingAt<T extends { enabled: boolean; startsAt: Date; endsAt: Date }>(all: readonly T[], now: Date): T | null {
  return all.filter((g) => g.enabled && g.startsAt <= now && now < g.endsAt).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0] ?? null;
}

/** This season's, ready to switch on. Daytime in Lagos: nobody is woken by a greeting. */
export const DEFAULT_GREETINGS = [
  { key: "hoodmas-2026-begins", label: "Hoodmas begins", art: "hoodmas" as GreetingArt, title: "Hoodmas is here 🎄", body: "Twelve days of small, good things with the people next door. Share what makes your street feel like Christmas.", button: "See what's on", href: "/festive", startsAt: lagos(2026, 12, 15, 9), endsAt: lagos(2026, 12, 18) },
  { key: "hoodmas-2026-win", label: "Stand a chance to win", art: "win" as GreetingArt, title: "Join in, and you could win 🎟️", body: "Post, reply or bring in a neighbour this Hoodmas for a chance to win. See the prize and how winners are chosen.", button: "See the prize", href: "/festive", startsAt: lagos(2026, 12, 18, 10), endsAt: lagos(2026, 12, 20) },
  { key: "hoodmas-2026-join-in", label: "A nudge to join in", art: "join-in" as GreetingArt, title: "Your street is warming up", body: "Post a photo, welcome a new neighbour or RSVP to something nearby. Each one lights a house on your street.", button: "Join in", href: "/festive", startsAt: lagos(2026, 12, 20, 16), endsAt: lagos(2026, 12, 22) },
  { key: "christmas-eve-2026", label: "Christmas Eve", art: "celebrate" as GreetingArt, title: "It's Christmas Eve 🎄", body: "Travelling, cooking or staying in tonight? Look out for each other, and say hello to the neighbours who are home.", button: "Say hello to your Hood", href: "/news-feed", startsAt: lagos(2026, 12, 24, 10), endsAt: lagos(2026, 12, 25) },
  { key: "christmas-2026", label: "Christmas Day", art: "christmas" as GreetingArt, title: "Merry Christmas, neighbour 🎄", body: "From all of us at myHoodora: peace, good food and good company on your street today.", button: "Wish your Hood well", href: "/news-feed", startsAt: lagos(2026, 12, 25, 8), endsAt: lagos(2026, 12, 26) },
  { key: "boxing-day-2026", label: "Boxing Day", art: "boxing-day" as GreetingArt, title: "Happy Boxing Day 🎁", body: "More food than you can finish? Something you no longer need? Someone on your street could use it.", button: "Share something", href: "/for-sale", startsAt: lagos(2026, 12, 26, 10), endsAt: lagos(2026, 12, 27) },
  { key: "new-years-eve-2026", label: "New Year's Eve", art: "celebrate" as GreetingArt, title: "The last day of 2026 ✨", body: "Before the fireworks, thank a neighbour who made this year easier. Stay safe on the roads tonight.", button: "Thank a neighbour", href: "/news-feed", startsAt: lagos(2026, 12, 31, 10), endsAt: lagos(2027, 1, 1) },
  { key: "new-year-2027", label: "New Year's Day", art: "new-year" as GreetingArt, title: "Happy New Year 🎆", body: "Thank you for looking out for each other in 2026. Here's to a safer, friendlier street this year.", button: "Greet your Hood", href: "/news-feed", startsAt: lagos(2027, 1, 1, 8), endsAt: lagos(2027, 1, 2) },
].map((g) => ({ ...g, enabled: false, push: true, custom: false, pushedAt: null, kind: "official" as const, accent: "festive" as const }));
