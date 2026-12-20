"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { FlagsResponse, FlagValue } from "@myhoodora/api-contract/flags";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "./api/client";

/**
 * Feature flags and A/B tests (contract §60), read once per signed-in person per page load. Until they
 * load, or if they can't, every flag reads as off: a flag only ever adds something.
 *
 *   const { on, version } = useFlag("new-composer");
 *   if (version === "big-button") …
 */
let cache: { uid: string; promise: Promise<Record<string, FlagValue>> } | null = null;

export function loadFlags(user: User): Promise<Record<string, FlagValue>> {
  if (cache?.uid !== user.uid) {
    cache = { uid: user.uid, promise: apiFetch<FlagsResponse>(user, "/flags").then((r) => r.flags ?? {}).catch(() => ({})) };
  }
  return cache.promise;
}

export function useFlag(key: string): { ready: boolean; on: boolean; version: string | null } {
  const { user } = useAuth();
  const [value, setValue] = useState<FlagValue | undefined>(undefined);
  useEffect(() => {
    let live = true;
    if (user) void loadFlags(user).then((flags) => live && setValue(flags[key] ?? false));
    else setValue(false);
    return () => {
      live = false;
    };
  }, [user, key]);
  return { ready: value !== undefined, on: value !== undefined && value !== false, version: typeof value === "string" ? value : null };
}
