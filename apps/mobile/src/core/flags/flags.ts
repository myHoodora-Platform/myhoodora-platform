import { useQuery } from "@tanstack/react-query";
import type { FlagsResponse, FlagValue } from "@myhoodora/api-contract/flags";
import { apiFetch } from "@/core/api/client";
import { useAuth } from "@/core/auth/auth-provider";

/**
 * Feature flags and A/B tests (contract §60), read once per session for the signed-in person (refreshed
 * every 10 minutes). Until they load, or if they can't, every flag reads as off: a flag only ever adds
 * something, so an old API or no network changes nothing.
 *
 *   const { on, version } = useFlag("new-composer");
 */
export function useFlags(): Record<string, FlagValue> | undefined {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["flags", user?.uid ?? null],
    queryFn: () => apiFetch<FlagsResponse>(user!, "/flags").then((r) => r.flags ?? {}),
    enabled: Boolean(user),
    staleTime: 10 * 60_000,
    retry: false,
  }).data;
}

export function useFlag(key: string): { ready: boolean; on: boolean; version: string | null } {
  const flags = useFlags();
  const value = flags?.[key];
  return { ready: flags !== undefined, on: value !== undefined && value !== false, version: typeof value === "string" ? value : null };
}
