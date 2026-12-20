"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { forgetUsage, pauseUsage, resumeUsage, trackPage, trackTap, useUsageConsent } from "@/lib/analytics/usage";

/** Counts the pages a signed-in neighbour opens, only after their yes (lib/analytics/usage.ts). Renders nothing. */
export function UsageTracker() {
  const { user } = useAuth();
  const path = usePathname();
  const { consent } = useUsageConsent();

  useEffect(() => {
    if (!user) forgetUsage();
    else trackPage(user, path);
  }, [user, path, consent?.choice]);

  useEffect(() => {
    // Hiding the tab ends the page's time; coming back starts it again (a new session after 30 minutes).
    const change = () => (document.visibilityState === "hidden" ? pauseUsage() : resumeUsage());
    document.addEventListener("visibilitychange", change);
    window.addEventListener("pagehide", pauseUsage);
    // Taps, after a yes (trackTap checks): captured before any handler can stop them.
    document.addEventListener("click", trackTap, { capture: true, passive: true });
    return () => {
      document.removeEventListener("click", trackTap, { capture: true });
      document.removeEventListener("visibilitychange", change);
      window.removeEventListener("pagehide", pauseUsage);
    };
  }, []);

  return null;
}
