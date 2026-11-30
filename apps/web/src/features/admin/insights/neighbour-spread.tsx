"use client";

import Link from "next/link";
import { Skeleton } from "@myhoodora/ui/skeleton";
import { AdminProblem } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { getHoodSpread } from "@/lib/api/admin/platform";
import type { HoodSpread, PlaceSpread } from "@/lib/api/admin/types";
import { useAdminQuery } from "../use-admin-query";
import { Bars } from "./bars";

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "–");

/**
 * "Where our neighbours are" on the Insights page (contract §50): how many Hoods actually have
 * neighbours, and how neighbours spread across Hoods, cities and states. A snapshot, not 30 days.
 */
export function NeighbourSpread() {
  const spread = useAdminQuery(getHoodSpread, "insights-spread");
  return (
    <section aria-labelledby="spread-heading" className="space-y-4">
      <div>
        <h2 id="spread-heading" className="text-lg font-bold">
          Where our neighbours are
        </h2>
        <p className="text-sm text-muted-foreground">Right now: verified neighbours in open Hoods. Closed accounts and the app-store reviewers&apos; demo Hoods are left out.</p>
      </div>
      {spread.error && !spread.data ? (
        <AdminProblem error={spread.error} onRetry={spread.refetch} />
      ) : !spread.data ? (
        <div className="space-y-4">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : (
        <SpreadView data={spread.data} />
      )}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-bold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

/** The spread, loaded. */
export function SpreadView({ data }: { data: HoodSpread }) {
  const { hoods, neighbours, people } = data;
  const inOpen = neighbours.verified - neighbours.inClosedHoods;
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Open Hoods" value={hoods.open.toLocaleString()} />
        <Tile label="Hoods with neighbours" value={hoods.withNeighbours.toLocaleString()} note={`${pct(hoods.withNeighbours, hoods.open)} of Hoods`} />
        <Tile label={`Hoods with ${data.activatedAt}+ neighbours`} value={hoods.activated.toLocaleString()} note={`${pct(hoods.activated, hoods.open)} of Hoods`} />
        <Tile
          label="Verified neighbours"
          value={neighbours.verified.toLocaleString()}
          note={
            [
              neighbours.inClosedHoods && `${neighbours.inClosedHoods.toLocaleString()} in paused or archived Hoods`,
              neighbours.withoutHood && `${neighbours.withoutHood.toLocaleString()} with no Hood`,
            ]
              .filter(Boolean)
              .join(" · ") || `${pct(neighbours.verified, people.total)} of sign-ups`
          }
        />
        <Tile
          label="Neighbours per Hood"
          value={`${data.concentration.medianPerHood.toLocaleString()} median`}
          note={inOpen ? `The 5 biggest Hoods hold ${Math.round(data.concentration.top5Share * 100)}%` : undefined}
        />
        <Tile
          label="Not verified yet"
          value={(people.total - people.verified).toLocaleString()}
          note={people.pendingReview ? `${people.pendingReview.toLocaleString()} waiting for review` : "Signed up, not in a Hood"}
        />
      </dl>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Everyone signed up" action={<span className="text-sm font-semibold">{people.total.toLocaleString()} people</span>}>
          <Bars
            rows={[
              { label: "Verified", value: people.verified },
              { label: "Waiting for review", value: people.pendingReview },
              { label: "Check failed", value: people.failed },
              { label: "Never tried", value: people.neverTried },
              { label: "Rejected", value: people.rejected },
            ]}
          />
          <p className="mt-3 text-xs text-muted-foreground">Not closed. &ldquo;Check failed&rdquo;: they tried, but the address wasn&apos;t in a Hood they could join.</p>
        </Panel>
        <Panel title="Join requests waiting" action={<span className="text-sm font-semibold">{data.joinRequests.total.toLocaleString()} in all</span>}>
          {data.joinRequests.byHood.length ? (
            <Bars rows={data.joinRequests.byHood.map((h) => ({ label: `${h.name}, ${h.city}`, value: h.requests }))} />
          ) : (
            <p className="text-sm text-muted-foreground">No one is waiting to join a Hood.</p>
          )}
          {data.joinRequests.total > 0 && (
            <p className="mt-3 text-xs">
              <Link href="/admin/verification" className="font-semibold text-primary hover:underline">
                Review them in Verification
              </Link>
            </p>
          )}
        </Panel>
        <Panel title="Hoods by number of neighbours">
          <Bars rows={data.buckets.map((b) => ({ label: b.label, value: b.hoods }))} unit=" Hoods" />
        </Panel>
        <Panel title="Most neighbours">
          {data.topHoods.length ? (
            <Bars rows={data.topHoods.map((h) => ({ label: `${h.name}, ${h.city}`, value: h.neighbours }))} />
          ) : (
            <p className="text-sm text-muted-foreground">No Hood has neighbours yet.</p>
          )}
        </Panel>
        <Panel title="By state">
          <PlaceTable rows={data.byState.map((r) => ({ ...r, place: r.state }))} total={inOpen} placeLabel="State" />
        </Panel>
        <Panel title="By city/LGA">
          <PlaceTable rows={data.byCity.map((r) => ({ ...r, place: r.city, sub: r.state }))} total={inOpen} placeLabel="City/LGA" />
        </Panel>
      </div>

      <Panel title={`Hoods with no neighbours yet (${hoods.empty.toLocaleString()})`}>
        {data.emptyHoods.length ? (
          <>
            <ul className="flex flex-wrap gap-2">
              {data.emptyHoods.map((h) => (
                <li key={h.id}>
                  <Link href={`/admin/hoods/${h.id}`} className="inline-block rounded-full bg-muted px-3 py-1 text-sm font-medium hover:bg-primary/10 hover:text-primary">
                    {h.name} <span className="text-muted-foreground">· {h.city}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {hoods.empty > data.emptyHoods.length && <p className="mt-3 text-xs text-muted-foreground">And {(hoods.empty - data.emptyHoods.length).toLocaleString()} more.</p>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Every open Hood has at least one neighbour.</p>
        )}
      </Panel>
    </>
  );
}

function PlaceTable({ rows, total, placeLabel }: { rows: (PlaceSpread & { place: string; sub?: string })[]; total: number; placeLabel: string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No open Hoods yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-semibold">{placeLabel}</th>
            <th className="py-2 pr-3 text-right font-semibold">Hoods with neighbours</th>
            <th className="py-2 pr-3 text-right font-semibold">Neighbours</th>
            <th className="py-2 text-right font-semibold">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.place}|${r.sub ?? ""}`} className="border-b border-border/60 last:border-0">
              <td className="py-2 pr-3">
                <span className="font-medium">{r.place}</span>
                {r.sub && <span className="text-muted-foreground"> · {r.sub}</span>}
              </td>
              <td className="py-2 pr-3 text-right tabular-nums">
                {r.withNeighbours.toLocaleString()} of {r.hoods.toLocaleString()}
              </td>
              <td className="py-2 pr-3 text-right tabular-nums">{r.neighbours.toLocaleString()}</td>
              <td className="py-2 text-right tabular-nums text-muted-foreground">{pct(r.neighbours, total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
