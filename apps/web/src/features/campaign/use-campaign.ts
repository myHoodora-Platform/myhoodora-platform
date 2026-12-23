"use client";

import { useCallback, useEffect, useState } from "react";
import type { CampaignBanner, CampaignView } from "@myhoodora/api-contract/campaigns";
import { useAuth } from "@/context/AuthContext";
import { getAppConfig } from "@/lib/api/app-config";
import { getCampaign } from "@/lib/api/campaign";

/** The campaign on right now, from app-config: undefined while loading, null when there isn't one. */
export function useCampaignBanner(): CampaignBanner | null | undefined {
  const [banner, setBanner] = useState<CampaignBanner | null | undefined>();
  useEffect(() => {
    let live = true;
    void getAppConfig().then((c) => {
      const b = c?.campaign;
      if (live) setBanner(b && Date.parse(b.endsAt) > Date.now() ? b : null);
    });
    return () => {
      live = false;
    };
  }, []);
  return banner;
}

/** My progress. Asked again whenever the page is looked at again: people leave it to post, then come back. */
export function useCampaign(): { campaign: CampaignView | null | undefined; failed: boolean; reload: () => void } {
  const { user } = useAuth();
  const [campaign, setCampaign] = useState<CampaignView | null | undefined>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    if (!user) return;
    getCampaign(user).then(
      (c) => (setCampaign(c), setFailed(false)),
      () => setFailed(true),
    );
  }, [user]);
  useEffect(() => {
    reload();
    const onVisible = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);
  return { campaign, failed, reload };
}

// Closed once per chapter: New Year brings it back once.
const closedKey = (b: CampaignBanner) => `mh-campaign-closed:${b.key}:${b.chapter}`;
export function bannerClosed(b: CampaignBanner): boolean {
  try {
    return localStorage.getItem(closedKey(b)) === "1";
  } catch {
    return false;
  }
}
export function closeBanner(b: CampaignBanner): void {
  try {
    localStorage.setItem(closedKey(b), "1");
  } catch {
    // Blocked storage: closed for this visit.
  }
}
