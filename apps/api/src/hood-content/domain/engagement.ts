/**
 * The engagement loop around Hood Team posts (docs/product/hood-content-engagement-guide.md). Pure
 * functions, no Nest: poll results for voters, how each content bank item performs, and the
 * "here's what you shared" draft that closes the loop.
 */
import { watDate, watHour, weekdayIndex } from "./schedule";

/** Polls with fewer votes than this get no results comment: three answers aren't "results". */
export const MIN_POLL_VOTES = 3;

/**
 * Whole percentages that add up to 100 (largest remainder), so "58% + 27% + 14%" never shows 99 or
 * 101. Ties keep the options' own order.
 */
export function percentages(counts: readonly number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 0);
  const exact = counts.map((c) => (c * 100) / total);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, rest: e - floors[i]! })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i]!++;
    left--;
  }
  return floors;
}

/**
 * The Hood Team's comment when one of its polls closes, most votes first. Null below
 * MIN_POLL_VOTES. Only totals: who voted for what is never shown (contract §1 Polls).
 */
export function pollResultsText(options: readonly { id: string; text: string }[], counts: Readonly<Record<string, number>>): { text: string; total: number } | null {
  const votes = options.map((o) => counts[o.id] ?? 0);
  const total = votes.reduce((a, b) => a + b, 0);
  if (total < MIN_POLL_VOTES) return null;
  const pct = percentages(votes);
  const lines = options
    .map((o, i) => ({ text: o.text, votes: votes[i]!, pct: pct[i]!, i }))
    .sort((a, b) => b.votes - a.votes || a.i - b.i)
    .map((o) => `• ${o.text}: ${o.pct}%`);
  return { text: [`Results are in 🗳️`, ...lines, `Thank you to the ${total} neighbours who voted 🙏`].join("\n"), total };
}

/** One Hood Team post, as the Performance report sees it. */
export interface PostEngagement {
  contentItemId: string;
  createdAt: Date;
  reactions: number;
  /** Comments by neighbours (not staff, not the Hood Team). */
  comments: number;
  /** Distinct neighbours who commented. */
  commenters: number;
  /** When the first neighbour commented, if anyone did. */
  firstCommentAt?: Date | null;
}

export interface ItemStats {
  posts: number;
  /** Distinct Lagos days it went out. */
  days: number;
  avgReactions: number;
  avgComments: number;
  avgCommenters: number;
  /** Share of posts (0–1) with 3 or more neighbour comments. */
  conversationRate: number;
  /** Median minutes from posting to the first neighbour comment; null when nobody commented. */
  medianMinutesToFirstComment: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Averages over a set of posts (one item's, one tag's, one weekday's…). */
export function statsOf(posts: readonly PostEngagement[]): ItemStats {
  const n = posts.length || 1;
  const firsts = posts.filter((p) => p.firstCommentAt).map((p) => (p.firstCommentAt!.getTime() - p.createdAt.getTime()) / 60_000);
  const m = median(firsts);
  return {
    posts: posts.length,
    days: new Set(posts.map((p) => watDate(p.createdAt))).size,
    avgReactions: round1(posts.reduce((a, p) => a + p.reactions, 0) / n),
    avgComments: round1(posts.reduce((a, p) => a + p.comments, 0) / n),
    avgCommenters: round1(posts.reduce((a, p) => a + p.commenters, 0) / n),
    conversationRate: Math.round((posts.filter((p) => p.comments >= 3).length / n) * 100) / 100,
    medianMinutesToFirstComment: m === null ? null : Math.round(m),
  };
}

/** Posts grouped by a key, each group's stats, biggest group first. */
export function groupStats<K extends string | number>(posts: readonly PostEngagement[], keyOf: (p: PostEngagement) => K): { key: K; stats: ItemStats }[] {
  const groups = new Map<K, PostEngagement[]>();
  for (const p of posts) {
    const k = keyOf(p);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return [...groups].map(([key, list]) => ({ key, stats: statsOf(list) }));
}

/** Lagos weekday (Monday = 0) and hour of a post: when to post is decided by these, not by guesses. */
export const lagosWeekday = (p: PostEngagement) => weekdayIndex(watDate(p.createdAt));
export const lagosHour = (p: PostEngagement) => watHour(p.createdAt);

/**
 * The "here's what you shared" draft: the Hood's name and the most-liked answers, without anyone's
 * name (staff edit it before it goes out, and check any business or price mentioned).
 */
export function closeLoopDraft(hoodName: string, answers: readonly string[], max = 6): string {
  const lines = answers
    .map((a) => a.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, max)
    .map((a) => `• ${a.length > 120 ? `${a.slice(0, 117).trimEnd()}…` : a}`);
  return [`Thank you, ${hoodName}! Here's what you shared 🙌`, ...lines, `Missed it? Add yours below 👇`].join("\n");
}
