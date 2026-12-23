import type { User } from "firebase/auth";
import type { AdminFlag, FlagResults } from "@myhoodora/api-contract/flags";
import { ApiError, apiFetch } from "../client";
import { isLive } from "../config";
import { adminGet, adminSend } from "./http";

function requireLive(): void {
  if (!isLive("admin.analytics")) throw new ApiError("Flags need the live API. Turn off preview mode to see them.", 503, "server");
}

/** What the admin form sends: everything but the bookkeeping. */
export type FlagInput = Omit<AdminFlag, "updatedAt" | "updatedByName" | "cohort" | "metric"> & { cohort?: string; metric?: string };

/** live: GET /admin/flags (contract §60). */
export function listFlags(user: User): Promise<AdminFlag[]> {
  requireLive();
  return adminGet(user, "/flags");
}

/** live: GET /admin/flags/:key/results: an A/B test per version against the control. */
export function getFlagResults(user: User, key: string): Promise<FlagResults> {
  requireLive();
  return adminGet(user, `/flags/${encodeURIComponent(key)}/results`);
}

/** live: POST /admin/flags or PATCH /admin/flags/:key. Needs settings.manage; audited. */
export function saveFlag(user: User, flag: FlagInput, isNew: boolean): Promise<AdminFlag> {
  requireLive();
  return isNew ? adminSend(user, "/flags", flag) : adminSend(user, `/flags/${encodeURIComponent(flag.key)}`, flag, "PATCH");
}

/** live: DELETE /admin/flags/:key, with its A/B records. Needs settings.manage; audited. */
export async function deleteFlag(user: User, key: string): Promise<void> {
  requireLive();
  await apiFetch<void>(user, `/admin/flags/${encodeURIComponent(key)}`, { method: "DELETE" });
}
