/**
 * When myHoodora emails or nudges someone about activity (docs/api-contract.md §58). Pure rules, so
 * they can be tested without a database or a clock.
 */
import { addDays, lagosDay } from "../../engagement/domain/streak";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A message waits this long for its reader before an email goes. */
export const MESSAGE_EMAIL_DELAY_MS = 30 * MINUTE;

/**
 * Email about a message only if it's still unread and they haven't used myHoodora since it arrived.
 * `lastSeenAt` is written at most every ten minutes (activity.service.ts), so "since" is generous:
 * someone active in the minutes before the message who then read it has `unread: 0` anyway.
 */
export function shouldEmailMessage(p: { unread: number; lastReadAt?: Date | null; lastSeenAt?: Date | null; messageAt: Date; muted: boolean; request: boolean }): boolean {
  if (p.muted || p.request || p.unread < 1) return false;
  if (p.lastReadAt && p.lastReadAt >= p.messageAt) return false;
  return !p.lastSeenAt || p.lastSeenAt < p.messageAt;
}

/** At most one message email per conversation per person per day (Lagos time). */
export function messageEmailKey(conversationId: string, uid: string, at: Date): string {
  return `message-email:${conversationId}:${uid}:${lagosDay(at)}`;
}

/** The hour of the day in Lagos (WAT, UTC+1, no daylight saving). */
export function lagosHour(at: Date): number {
  return new Date(at.getTime() + HOUR).getUTCHours();
}

/** Pushes about new things nearby wait for morning: nobody is woken by a free sofa. 07:00–21:00 WAT. */
export const NUDGE_FROM_HOUR = 7;
export const NUDGE_UNTIL_HOUR = 21;

/** Now, if it's daytime in Lagos; otherwise the next 07:00 WAT. */
export function nextNudgeTime(now: Date): Date {
  const hour = lagosHour(now);
  if (hour >= NUDGE_FROM_HOUR && hour < NUDGE_UNTIL_HOUR) return now;
  const day = hour >= NUDGE_UNTIL_HOUR ? addDays(lagosDay(now), 1) : lagosDay(now);
  return new Date(Date.parse(`${day}T${String(NUDGE_FROM_HOUR - 1).padStart(2, "0")}:00:00Z`));
}

/** The digest goes from 07:00 WAT; a run that misses the hour still sends until 11:00. */
export const DIGEST_FROM_HOUR = 7;
export const DIGEST_UNTIL_HOUR = 11;
/** Weekly digests go on Mondays (Lagos). */
const WEEKLY_DAY = 1;

export type DigestFrequency = "daily" | "weekly" | "off";

/** Whether this moment is inside the sending window for that frequency. */
export function digestDue(now: Date, frequency: DigestFrequency): boolean {
  if (frequency === "off") return false;
  const hour = lagosHour(now);
  if (hour < DIGEST_FROM_HOUR || hour >= DIGEST_UNTIL_HOUR) return false;
  if (frequency === "weekly") return new Date(now.getTime() + HOUR).getUTCDay() === WEEKLY_DAY;
  return true;
}

/** How far back a digest looks: a day, or a week. */
export function digestSince(now: Date, frequency: "daily" | "weekly"): Date {
  return new Date(now.getTime() - (frequency === "weekly" ? 7 : 1) * 24 * HOUR);
}

export interface DigestPostRow {
  id: string;
  authorUid: string;
  category: string;
  urgent?: boolean;
  reactions: number;
  comments: number;
  createdAt: Date;
}

/** Posts in a digest: safety first, then what neighbours are talking about, then the newest. */
export const DIGEST_POSTS = 5;

export function rankDigestPosts<T extends DigestPostRow>(rows: T[], viewer: { uid: string; hidden: ReadonlySet<string> }, limit = DIGEST_POSTS): T[] {
  const score = (r: T) => (r.category === "alert" ? (r.urgent ? 1_000 : 500) : 0) + r.comments * 3 + r.reactions;
  return rows
    .filter((r) => r.authorUid !== viewer.uid && !viewer.hidden.has(r.authorUid))
    .sort((a, b) => score(b) - score(a) || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit);
}

/** A digest with nothing in it isn't sent. */
export function digestIsEmpty(d: { posts: unknown[]; events: unknown[]; freeItems: unknown[]; activity: unknown[] }): boolean {
  return !d.posts.length && !d.events.length && !d.freeItems.length && !d.activity.length;
}

// ── While you were away (contract §60) ───────────────────────────────────────

/** Someone counts as away after a week without opening myHoodora. */
export const AWAY_AFTER_MS = 7 * 24 * HOUR;
/** And hears from us about it at most once a fortnight. */
export const AWAY_EVERY_MS = 14 * 24 * HOUR;
/** Late morning to early evening in Lagos: a nudge, not an interruption. */
export const AWAY_FROM_HOUR = 10;
export const AWAY_UNTIL_HOUR = 19;

export function inAwayWindow(now: Date): boolean {
  const hour = lagosHour(now);
  return hour >= AWAY_FROM_HOUR && hour < AWAY_UNTIL_HOUR;
}

/** Away for a week, and not nudged in the last two. `seenAt` is the last time they used myHoodora (or joined). */
export function awayDue(p: { seenAt?: Date | null; nudgedAt?: Date | null; now: Date }): boolean {
  if (!p.seenAt || p.now.getTime() - p.seenAt.getTime() < AWAY_AFTER_MS) return false;
  return !p.nudgedAt || p.now.getTime() - p.nudgedAt.getTime() >= AWAY_EVERY_MS;
}

/** The words, only ever about real news: nothing new, no nudge (the caller checks `posts > 0`). */
export function awayMessage(posts: number, hood: string): { title: string; body: string } {
  const count = posts > 50 ? "50+" : String(posts);
  return {
    title: "Your neighbours have been busy",
    body: `${count} new ${posts === 1 ? "post" : "posts"} in ${hood} since you last visited. Come and see what's happening on your street.`,
  };
}
