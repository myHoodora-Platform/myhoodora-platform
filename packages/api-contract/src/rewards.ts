/**
 * The festive reward reveal (contract §57): once a day, after a campaign challenge, a verified neighbour
 * opens a surprise. The server picks it; the wheel, scratch card and gift box only show what it picked.
 *
 * Prizes are a locked tier: until staff unlock them (counsel's clearance and the owner),
 * the API never returns one, and nothing a neighbour sees mentions prizes or winning.
 */

export const REWARD_FORMATS = ["wheel", "scratch", "box"] as const;
export type RewardFormat = (typeof REWARD_FORMATS)[number];

export const REWARD_KINDS = ["no_prize", "prize"] as const;
export type RewardKind = (typeof REWARD_KINDS)[number];

export const PRIZE_TYPES = ["airtime", "data", "voucher", "hamper", "merchandise", "local_discount", "ai_trial"] as const;
export type PrizeType = (typeof PRIZE_TYPES)[number];

/** Airtime and data go to a phone number, asked for only on the claim form. */
export const PHONE_PRIZES: readonly PrizeType[] = ["airtime", "data"];
/** Set up by staff on the email of the account that won it (the myHoodora AI trial). */
export const ACCOUNT_EMAIL_PRIZES: readonly PrizeType[] = ["ai_trial"];
/** `minActiveDays` counts active days in this many days up to the reveal. */
export const ACTIVE_WINDOW_DAYS = 30;

export const PRIZE_TYPE_NAMES: Record<PrizeType, string> = {
  airtime: "Airtime",
  data: "Data",
  voucher: "Voucher",
  hamper: "Hamper",
  merchandise: "Merchandise",
  local_discount: "Local discount",
  ai_trial: "myHoodora AI trial",
};

export const CLAIM_STATUSES = ["pending", "approved", "rejected", "fulfilled", "expired"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const FORMAT_NAMES: Record<RewardFormat, string> = { wheel: "Spin the wheel", scratch: "Scratch card", box: "Pick a gift box" };

/** One thing the reveal can land on, as a neighbour sees it. */
export interface RewardOutcomeView {
  key: string;
  label: string;
  description: string;
  kind: RewardKind;
  /** Prizes only. */
  prizeType?: PrizeType;
  valueNaira?: number;
}

export interface RewardClaimView {
  id: string;
  status: ClaimStatus;
  /** Last moment to send the claim form. */
  expiresAt: string;
  /** The form has been sent. */
  submitted: boolean;
  /** Airtime and data: the form asks for a phone number. */
  needsPhone: boolean;
  /** The myHoodora AI trial: set up on the account's email, so the form asks for no number. */
  toAccountEmail: boolean;
  /** When the details on the form are deleted. */
  detailsDeleteAt: string;
}

/** `POST /campaigns/play` → `{ play }`; also today's play in `GET /campaigns/rewards`. */
export interface RewardPlayView {
  id: string;
  format: RewardFormat;
  /** Lagos day, YYYY-MM-DD. */
  day: string;
  outcome: RewardOutcomeView;
  playedAt: string;
  /** Prizes only, once they're unlocked. */
  claim?: RewardClaimView;
}

/** What's printed with every reveal once prizes are unlocked; absent (null) until then. */
export interface RewardTerms {
  rules: string;
  noPurchase: string;
  sponsorDisclaimer: string;
  permitRef: string;
  /** The published odds, from the weights: `GET /campaigns/rewards/odds`, and the public web page `/shared/festive/odds`. */
  oddsPath: string;
}

export type RewardUnavailable = "closed" | "not_eligible" | "no_challenge_today" | "played_today";

/** `GET /campaigns/rewards`. */
export interface RewardsView {
  /** They can open one now. */
  available: boolean;
  /** Why not, when not. */
  reason: RewardUnavailable | null;
  /** The switched-on ways of opening it. */
  formats: RewardFormat[];
  /**
   * Today's way of opening it, picked by the server at random for this person and day (the same all day).
   * Send it back as `format` when playing; any other is refused (409). It never changes the odds.
   */
  format: RewardFormat;
  /** What the wheel, card and boxes can show: no prizes while they're locked. */
  outcomes: RewardOutcomeView[];
  today: RewardPlayView | null;
  /** Their earlier reveals, newest first ("my rewards"). */
  history: RewardPlayView[];
  terms: RewardTerms | null;
}

/** `POST /campaigns/play`. `clientId`: the same id on a retry gets the same result. */
export interface RewardPlayInput {
  format: RewardFormat;
  clientId: string;
  device?: string;
}

/** `POST /campaigns/rewards/claims/:id`: the claim form. `phone` for airtime and data only. */
export interface RewardClaimInput {
  fullName: string;
  phone?: string;
  consent: true;
}

/** `GET /campaigns/rewards/odds` (published only once prizes are unlocked). */
export interface RewardOdds {
  /** `minActiveDays`: only for someone active on at least that many of the last 30 days. */
  outcomes: { label: string; kind: RewardKind; percent: number; minActiveDays?: number }[];
  note: string;
  updatedAt: string;
}

// ── Staff ──────────────────────────────────────────────────────────────────

export interface RewardOutcomeAdmin extends RewardOutcomeView {
  weight: number;
  /** null: unlimited. */
  stock: number | null;
  /** null: no daily limit. */
  dailyCap: number | null;
  /** Prizes only: kept for someone active on at least this many of the last 30 days. null: anyone. */
  minActiveDays: number | null;
  enabled: boolean;
  /** Given today. */
  today: number;
}

export interface RewardUnlockState {
  /** All conditions met: prizes can be returned right now. */
  open: boolean;
  prizesUnlocked: boolean;
  clearanceRef: string | null;
  expiresAt: string | null;
  note: string | null;
  requestedBy: { uid: string; name: string } | null;
  /** What's still missing, in words, when not open. */
  missing: string[];
}

export interface RewardSettingsView {
  /** Which ways of opening it are on; each neighbour gets one of them at random each day. */
  formats: Record<RewardFormat, boolean>;
  /** No prize's weight moves here when a prize runs out, hits its cap or the budget. */
  fallbackKey: string;
  lifetimeCapNaira: number;
  dailyBudgetNaira: number;
  /** Days a winner has to send the claim form. */
  claimDays: number;
  /** Days after a claim closes that its details are deleted. */
  retentionDays: number;
  content: { rules: string; noPurchase: string; sponsorDisclaimer: string; permitRef: string };
}

/** `GET /admin/rewards`. */
export interface RewardsAdminView {
  settings: RewardSettingsView;
  unlock: RewardUnlockState;
  outcomes: RewardOutcomeAdmin[];
  live: {
    day: string;
    playsToday: number;
    noPrizeToday: number;
    prizesToday: number;
    budgetUsedNaira: number;
    flaggedPending: number;
    byFormat: Record<RewardFormat, number>;
  };
  /** The odds page as it would be published, from the weights. */
  odds: RewardOdds;
}

export type RewardSettingsInput = Partial<Omit<RewardSettingsView, "content" | "formats">> & {
  formats?: Partial<Record<RewardFormat, boolean>>;
  content?: Partial<RewardSettingsView["content"]>;
};

export type RewardOutcomeInput = Partial<Pick<RewardOutcomeAdmin, "label" | "description" | "weight" | "stock" | "dailyCap" | "enabled" | "valueNaira" | "minActiveDays">>;

export interface FlaggedPlay {
  id: string;
  uid: string;
  displayName: string;
  day: string;
  format: RewardFormat;
  outcome: string;
  reasons: string[];
  review: "pending" | "cleared" | "confirmed";
}

/** `GET /admin/rewards/claims`. Details are gone once deleted. */
export interface RewardClaimAdmin {
  id: string;
  uid: string;
  displayName: string;
  prize: string;
  prizeType: PrizeType;
  valueNaira: number;
  status: ClaimStatus;
  wonAt: string;
  expiresAt: string;
  submittedAt: string | null;
  /** `email`: the account's, copied when the form is sent for an AI trial. */
  details: { fullName: string; phone: string | null; email: string | null } | null;
  detailsDeleteAt: string;
  detailsDeleted: boolean;
  decisions: { status: ClaimStatus; reason: string; by: string; at: string }[];
}

// ── Words and maths shared by web and mobile ───────────────────────────────
// While prizes are locked the API sends no prize outcomes, history or terms, and none of these words
// mention prizes or winning: only a prize outcome (which exists only once unlocked) brings them in.

export interface EntryCopy {
  title: string;
  body: string;
  /** null when there's nothing to open right now. */
  action: string | null;
}

export function entryCopy(v: RewardsView): EntryCopy {
  const title = "Today's surprise";
  if (v.available) return { title, body: "You've taken a step today, so today's surprise is ready. One a day, until the challenges end.", action: "Open it" };
  switch (v.reason) {
    case "played_today":
      return { title, body: v.today ? `Today you got: ${v.today.outcome.label}. Come back tomorrow for another.` : "You've opened today's. Come back tomorrow for another.", action: null };
    case "no_challenge_today":
      return { title, body: "Take a step on any challenge below today, then come back here to open today's surprise.", action: null };
    case "not_eligible":
      return { title, body: "Surprises are for verified neighbours. Verify your address to join in.", action: null };
    default:
      return { title, body: "The daily surprises aren't open right now.", action: null };
  }
}

/** Degrees to turn the wheel so the middle of slice `index` of `n` ends under the top pointer, after `spins` full turns. */
export function wheelTurn(index: number, n: number, spins = 5): number {
  const slice = 360 / Math.max(n, 1);
  const i = Math.min(Math.max(index, 0), Math.max(n - 1, 0));
  return 360 * spins + (360 - (i * slice + slice / 2));
}

/** A label in one line, or two split at the space nearest its middle when it's long. */
export function wheelLines(label: string): string[] {
  if (label.length <= 12 || !label.includes(" ")) return [label];
  const spaces = [...label.matchAll(/ /g)].map((m) => m.index!);
  const at = spaces.reduce((best, i) => (Math.abs(i - label.length / 2) < Math.abs(best - label.length / 2) ? i : best));
  return [label.slice(0, at), label.slice(at + 1)];
}

/**
 * Where a wheel label sits on a 200×200 wheel: along its slice, from near the rim towards the hub, turned so
 * it never reads upside down, in one or two lines, at a size that fits the longest line (wheel units).
 */
export function wheelLabels(labels: string[]): { rotate: number; x: number; anchor: "start" | "end"; fontSize: number; lines: string[] }[] {
  const n = Math.max(labels.length, 1);
  const slice = 360 / n;
  const split = labels.map(wheelLines);
  const longest = Math.max(1, ...split.flat().map((l) => l.length));
  // About 70 units from the rim to the hub; Outfit bold is about 0.55 em a letter.
  const fontSize = Math.min(11, Math.max(7, 70 / (longest * 0.55)));
  return split.map((lines, i) => {
    const mid = i * slice + slice / 2;
    // SVG turns from 3 o'clock, the wheel from 12. The left half is turned the other way, so it reads upright.
    return mid > 180 ? { rotate: mid + 90, x: 12, anchor: "start", fontSize, lines } : { rotate: mid - 90, x: 188, anchor: "end", fontSize, lines };
  });
}

export const CLAIM_STATUS_WORDS: Record<ClaimStatus, string> = {
  pending: "Waiting for your details",
  approved: "Checked, on its way",
  rejected: "Not approved",
  fulfilled: "Sent",
  expired: "Time to claim passed",
};

export function claimLine(c: RewardClaimView): string {
  if (c.status === "pending" && c.submitted) return "Details received, being checked";
  return CLAIM_STATUS_WORDS[c.status];
}

export function resultHeadline(p: RewardPlayView): string {
  return p.outcome.kind === "prize" ? `You've won: ${p.outcome.label}` : p.outcome.label;
}

/** What else the claim form's consent covers besides the name. */
export function claimConsentExtra(c: Pick<RewardClaimView, "needsPhone" | "toAccountEmail">): string {
  if (c.needsPhone) return " and this phone number";
  if (c.toAccountEmail) return " and my account's email";
  return "";
}

/** The claim form's note for a prize set up on the account's email. */
export const ACCOUNT_EMAIL_NOTE = "We'll set it up on the email address on your myHoodora account, so there's no number to give.";

/** Under a gated prize in the odds: who it can land for. */
export const activeGateLine = (minActiveDays: number) => `Very active neighbours only: active on at least ${minActiveDays} of the last ${ACTIVE_WINDOW_DAYS} days.`;
