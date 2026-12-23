import type { User } from "firebase/auth";
import type { CampaignAdmin, CampaignSettingsInput, CampaignView } from "@myhoodora/api-contract/campaigns";
import { ApiError, apiFetch } from "./client";
import { USE_MOCKS } from "./config";
import { adminGet, adminSend } from "./admin/http";

/** live: GET /campaigns/current. Null while no campaign is on. */
export async function getCampaign(user: User): Promise<CampaignView | null> {
  if (USE_MOCKS) return null;
  return (await apiFetch<{ campaign: CampaignView | null }>(user, "/campaigns/current")).campaign;
}

function requireLive(): void {
  if (USE_MOCKS) throw new ApiError("The festive campaign needs the live API. Turn off preview mode to manage it.", 503, "server");
}

export async function getCampaignAdmin(user: User): Promise<CampaignAdmin> {
  requireLive();
  return adminGet<CampaignAdmin>(user, "/campaign");
}

export async function updateCampaign(user: User, patch: CampaignSettingsInput): Promise<CampaignAdmin> {
  requireLive();
  return adminSend<CampaignAdmin>(user, "/campaign", patch, "PATCH");
}
