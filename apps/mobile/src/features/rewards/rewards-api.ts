import type { User } from "@firebase/auth";
import { ApiError } from "@myhoodora/api-contract/errors";
import type { RewardClaimInput, RewardClaimView, RewardOdds, RewardPlayInput, RewardPlayView, RewardsView } from "@myhoodora/api-contract/rewards";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, apiFetchPublic } from "@/core/api/client";
import { useSignedInUser } from "@/core/auth/auth-provider";

/** The festive surprise (contract §57). The server picks every result; the app only shows it. */
export const rewardKeys = { mine: (uid: string) => ["rewards", uid] as const };

/** Never cached across opens: a stale "ready" would only lead to a refused play. */
export function useRewards() {
  const user = useSignedInUser();
  return useQuery({ queryKey: rewardKeys.mine(user.uid), queryFn: () => apiFetch<RewardsView>(user, "/campaigns/rewards"), staleTime: 0, refetchOnMount: "always", retry: false });
}

export async function playReward(user: User, input: RewardPlayInput): Promise<RewardPlayView> {
  return (await apiFetch<{ play: RewardPlayView }>(user, "/campaigns/play", { method: "POST", json: input })).play;
}

export async function sendClaim(user: User, id: string, input: RewardClaimInput): Promise<RewardClaimView> {
  return (await apiFetch<{ claim: RewardClaimView }>(user, `/campaigns/rewards/claims/${id}`, { method: "POST", json: input })).claim;
}

/** null while nothing is published (prizes locked). */
export async function getOdds(): Promise<RewardOdds | null> {
  try {
    return await apiFetchPublic<RewardOdds>("/campaigns/rewards/odds");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** The anonymous funnel step (contract §43): the reveal was opened. Fire and forget. */
export function trackRewardView(): void {
  void apiFetchPublic("/public/funnel", { method: "POST", json: { event: "reward_view" } }).catch(() => undefined);
}
