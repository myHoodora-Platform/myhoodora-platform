"use client";

import { ANALYTICS_EVENTS, EVENT_LABELS, type AnalyticsEventName, type AudienceNote } from "@myhoodora/api-contract/analytics";
import { Skeleton } from "@myhoodora/ui/skeleton";
import { fieldInputClass } from "@/components/shared/field";

/** Pieces shared by the Admin → Analytics tabs. */
/** A cache key part for who the figures cover. */
export const keyOf = (s: { everyone: boolean; cohort?: string }) => `${s.everyone}:${s.cohort ?? ""}`;
export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];
export const label = (e: AnalyticsEventName) => EVENT_LABELS[e] ?? e;
export const PLATFORM_LABEL: Record<string, string> = { web: "Web", android: "Android", ios: "iPhone" };
/** Time in words: "4 sec", "2 min", "1 h 5 min". */
export const took = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} sec` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);
export const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");
/** Who the figures are about, in one line. */
export function Audience({ a }: { a: AudienceNote | undefined }) {
  if (!a) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {a.everyone
        ? "Counting everyone, including staff, the Hood Team, test accounts and demo Hoods."
        : `Neighbours only. Left out: the Hood Team, ${a.left.staff} staff, ${a.left.test} test and ${a.left.demo} demo-Hood accounts.`}
    </p>
  );
}

export function Loading() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}

export function Select<T extends string>({ id, label: text, value, options, onChange }: { id: string; label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">
        {text}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className={fieldInputClass}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export const EVENT_OPTIONS = ANALYTICS_EVENTS.map((e) => ({ id: e, label: label(e) }));
export const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;

/** A bar per row under its name and numbers, so long names fit on a phone. */
export function ListBars({ rows }: { rows: { label: string; value: number; note: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="text-sm">
          <div className="mb-1 flex flex-wrap justify-between gap-x-3">
            <span className="min-w-0">{r.label}</span>
            <span className="text-muted-foreground tabular-nums">{r.note}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-[#00897b] dark:bg-[#00a08c]" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
