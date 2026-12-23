"use client";

import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { Button } from "@myhoodora/ui/button";
import { setUsageConsent, shouldAskUsage, useUsageConsent } from "@/lib/analytics/usage";

/** Asks once, on the feed: "Help improve myHoodora?" Settings → Privacy changes the answer later. */
export function UsageConsentCard() {
  const { loaded, consent } = useUsageConsent();
  if (!loaded || !shouldAskUsage(consent)) return null;
  return (
    <section aria-labelledby="usage-consent" className="rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="flex items-start gap-3">
        <BarChart3 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="usage-consent" className="font-semibold">
            Help improve myHoodora?
          </h2>
          <p className="mt-0.5 text-muted-foreground">
            Share which pages you open and how long you stay, never your posts or messages. It stays with myHoodora.{" "}
            <Link href="/privacy#how-we-use-it" className="font-semibold text-primary hover:underline">
              Learn more
            </Link>
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button variant="outline" size="sm" onClick={() => setUsageConsent("denied", "card")}>
          No thanks
        </Button>
        <Button variant="outline" size="sm" onClick={() => setUsageConsent("granted", "card")}>
          Yes, I&apos;ll help
        </Button>
      </div>
    </section>
  );
}
