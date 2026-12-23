"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { RewardOdds } from "@myhoodora/api-contract/rewards";
import { getOdds } from "@/lib/api/rewards";
import { activeGateLine } from "./reward-copy";
import { ROUTES } from "@/lib/routes";

/** The published odds (contract §57), worked out from the live weights. Only exists once prizes are unlocked. */
export function OddsPage() {
  const [odds, setOdds] = useState<RewardOdds | null | undefined>(undefined);
  useEffect(() => {
    getOdds().then(setOdds, () => setOdds(null));
  }, []);

  return (
    <main className="mx-auto min-h-screen max-w-xl px-4 py-10 text-foreground">
      <h1 className="text-2xl font-bold">Festive surprise: the odds</h1>
      {odds === undefined && <div className="mt-6 h-40 animate-pulse rounded-2xl bg-muted" aria-label="Loading" />}
      {odds === null && <p className="mt-4 text-muted-foreground">There is nothing published here right now.</p>}
      {odds && (
        <>
          <p className="mt-2 text-sm text-muted-foreground">{odds.note}</p>
          <table className="mt-6 w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-muted-foreground">
                <th className="py-2 font-medium">Outcome</th>
                <th className="py-2 text-right font-medium">Chance per daily open</th>
              </tr>
            </thead>
            <tbody>
              {odds.outcomes.map((o) => (
                <tr key={o.label} className="border-b border-border">
                  <td className="py-2.5 pr-3">
                    {o.label}
                    {o.minActiveDays ? <span className="block text-xs text-muted-foreground">{activeGateLine(o.minActiveDays)}</span> : null}
                  </td>
                  <td className="py-2.5 text-right tabular-nums">{o.percent.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-xs text-muted-foreground">Last worked out {new Date(odds.updatedAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })}, Lagos time.</p>
        </>
      )}
      <Link href={ROUTES.festive} className="mt-8 inline-block text-sm font-semibold underline underline-offset-2">
        Back to the festive page
      </Link>
    </main>
  );
}
