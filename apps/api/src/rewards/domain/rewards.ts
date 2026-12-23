/**
 * The reward reveal's rules, free of the database (contract §57). The server picks; the format (wheel,
 * scratch card, gift box) is only how the pick is shown and never changes the odds.
 */

// Mirrors packages/api-contract/src/rewards.ts (the API doesn't import the contract package).
export const REWARD_FORMATS = ["wheel", "scratch", "box"] as const;
export type RewardFormat = (typeof REWARD_FORMATS)[number];
export const REWARD_KINDS = ["no_prize", "prize"] as const;
export type RewardKind = (typeof REWARD_KINDS)[number];
export const PRIZE_TYPES = ["airtime", "data", "voucher", "hamper", "merchandise", "local_discount", "ai_trial"] as const;
export type PrizeType = (typeof PRIZE_TYPES)[number];
export const PHONE_PRIZES: readonly PrizeType[] = ["airtime", "data"];
/** Set up by staff on the email of the account that won it: the form asks for no phone. */
export const ACCOUNT_EMAIL_PRIZES: readonly PrizeType[] = ["ai_trial"];
/** `minActiveDays` counts active days (posts, replies, votes, RSVPs) in this many days up to the play. */
export const ACTIVE_WINDOW_DAYS = 30;
/** The AI trial's starting gate: active on 20 of the last 30 days. Staff can change it. */
export const AI_TRIAL_MIN_ACTIVE_DAYS = 20;
export const CLAIM_STATUSES = ["pending", "approved", "rejected", "fulfilled", "expired"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export interface OutcomeRule {
  key: string;
  label: string;
  description: string;
  kind: RewardKind;
  weight: number;
  stock: number | null;
  dailyCap: number | null;
  enabled: boolean;
  prizeType?: PrizeType;
  valueNaira?: number;
  /** Prizes only: given only to someone active on at least this many of the last ACTIVE_WINDOW_DAYS days. null/absent: no gate. */
  minActiveDays?: number | null;
  order: number;
}

/** No-prize outcomes on; prizes off with weight 0, ready for when (if) clearance arrives. */
export const SEED_OUTCOMES: OutcomeRule[] = [
  { key: "badge_credit", label: "Badge boost", description: "A step towards your next Hoodmas badge, on us.", kind: "no_prize", weight: 30, stock: null, dailyCap: null, enabled: true, order: 1 },
  { key: "streak_shield", label: "Streak shield", description: "Miss a day and your streak stays safe, once.", kind: "no_prize", weight: 20, stock: null, dailyCap: null, enabled: true, order: 2 },
  { key: "bonus_challenge", label: "Bonus challenge", description: "Say hello to a neighbour you haven't met yet on myHoodora.", kind: "no_prize", weight: 25, stock: null, dailyCap: null, enabled: true, order: 3 },
  { key: "team_shoutout", label: "Hood Team shout-out", description: "The Hood Team may thank you by name in your Hood this week.", kind: "no_prize", weight: 10, stock: null, dailyCap: null, enabled: true, order: 4 },
  { key: "daily_reminder", label: "Tomorrow's challenge", description: "Come back tomorrow: there's a new surprise after your next challenge.", kind: "no_prize", weight: 15, stock: null, dailyCap: null, enabled: true, order: 5 },
  { key: "prize_airtime", label: "Airtime", description: "Airtime for your phone.", kind: "prize", prizeType: "airtime", valueNaira: 500, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 11 },
  { key: "prize_data", label: "Data bundle", description: "A data bundle for your phone.", kind: "prize", prizeType: "data", valueNaira: 1000, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 12 },
  { key: "prize_food_voucher", label: "Food voucher", description: "A voucher for food.", kind: "prize", prizeType: "voucher", valueNaira: 5000, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 13 },
  { key: "prize_shopping_voucher", label: "Shopping voucher", description: "A voucher for shopping.", kind: "prize", prizeType: "voucher", valueNaira: 5000, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 14 },
  { key: "prize_hamper", label: "Festive hamper", description: "A festive hamper.", kind: "prize", prizeType: "hamper", valueNaira: 15000, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 15 },
  { key: "prize_local_discount", label: "Local business discount", description: "A discount at a business near you.", kind: "prize", prizeType: "local_discount", valueNaira: 2000, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 16 },
  { key: "prize_merch", label: "myHoodora merchandise", description: "Something from myHoodora to wear or use.", kind: "prize", prizeType: "merchandise", valueNaira: 3000, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 17 },
  // One of the biggest: rare (staff give it a small weight and stock) and only for the most active neighbours.
  { key: "prize_ai_trial", label: "myHoodora AI trial", description: "Early trial access to myHoodora AI, set up on your account's email.", kind: "prize", prizeType: "ai_trial", valueNaira: 0, minActiveDays: AI_TRIAL_MIN_ACTIVE_DAYS, weight: 0, stock: 0, dailyCap: 0, enabled: false, order: 18 },
];

export const DEFAULT_FALLBACK = "badge_credit";

/** What the unlock needs, as stored. */
export interface UnlockFacts {
  prizesUnlocked: boolean;
  clearanceRef?: string | null;
  unlockExpiresAt?: Date | null;
  unlockRequestedBy?: string | null;
}

/**
 * Prizes can be returned only when every one of these holds. Returns what's missing (empty: open).
 * `campaignLive`: switched on and inside its dates.
 */
export function unlockMissing(u: UnlockFacts, campaignLive: boolean, now: Date): string[] {
  const missing: string[] = [];
  if (!u.prizesUnlocked) missing.push("The owner hasn't unlocked prizes.");
  if (!u.clearanceRef?.trim()) missing.push("No clearance reference is recorded.");
  if (!u.unlockExpiresAt || u.unlockExpiresAt <= now) missing.push("The clearance has no expiry date, or it has passed.");
  if (!campaignLive) missing.push("The campaign isn't live.");
  return missing;
}

export const prizesOpen = (u: UnlockFacts, campaignLive: boolean, now: Date) => unlockMissing(u, campaignLive, now).length === 0;

/** Today's counts that limit prizes. */
export interface DayState {
  /** Given today, per outcome key. */
  issued: Record<string, number>;
  /** Naira given in prizes today. */
  spentNaira: number;
}

export interface PlayContext {
  open: boolean;
  /** A flagged account never gets a prize. */
  flagged: boolean;
  day: DayState;
  dailyBudgetNaira: number;
  /** Naira this person has had in prizes, all campaigns, and their cap. */
  lifetimeNaira: number;
  lifetimeCapNaira: number;
  fallbackKey: string;
  /** Days this person was active in the last ACTIVE_WINDOW_DAYS days (for `minActiveDays`). */
  activeDays: number;
}

/** Why a prize can't be given right now, or null if it can. */
export function prizeBlock(o: OutcomeRule, ctx: PlayContext): string | null {
  if (!ctx.open) return "locked";
  if (ctx.flagged) return "flagged";
  if (o.minActiveDays && ctx.activeDays < o.minActiveDays) return "not_active_enough";
  if (o.stock !== null && o.stock <= 0) return "out_of_stock";
  if (o.dailyCap !== null && (ctx.day.issued[o.key] ?? 0) >= o.dailyCap) return "daily_cap";
  const value = o.valueNaira ?? 0;
  if (ctx.day.spentNaira + value > ctx.dailyBudgetNaira) return "daily_budget";
  if (ctx.lifetimeNaira + value > ctx.lifetimeCapNaira) return "lifetime_cap";
  return null;
}

/**
 * The weights the pick uses right now. Disabled outcomes are out. A prize that can't be given (locked,
 * flagged, not active enough, out of stock, over its daily cap, over the budget or the person's cap) is out too, and its
 * weight moves to the fallback no-prize outcome, so the chance of each other outcome stays the same.
 * While prizes are locked, prize rows aren't even in the list that comes back.
 */
export function effectiveWeights(outcomes: readonly OutcomeRule[], ctx: PlayContext): { key: string; weight: number }[] {
  const on = outcomes.filter((o) => o.enabled && o.weight > 0);
  const fallback = outcomes.find((o) => o.key === ctx.fallbackKey && o.kind === "no_prize" && o.enabled) ?? outcomes.find((o) => o.kind === "no_prize" && o.enabled);
  let moved = 0;
  const out: { key: string; weight: number }[] = [];
  for (const o of on) {
    if (o.kind === "prize" && prizeBlock(o, ctx)) {
      moved += o.weight;
      continue;
    }
    out.push({ key: o.key, weight: o.weight });
  }
  if (moved && fallback) {
    const f = out.find((w) => w.key === fallback.key);
    if (f) f.weight += moved;
    else out.push({ key: fallback.key, weight: moved });
  }
  return out;
}

/** A weighted pick. `random` in [0, 1). */
export function pick(weights: readonly { key: string; weight: number }[], random: number): string | null {
  const total = weights.reduce((s, w) => s + w.weight, 0);
  if (total <= 0) return null;
  let at = random * total;
  for (const w of weights) {
    if (at < w.weight) return w.key;
    at -= w.weight;
  }
  return weights[weights.length - 1]!.key;
}

/** The published odds: each enabled outcome's share of the weights, as a percent to one decimal place. */
export function oddsTable(outcomes: readonly OutcomeRule[], open: boolean): { label: string; kind: RewardKind; percent: number; minActiveDays?: number }[] {
  const on = outcomes.filter((o) => o.enabled && o.weight > 0 && (open || o.kind === "no_prize")).sort((a, b) => a.order - b.order);
  const total = on.reduce((s, o) => s + o.weight, 0);
  return on.map((o) => ({
    label: o.label,
    kind: o.kind,
    percent: total ? Math.round((o.weight / total) * 1000) / 10 : 0,
    ...(o.kind === "prize" && o.minActiveDays ? { minActiveDays: o.minActiveDays } : {}),
  }));
}

/** A Nigerian mobile number, written either way: 0803… or +234803…. */
export function normalPhone(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, "");
  const m = /^(?:\+?234|0)([789][01]\d{8})$/.exec(digits);
  return m ? `+234${m[1]}` : null;
}

/** A client's id for one press of the button: a retry with it gets the same result. */
export const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Today's way of opening it, for one person: one of the switched-on formats, picked at random per person and
 * Lagos day, and the same all day (so closing and opening again doesn't change it). Presentation only: the
 * odds are the same whichever it is. A stable hash (FNV-1a), not a secret: nothing depends on guessing it.
 */
export function formatFor(formats: readonly RewardFormat[], uid: string, day: string, campaignKey = ""): RewardFormat {
  if (formats.length <= 1) return formats[0] ?? "wheel";
  let h = 0x811c9dc5;
  for (const ch of `${campaignKey}|${uid}|${day}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return formats[h % formats.length]!;
}
