"use client";

import { useState } from "react";
import type { EngagementInsights } from "@myhoodora/api-contract/activity";
import { Skeleton } from "@myhoodora/ui/skeleton";
import { cn } from "@myhoodora/ui/utils";
import { AdminProblem } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { getEngagementInsights } from "@/lib/api/admin/platform";
import { useAdminQuery } from "../use-admin-query";
import { Bars } from "./bars";

const PERIODS = [7, 30, 90] as const;
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");
const dayLabel = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;

/** Chart colours checked for colour-blind separation and contrast, light and dark. */
const ONE = "bg-[#00897b] dark:bg-[#00a08c]";
const TWO = "bg-[#c2570c] dark:bg-[#d97333]";

/** What a push was about: its campaign or sender if it had one, else its kind or type. */
const PUSH_TYPES: Record<string, string> = {
  broadcast: "Broadcasts",
  achievement: "Badges earned",
  prompt: "Feedback questions",
  alert: "Safety alerts",
  comment: "Comments and replies",
  reaction: "Reactions",
  message: "Messages",
  event: "Events",
  event_reminder: "Event reminders",
  event_reminder_final: "Event reminders (last call)",
  event_followup: "After an event",
  event_taken_down: "Event taken down",
  streak_reminder: "Streak reminders",
  away_nudge: "While you were away",
  group: "Groups",
  verification: "Verification",
  moderation: "Moderation",
  system: "Other notices",
};
const pushLabel = (type: string) => PUSH_TYPES[type] ?? type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const METHODS: [keyof EngagementInsights["verifiedBy"], string][] = [
  ["gps", "GPS at home"],
  ["street", "Typed street"],
  ["pin", "Pin on the map"],
  ["area", "Area's middle"],
  ["saved", "Saved point"],
  ["unknown", "Not recorded"],
];

/**
 * "Are people coming back?" (contract §51): who opens myHoodora, who joins in, whether the Hood Team's
 * prompts get answers, and what happens to pushes and emails. Our own people are left out unless asked.
 */
export function EngagementPanels() {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const [everyone, setEveryone] = useState(false);
  const view = useAdminQuery((u) => getEngagementInsights(u, days, everyone), `insights-engagement:${days}:${everyone}`);
  const d = view.data;

  return (
    <section aria-labelledby="activity-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id="activity-heading" className="text-lg font-bold">
            Are people coming back?
          </h2>
          <p className="text-sm text-muted-foreground">
            {everyone
              ? "Counting everyone, including staff, the Hood Team, test accounts and demo Hoods."
              : d
                ? `Neighbours only. Left out: the Hood Team, ${d.leftOut.staff} staff, ${d.leftOut.test} test and ${d.leftOut.demo} demo accounts.`
                : "Neighbours only: our own accounts are left out."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Period" className="flex rounded-full border border-border bg-card p-0.5">
            {PERIODS.map((p) => (
              <button key={p} type="button" aria-pressed={days === p} onClick={() => setDays(p)} className={cn("rounded-full px-3 py-1.5 text-xs font-semibold", days === p ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                {p} days
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} className="size-4 accent-primary" />
            Include our accounts
          </label>
        </div>
      </div>

      {view.error && !d ? (
        <AdminProblem error={view.error} onRetry={view.refetch} />
      ) : !d ? (
        <div className="space-y-4">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : (
        <EngagementView d={d} />
      )}
    </section>
  );
}

export function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-bold">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

export function EngagementView({ d }: { d: EngagementInsights }) {
  const change = d.active.last7 - d.active.previous7;
  const since = d.trackedSince ? dayLabel(d.trackedSince) : null;
  const neighbourPosts = d.daily.reduce((n, r) => n + r.neighbourPosts, 0);
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Opened today" value={d.active.today.toLocaleString()} note={`${d.active.yesterday.toLocaleString()} yesterday`} />
        <Tile label="Opened in 7 days" value={d.active.last7.toLocaleString()} note={d.active.previous7 ? `${change >= 0 ? "+" : "−"}${Math.abs(change)} on the week before` : "No earlier week to compare"} />
        <Tile label="Opened in 30 days" value={d.active.last30.toLocaleString()} />
        <Tile label="Hood Team posts answered" value={pct(d.team.answered, d.team.posts)} note={`${d.team.answered} of ${d.team.posts} in ${d.days} days`} />
      </dl>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="People who opened myHoodora, per day">
          <DayColumns rows={d.daily.map((r) => ({ day: r.day, parts: r.active === null ? null : [r.active] }))} names={["Opened it"]} extra={(day) => {
            const r = d.daily.find((x) => x.day === day);
            return r?.platforms ? `Android ${r.platforms.android} · iPhone ${r.platforms.ios} · Web ${r.platforms.web} · took part ${r.tookPart}` : "Not counted yet";
          }} />
          <p className="mt-3 text-xs text-muted-foreground">{since ? `Counted since ${since}. Earlier days are blank: nobody was counting, and we don't guess.` : "Counting starts with the first visit after this update."}</p>
        </Panel>
        <Panel title="Posts per day" action={<span className="text-xs text-muted-foreground">{neighbourPosts} by neighbours · {d.team.posts} by the Hood Team</span>}>
          <DayColumns rows={d.daily.map((r) => ({ day: r.day, parts: [r.neighbourPosts, r.teamPosts] }))} names={["Neighbours", "Hood Team"]} />
        </Panel>

        <Panel title="Do new neighbours come back?" className="min-w-0">
          <Retention cohorts={d.retention} />
        </Panel>
        <Panel title={`Pushes sent in ${d.days} days`}>
          <Funnel
            steps={[
              ["Phones we sent to", d.push.devices],
              ["Reached Google or Apple", d.push.handedOver],
              ["Tapped", d.push.opened],
            ]}
          />
          {d.push.byType.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Kind</th>
                    <th className="py-2 pr-3 text-right font-medium">Phones</th>
                    <th className="py-2 pr-3 text-right font-medium">Tapped</th>
                    <th className="py-2 text-right font-medium">Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {d.push.byType.map((p) => (
                    <tr key={p.type}>
                      <td className="py-2 pr-3">{pushLabel(p.type)}</td>
                      <td className="py-2 pr-3 text-right">{p.devices.toLocaleString()}</td>
                      <td className="py-2 pr-3 text-right">{p.opened.toLocaleString()}</td>
                      <td className="py-2 text-right">{pct(p.opened, p.devices)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Only apps that have this update report taps, so real taps are higher until everyone has it.</p>
        </Panel>
        <Panel title="News by email">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {(
              [
                ["Said yes", d.email.subscribed],
                ["Sent", d.email.sent],
                ["Delivered", d.email.delivered],
                ["Bounced or spam", d.email.bounced + d.email.complained],
              ] as const
            ).map(([label, n]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-2xl font-bold">{n.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">{people(d.email.couldSubscribe)} could say yes: they have a confirmed email address. We only write to the ones who did.</p>
        </Panel>
        <Panel title="How addresses were verified">
          <Bars rows={METHODS.filter(([k]) => k !== "unknown" || d.verifiedBy.unknown > 0).map(([k, label]) => ({ label, value: d.verifiedBy[k] ?? 0 }))} />
        </Panel>
      </div>
    </>
  );
}

/** Columns per day, one or two series stacked, with a tooltip on hover or focus and a table underneath. */
export function DayColumns({ rows, names, extra }: { rows: { day: string; parts: number[] | null }[]; names: string[]; extra?: (day: string) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(4, ...rows.map((r) => r.parts?.reduce((a, b) => a + b, 0) ?? 0));
  const shown = at === null ? null : rows[at];
  return (
    <div>
      {names.length > 1 && (
        <ul className="mb-3 flex gap-4 text-xs">
          {names.map((n, i) => (
            <li key={n} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-sm", i ? TWO : ONE)} aria-hidden /> {n}
            </li>
          ))}
        </ul>
      )}
      <div className="relative flex gap-2">
        <div className="flex h-36 w-7 shrink-0 flex-col justify-between text-right text-[10px] text-muted-foreground" aria-hidden>
          <span>{top}</span>
          <span>0</span>
        </div>
        <div className="relative flex h-36 min-w-0 flex-1 items-stretch border-t border-b border-border" onMouseLeave={() => setAt(null)}>
          {rows.map((r, i) => (
            <div
              key={r.day}
              className={cn("flex min-w-0 flex-1 flex-col items-center justify-end gap-0.5 px-px", at === i && "bg-muted")}
              onMouseEnter={() => setAt(i)}
              onClick={() => setAt(i)}
            >
              {r.parts === null ? (
                <span className="h-px w-full max-w-6 bg-border" />
              ) : (
                r.parts
                  .map((n, s) => ({ n, s }))
                  .reverse()
                  .filter(({ n }) => n > 0)
                  .map(({ n, s }, pos) => <span key={s} className={cn("w-full max-w-6", s ? TWO : ONE, pos === 0 && "rounded-t")} style={{ height: `${(n / top) * 100}%` }} />)
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between pl-9 text-[10px] text-muted-foreground" aria-hidden>
        <span>{dayLabel(rows[0]!.day)}</span>
        <span>{dayLabel(rows.at(-1)!.day)}</span>
      </div>
      <p className="mt-2 min-h-10 rounded-lg bg-muted/60 px-3 py-2 text-xs" aria-live="off">
        {shown ? (
          <>
            <span className="font-semibold">{dayLabel(shown.day)}</span>
            {shown.parts ? ` · ${names.map((n, i) => `${n} ${shown.parts![i]}`).join(" · ")}` : ""}
            {extra && ` · ${extra(shown.day)}`}
          </>
        ) : (
          <span className="text-muted-foreground">Point at a day, or tap it, for its numbers.</span>
        )}
      </p>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer font-semibold text-primary">Show as a table</summary>
        <div className="mt-2 max-h-56 overflow-y-auto">
          <table className="w-full tabular-nums">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Day</th>
                {names.map((n) => (
                  <th key={n} className="py-1 pr-3 text-right font-medium">
                    {n}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.day} className="border-t border-border">
                  <td className="py-1 pr-3">{dayLabel(r.day)}</td>
                  {names.map((n, i) => (
                    <td key={n} className="py-1 pr-3 text-right">
                      {r.parts?.[i] ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function Funnel({ steps }: { steps: [string, number][] }) {
  const of = steps[0]![1];
  return (
    <ul className="space-y-2.5">
      {steps.map(([label, n], i) => (
        <li key={label} className="text-sm">
          <div className="mb-1 flex justify-between gap-3">
            <span>{label}</span>
            <span className="text-muted-foreground tabular-nums">
              {n.toLocaleString()}
              {i > 0 && ` (${pct(n, of)})`}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", ONE)} style={{ width: `${of ? (n / of) * 100 : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Retention({ cohorts }: { cohorts: EngagementInsights["retention"] }) {
  const weeks = Math.max(0, ...cohorts.map((c) => c.returned.length));
  if (!cohorts.some((c) => c.returned.some((n) => n !== null)))
    return <p className="text-sm text-muted-foreground">This fills in a week after counting begins: of the neighbours who joined in a week, how many opened myHoodora again in the weeks after.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-sm tabular-nums">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1 pr-2 text-left font-medium">Joined in week of</th>
            <th className="px-2 text-right font-medium">People</th>
            {Array.from({ length: weeks }, (_, i) => (
              <th key={i} className="px-2 font-medium whitespace-nowrap">
                +{i + 1} wk
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((c) => (
            <tr key={c.week}>
              <td className="py-1 pr-2 whitespace-nowrap">{dayLabel(c.week)}</td>
              <td className="px-2 text-right">{c.joined}</td>
              {Array.from({ length: weeks }, (_, i) => {
                const n = c.returned[i] ?? null;
                const share = n === null || !c.joined ? 0 : n / c.joined;
                return (
                  <td key={i} className="rounded px-2 py-1 text-center" title={n === null ? "Not over yet, or before counting began" : `${n} of ${c.joined} came back`} style={n === null ? undefined : { backgroundColor: `color-mix(in srgb, var(--primary) ${Math.round(share * 45)}%, transparent)` }}>
                    {n === null ? <span className="text-muted-foreground">·</span> : c.joined ? pct(n, c.joined) : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
