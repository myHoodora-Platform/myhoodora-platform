import type { AchievementKey } from "../../achievements/achievements.module";

/**
 * Hoodmas and New Year Hood Goals: what counts, and what it earns. Pure rules; the service gathers the
 * facts from what people already do (posts, comments, votes…), so nothing extra is recorded about anyone.
 */
export const HOODMAS_TAG = "#Hoodmas";
export const GOALS_TAG = "#HoodGoals";
/** Ways to take part that earn Festive Contributor, and votes or RSVPs that earn Community Voice. */
const CONTRIBUTOR_AT = 5;
const VOICE_AT = 3;
/** New Year Trailblazer: from 1 January, this many days. */
export const TRAILBLAZER_DAYS = 14;

export interface CampaignDates {
  startsAt: Date;
  hoodmasEndsAt: Date;
  goalsStartAt: Date;
  challengesEndAt: Date;
  endsAt: Date;
}
export type Chapter = "hoodmas" | "between" | "goals" | "closing";

/** Null before it starts and once it's over. */
export function chapterAt(d: CampaignDates, now: Date): Chapter | null {
  if (now < d.startsAt || now >= d.endsAt) return null;
  if (now < d.hoodmasEndsAt) return "hoodmas";
  if (now < d.goalsStartAt) return "between";
  return now < d.challengesEndAt ? "goals" : "closing";
}

export function datesProblem(d: CampaignDates): string | null {
  if (!(d.startsAt < d.hoodmasEndsAt && d.hoodmasEndsAt <= d.goalsStartAt && d.goalsStartAt < d.challengesEndAt && d.challengesEndAt <= d.endsAt)) return "The dates must be in order: start, end of Hoodmas, New Year goals, last day of challenges, end.";
  if (d.endsAt.getTime() - d.startsAt.getTime() > 92 * 86_400_000) return "A campaign can last at most three months.";
  return null;
}

/** What one person did while challenges were open. */
export interface Facts {
  hoodmasPosts: number;
  goalPosts: number;
  posts: number;
  /** Different posts by other people that they replied or reacted to. */
  postsAnswered: number;
  /** Poll votes and RSVPs. */
  voices: number;
  invitesVerified: number;
  hasPhoto: boolean;
  hasBio: boolean;
  /** Took part on a day inside the trailblazer window. */
  activeInNewYear: boolean;
}

export const CHALLENGES = [
  { key: "celebrate", title: "Celebrate your Hood", detail: `What makes your street feel like Christmas? Post it with ${HOODMAS_TAG}.`, target: 1, done: (f: Facts) => f.hoodmasPosts },
  { key: "warmth", title: "Spread the warmth", detail: "Reply or react to 3 posts in your Hood.", target: 3, done: (f: Facts) => f.postsAnswered },
  { key: "connect", title: "Bring your neighbour home", detail: "Invite someone on your street. It counts when they verify their address.", target: 1, done: (f: Facts) => f.invitesVerified },
  { key: "join_in", title: "Join the conversation", detail: "Vote in a poll or answer an event.", target: 1, done: (f: Facts) => f.voices },
  { key: "goal", title: "Share your New Year Hood goal", detail: `One thing you'd like your street to fix or start in 2027. Post it with ${GOALS_TAG}.`, target: 1, done: (f: Facts) => f.goalPosts },
  { key: "face", title: "Show your Hood face", detail: "Add a profile photo and a short bio, so neighbours know you.", target: 2, done: (f: Facts) => Number(f.hasPhoto) + Number(f.hasBio) },
] as const;
export type ChallengeKey = (typeof CHALLENGES)[number]["key"];

export function progress(f: Facts) {
  return CHALLENGES.map((c) => ({ key: c.key, title: c.title, detail: c.detail, target: c.target, done: Math.min(c.target, c.done(f)) }));
}

export function earned(f: Facts): AchievementKey[] {
  const p = progress(f);
  const took = f.posts + f.postsAnswered + f.voices;
  return [
    ...(f.hoodmasPosts ? (["hoodmas_starter"] as const) : []),
    ...(took >= CONTRIBUTOR_AT ? (["festive_contributor"] as const) : []),
    ...(f.invitesVerified ? (["neighbourhood_connector"] as const) : []),
    ...(f.voices >= VOICE_AT ? (["community_voice"] as const) : []),
    ...(f.activeInNewYear ? (["new_year_trailblazer"] as const) : []),
    ...(p.every((c) => c.done >= c.target) ? (["hoodmas_champion"] as const) : []),
  ];
}

/** A tag as a whole word, any case: "#hoodmas!" counts, "#HoodmasSale" doesn't. */
export const tagPattern = (tag: string) => new RegExp(`(^|[^\\w#])${tag}(?![\\w])`, "i");

/** A Hood's points for "Hood of the week": posts by neighbours count 2, comments 1; each person at most 10, so one can't carry (or flood) a Hood. */
export const HOOD_POINTS = { post: 2, comment: 1, perPerson: 10 } as const;
