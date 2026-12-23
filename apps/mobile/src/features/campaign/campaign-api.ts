import type { User } from "@firebase/auth";
import type { CampaignBanner, CampaignView } from "@myhoodora/api-contract/campaigns";
import { useQuery } from "@tanstack/react-query";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { apiFetch } from "@/core/api/client";
import { accountKeys, getAppConfig } from "@/features/account/account-api";

export const campaignKeys = { current: (uid: string) => ["campaign", uid] as const };

async function getCampaign(user: User): Promise<CampaignView | null> {
  return (await apiFetch<{ campaign: CampaignView | null }>(user, "/campaigns/current")).campaign;
}

/** My progress; asked again each time the screen opens, since people leave it to post. */
export function useCampaign() {
  const user = useSignedInUser();
  return useQuery({ queryKey: campaignKeys.current(user.uid), queryFn: () => getCampaign(user), staleTime: 0, refetchOnMount: "always" });
}

/** The campaign on right now, from app-config: undefined while loading, null when there isn't one. */
export function useCampaignBanner(): CampaignBanner | null | undefined {
  const config = useQuery({ queryKey: accountKeys.appConfig, queryFn: getAppConfig, staleTime: 60 * 60 * 1000 });
  if (!config.data) return config.isError ? null : undefined;
  const c = config.data.campaign;
  return c && campaignOn(c.endsAt) ? c : null;
}

const campaignOn = (endsAt: string) => Date.parse(endsAt) > Date.now();
