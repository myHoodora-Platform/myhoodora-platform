import type { User } from "firebase/auth";
import type {
  FlaggedPlay,
  RewardClaimAdmin,
  RewardClaimInput,
  RewardClaimView,
  RewardOdds,
  RewardOutcomeInput,
  RewardPlayInput,
  RewardPlayView,
  RewardsAdminView,
  RewardSettingsInput,
  RewardsView,
  ClaimStatus,
  PrizeType,
} from "@myhoodora/api-contract/rewards";
import { ApiError, apiFetch } from "./client";
import { API_BASE_URL, USE_MOCKS } from "./config";
import { adminGet, adminSend, qs } from "./admin/http";

/** The festive reward reveal (contract §57). Live only: it has no preview data. */
function requireLive(): void {
  if (USE_MOCKS) throw new ApiError("The festive surprise needs the live API.", 503, "server");
}

/** live: GET /campaigns/rewards. */
export async function getRewards(user: User): Promise<RewardsView> {
  requireLive();
  return apiFetch<RewardsView>(user, "/campaigns/rewards");
}

/** live: POST /campaigns/play. The server picks; the format is only how it's shown. Never retried automatically. */
export async function playReward(user: User, input: RewardPlayInput): Promise<RewardPlayView> {
  requireLive();
  return (await apiFetch<{ play: RewardPlayView }>(user, "/campaigns/play", { method: "POST", json: input })).play;
}

/** live: POST /campaigns/rewards/claims/:id — the winner's form. */
export async function sendClaim(user: User, id: string, input: RewardClaimInput): Promise<RewardClaimView> {
  requireLive();
  return (await apiFetch<{ claim: RewardClaimView }>(user, `/campaigns/rewards/claims/${id}`, { method: "POST", json: input })).claim;
}

/** live: GET /campaigns/rewards/odds — public; null while prizes are locked (404). */
export async function getOdds(): Promise<RewardOdds | null> {
  if (USE_MOCKS) return null;
  const res = await fetch(`${API_BASE_URL}/campaigns/rewards/odds`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError("Couldn't load the odds.", res.status, "server");
  return (await res.json()) as RewardOdds;
}

// ── Staff ──────────────────────────────────────────────────────────────────

export async function getRewardsAdmin(user: User): Promise<RewardsAdminView> {
  requireLive();
  return adminGet<RewardsAdminView>(user, "/rewards");
}

export async function updateRewardSettings(user: User, patch: RewardSettingsInput): Promise<RewardsAdminView> {
  requireLive();
  return adminSend<RewardsAdminView>(user, "/rewards/settings", patch, "PATCH");
}

export async function updateRewardOutcome(user: User, key: string, patch: RewardOutcomeInput): Promise<RewardsAdminView> {
  requireLive();
  return apiFetch<RewardsAdminView>(user, `/admin/rewards/outcomes/${encodeURIComponent(key)}`, { method: "PUT", json: patch });
}

export async function requestUnlock(user: User, input: { clearanceRef: string; expiresAt: string; note: string }): Promise<RewardsAdminView> {
  requireLive();
  return adminSend<RewardsAdminView>(user, "/rewards/unlock", input);
}

export async function lockPrizes(user: User, reason: string): Promise<RewardsAdminView> {
  requireLive();
  return adminSend<RewardsAdminView>(user, "/rewards/lock", { reason });
}

export async function getFlaggedPlays(user: User, review: FlaggedPlay["review"] = "pending"): Promise<FlaggedPlay[]> {
  requireLive();
  return adminGet<FlaggedPlay[]>(user, "/rewards/plays", { review });
}

export async function reviewPlay(user: User, id: string, decision: "cleared" | "confirmed", reason: string): Promise<void> {
  requireLive();
  await adminSend(user, `/rewards/plays/${id}/review`, { decision, reason });
}

export interface ClaimQuery {
  status?: ClaimStatus | "all";
  prizeType?: PrizeType | "all";
  q?: string;
  page?: number;
  pageSize?: number;
}

export async function getClaims(user: User, q: ClaimQuery): Promise<{ items: RewardClaimAdmin[]; page: number; pageSize: number; total: number }> {
  requireLive();
  return adminGet(user, "/rewards/claims", q);
}

export async function decideClaim(user: User, id: string, status: "approved" | "rejected" | "fulfilled", reason: string): Promise<RewardClaimAdmin> {
  requireLive();
  return adminSend<RewardClaimAdmin>(user, `/rewards/claims/${id}/decide`, { status, reason });
}

/** live: GET /admin/rewards/claims?format=csv — the export is audited by the API. */
export async function downloadClaimsCsv(user: User, q: ClaimQuery): Promise<void> {
  requireLive();
  const res = await fetch(`${API_BASE_URL}/admin/rewards/claims${qs({ status: q.status, prizeType: q.prizeType, q: q.q, format: "csv" })}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
  if (!res.ok) throw new ApiError("Couldn't download the spreadsheet.", res.status, "server");
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: `myhoodora-festive-winners-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}
