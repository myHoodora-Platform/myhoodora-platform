import type { AchievementKey } from "./achievements";

/** The festive campaign (contract §53): "Hoodmas", then "New Year, New Hood Goals". Temporary; what people earn isn't. */
export const CHALLENGE_KEYS = ["celebrate", "warmth", "connect", "join_in", "goal", "face"] as const;
export type ChallengeKey = (typeof CHALLENGE_KEYS)[number];

/** Typed in a post, these are how the API knows it's for the campaign: they work from any app version. */
export const HOODMAS_TAG = "#Hoodmas";
export const GOALS_TAG = "#HoodGoals";

export type CampaignChapter = "hoodmas" | "between" | "goals" | "closing";

/** What can be won, and how winners are chosen. Only there once staff have written both: nothing says "win" before. */
export interface CampaignPrize {
  what: string;
  rules: string;
}

export interface CampaignChallenge {
  key: ChallengeKey;
  title: string;
  detail: string;
  done: number;
  target: number;
  /** When it can be done, if not the whole campaign. */
  opensAt?: string;
  closesAt?: string;
}

/** `GET /campaigns/current` → `{ campaign: CampaignView | null }`. */
export interface CampaignView {
  key: string;
  chapter: CampaignChapter;
  title: string;
  tagline: string;
  startsAt: string;
  /** Challenges stop counting; badges already earned stay. */
  challengesEndAt: string;
  endsAt: string;
  /** Lagos time: challenges count right now. */
  open: boolean;
  challenges: CampaignChallenge[];
  completed: number;
  prize?: CampaignPrize | null;
  badges: { key: AchievementKey; earnedAt: string | null }[];
  hoodOfTheWeek: {
    /** Last full week's winner, once there is one. */
    winner: { name: string; city?: string } | null;
    /** This week so far: your Hood's place and points, if it has any. */
    mine: { name: string; points: number; place: number } | null;
    top: { name: string; points: number }[];
  };
}

/** In `GET /app-config` (`campaign`): enough for the banner, with nothing about the person. */
export interface CampaignBanner {
  key: string;
  chapter: CampaignChapter;
  title: string;
  tagline: string;
  endsAt: string;
  prize?: CampaignPrize | null;
  /**
   * How the feed shows it: "popup" (the card at the top of the feed, as always), "strip" (a slim strip that
   * can be closed) or "sheet" (once per chapter, from the bottom). Read it with `layoutOf`.
   */
  layout?: import("./greetings").GreetingLayout;
}

/** `GET /admin/campaign`. */
export interface CampaignAdmin {
  key: string;
  enabled: boolean;
  startsAt: string;
  hoodmasEndsAt: string;
  goalsStartAt: string;
  challengesEndAt: string;
  endsAt: string;
  hoodmasTitle: string;
  hoodmasTagline: string;
  goalsTitle: string;
  goalsTagline: string;
  /** Both empty: no prize, and "Stand a chance to win" shows nowhere. */
  prize: string;
  prizeRules: string;
  layout: import("./greetings").GreetingLayout;
  live: boolean;
  chapter: CampaignChapter | null;
  stats: {
    /** Neighbours with at least one completed challenge. */
    tookPart: number;
    challenges: { key: ChallengeKey; title: string; people: number }[];
    badges: { key: AchievementKey; name: string; people: number }[];
    hoods: { name: string; points: number; neighbours: number }[];
    populatedHoods: number;
  };
}

export type CampaignSettingsInput = Partial<Pick<CampaignAdmin, "enabled" | "startsAt" | "hoodmasEndsAt" | "goalsStartAt" | "challengesEndAt" | "endsAt" | "hoodmasTitle" | "hoodmasTagline" | "goalsTitle" | "goalsTagline" | "prize" | "prizeRules" | "layout">>;

/** Said under every prize, as both app stores ask. */
export const PRIZE_NOTE = "Run by myHoodora. Apple and Google aren't sponsors and aren't involved.";

export type ChallengeState = "open" | "done" | "later" | "closed";

/** Where a challenge stands now. Done stays done; the dates are the API's. */
export function challengeState(c: CampaignChallenge, open: boolean, now = Date.now()): ChallengeState {
  if (c.done >= c.target) return "done";
  if (!open || (c.closesAt && Date.parse(c.closesAt) <= now)) return "closed";
  return c.opensAt && Date.parse(c.opensAt) > now ? "later" : "open";
}

/** What each challenge's button says, the same on web and mobile. */
export const CHALLENGE_ACTIONS: Record<ChallengeKey, string> = {
  celebrate: "Write a post",
  warmth: "Go to your feed",
  connect: "Invite a neighbour",
  join_in: "See events",
  goal: "Share your goal",
  face: "Edit your profile",
};

/** The post a challenge starts you off with. */
export const CHALLENGE_STARTERS: Partial<Record<ChallengeKey, string>> = {
  celebrate: `What makes our street feel like Christmas: \n\n${HOODMAS_TAG}`,
  goal: `One thing I'd like our street to do in 2027: \n\n${GOALS_TAG}`,
};
