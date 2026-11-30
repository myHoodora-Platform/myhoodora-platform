"use client";

import { useState } from "react";
import Link from "next/link";
import { SearchX } from "lucide-react";
import { cn } from "@myhoodora/ui/utils";
import { Skeleton } from "@myhoodora/ui/skeleton";
import { AdminProblem, EmptyBody } from "@/components/admin/admin-states";
import { getLookupOutcomes } from "@/lib/api/admin/community";
import type { LookupOutcome, LookupOutcomeReport } from "@/lib/api/admin/types";
import { useAdminQuery } from "../use-admin-query";

const PERIODS = [7, 30, 90] as const;

/** The headline numbers, in the order a lookup tries them. */
const TILES: { label: string; outcomes: LookupOutcome[]; hint: string }[] = [
  { label: "Street found", outcomes: ["street"], hint: "The pin went on the street they typed" },
  { label: "Area only", outcomes: ["area"], hint: "The street wasn't found, so they placed the pin in the area" },
  { label: "City's middle", outcomes: ["city"], hint: "Neither was found; the map started in their city" },
  { label: "Not found", outcomes: ["not_found"], hint: "Nothing found: they had to retype or use their location" },
  { label: "Failed", outcomes: ["timeout", "error"], hint: "The lookup timed out or broke" },
];

const share = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : "–");

/**
 * The Verification page's "Address lookups" tab (contract §49): what the address lookup made of the
 * addresses people typed, and the areas it couldn't find. Which of those are Hood names says whether
 * suggesting Hood names as people type would help.
 */
export function LookupOutcomesPanel() {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const report = useAdminQuery((u) => getLookupOutcomes(u, days), `lookup-outcomes:${days}`);

  return (
    <section className="space-y-5" aria-label="Address lookups">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Every address typed at sign-up or when re-verifying, by what the lookup found. Only the area and city are counted, never the street.
        </p>
        <div role="group" aria-label="Period" className="flex gap-1 rounded-xl bg-muted p-1">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={p === days}
              onClick={() => setDays(p)}
              className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors", p === days ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {p} days
            </button>
          ))}
        </div>
      </div>

      {report.error && !report.data ? (
        <AdminProblem error={report.error} onRetry={report.refetch} />
      ) : !report.data ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : (
        <LookupOutcomeReportView data={report.data} />
      )}
    </section>
  );
}

/** The report itself, for a loaded period. */
export function LookupOutcomeReportView({ data }: { data: LookupOutcomeReport }) {
  const total = Object.values(data.totals).reduce((a, b) => a + b, 0);
  const notFound = data.totals.not_found;
  if (total === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card">
        <EmptyBody icon={SearchX} title="No address lookups counted yet" description={`None since ${data.since}. They're counted as people type their address at sign-up.`} />
      </div>
    );
  }
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-border bg-card p-4">
          <dt className="text-xs font-semibold text-muted-foreground">Lookups</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">{total.toLocaleString()}</dd>
          <dd className="text-xs text-muted-foreground">since {data.since}</dd>
        </div>
        {TILES.map((tile) => {
          const n = tile.outcomes.reduce((sum, o) => sum + data.totals[o], 0);
          return (
            <div key={tile.label} className="rounded-2xl border border-border bg-card p-4" title={tile.hint}>
              <dt className="text-xs font-semibold text-muted-foreground">{tile.label}</dt>
              <dd className="mt-1 text-2xl font-bold tabular-nums">{n.toLocaleString()}</dd>
              <dd className="text-xs text-muted-foreground">{share(n, total)} of lookups</dd>
            </div>
          );
        })}
      </dl>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-bold">Areas not found</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {notFound === 0
            ? "Every area typed was found."
            : `${data.notFoundHoodNames.toLocaleString()} of ${notFound.toLocaleString()} (${share(data.notFoundHoodNames, notFound)}) were the name of one of our Hoods. If that's a large share, suggesting Hood names as people type would help.`}
        </p>
        {data.notFound.length > 0 && (
          <PlaceTable
            rows={data.notFound}
            hoodColumn
            caption={data.notFound.length === 50 ? "The 50 most looked-up" : undefined}
          />
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-bold">Streets not found in a known area</h2>
        <p className="mt-1 text-sm text-muted-foreground">The area was found but not the street, so people placed their pin by hand. Many here means the map data is thin there.</p>
        {data.streetMissed.length > 0 ? (
          <PlaceTable rows={data.streetMissed} caption={data.streetMissed.length === 20 ? "The 20 most looked-up" : undefined} />
        ) : (
          <p className="mt-3 text-sm">None in this period.</p>
        )}
      </div>
    </>
  );
}

function PlaceTable({ rows, hoodColumn = false, caption }: { rows: { city: string; area: string; n: number; hood?: { id: string; name: string; city: string } | null }[]; hoodColumn?: boolean; caption?: string }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-sm">
        {caption && <caption className="pb-2 text-left text-xs text-muted-foreground">{caption}</caption>}
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-semibold">Area typed</th>
            <th className="py-2 pr-3 font-semibold">City/LGA</th>
            <th className="py-2 pr-3 text-right font-semibold">Lookups</th>
            {hoodColumn && <th className="py-2 font-semibold">A Hood&apos;s name?</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.city}|${r.area}`} className="border-b border-border/60 last:border-0">
              <td className="py-2 pr-3 font-medium">{r.area}</td>
              <td className="py-2 pr-3 text-muted-foreground">{r.city}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{r.n.toLocaleString()}</td>
              {hoodColumn && (
                <td className="py-2">
                  {r.hood ? (
                    <Link href={`/admin/hoods/${r.hood.id}`} className="font-semibold text-primary hover:underline">
                      Yes: {r.hood.name}
                      {r.hood.city.toLowerCase() !== r.city.trim().toLowerCase() ? ` (${r.hood.city})` : ""}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">No</span>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
