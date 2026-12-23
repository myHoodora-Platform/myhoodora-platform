"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Pause, Play, Trash2 } from "lucide-react";
import type { AnalyticsBreakdown, AnalyticsChart, AnalyticsCohort, AnalyticsEventName, AnalyticsTimeline, CohortRules } from "@myhoodora/api-contract/analytics";
import type { FlagResults } from "@myhoodora/api-contract/flags";
import { cn } from "@myhoodora/ui/utils";
import { AdminProblem } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { fieldInputClass } from "@/components/shared/field";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api/client";
import {
  createCohort,
  deleteChart,
  deleteCohort,
  getAnalyticsFunnel,
  getAnalyticsRetention,
  getAnalyticsTaps,
  getAnalyticsTrend,
  listCharts,
  listCohortHoods,
  listCohorts,
  moveChart,
  previewCohort,
  saveChart,
  type Scope,
} from "@/lib/api/admin/analytics";
import { deleteFlag, getFlagResults, listFlags, saveFlag, type FlagInput } from "@/lib/api/admin/flags";
import { useAdminSession } from "../session";
import { useAdminQuery } from "../use-admin-query";
import { DayColumns, Funnel, Retention } from "../insights/engagement-panels";
import { Audience, EVENT_OPTIONS, Empty, ListBars, Loading, PLATFORM_LABEL, Select, keyOf, label, people, took, type Period } from "./analytics-parts";

const button = "h-10 rounded-full border border-border px-4 text-sm font-semibold hover:bg-muted disabled:opacity-50";
const primary = "h-10 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const iconButton = "grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted disabled:opacity-40";
const PLATFORMS = ["web", "android", "ios"] as const;
const dateOnly = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" }).format(new Date(iso));
const dayWord = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/** A save or delete that didn't work, in words, where it happened. */
function Failed({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-sm font-semibold text-destructive">
      {errorMessage(error, "That didn't work. Please try again.")}
    </p>
  );
}

/* ---------------------------------------------------------------- Group picker */

/** "Who": all neighbours, or one saved group. Sits beside the period on every figure tab. */
export function GroupPicker({ value, onChange, version }: { value?: string; onChange: (id?: string) => void; version: number }) {
  const view = useAdminQuery((u) => listCohorts(u), `analytics-cohorts:${version}`);
  const groups = view.data ?? [];
  // A deleted group can't stay picked.
  useEffect(() => {
    if (value && view.data && !view.data.some((g) => g.id === value)) onChange(undefined);
  }, [value, view.data, onChange]);
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="sr-only sm:not-sr-only">Who</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} className={cn(fieldInputClass, "h-9 w-auto max-w-52 py-1")} aria-label="Group">
        <option value="">All neighbours</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/* ---------------------------------------------------------------- Groups */

type Hood = { id: string; name: string; city: string | null };

/** A group's rules in one plain sentence. */
export function describeRules(r: CohortRules, hoods: Hood[] = []): string {
  const parts: string[] = [];
  if (r.joinedFrom && r.joinedTo) parts.push(`joined ${dateOnly(r.joinedFrom)} to ${dateOnly(r.joinedTo)}`);
  else if (r.joinedFrom) parts.push(`joined from ${dateOnly(r.joinedFrom)}`);
  else if (r.joinedTo) parts.push(`joined by ${dateOnly(r.joinedTo)}`);
  if (r.hoodIds?.length) parts.push(`in ${r.hoodIds.map((id) => hoods.find((h) => h.id === id)?.name ?? "a Hood").join(" or ")}`);
  if (r.verified !== undefined) parts.push(r.verified ? "verified" : "not yet verified");
  if (r.platforms?.length) parts.push(`used ${r.platforms.map((p) => PLATFORM_LABEL[p] ?? p).join(" or ")} in the last 30 days`);
  if (r.did) parts.push(`${label(r.did.event).toLowerCase()} ${r.did.min && r.did.min > 1 ? `at least ${r.did.min} times` : ""} in the last ${dayWord(r.did.days)}`.replace("  ", " "));
  if (r.didNot) parts.push(`not ${label(r.didNot.event).toLowerCase()} in the last ${dayWord(r.didNot.days)}`);
  if (r.answer) parts.push(r.answer === "granted" ? "said yes to “Help improve myHoodora”" : "said no to “Help improve myHoodora”");
  return parts.length ? `Neighbours who ${parts.join(", ")}.` : "Every neighbour.";
}

const EMPTY_RULES: CohortRules = {};

export function GroupsTab({ onUse, onChanged, version }: { onUse: (id: string) => void; onChanged: () => void; version: number }) {
  const { user } = useAuth();
  const list = useAdminQuery((u) => listCohorts(u), `analytics-cohorts:${version}`);
  const hoods = useAdminQuery((u) => listCohortHoods(u), "analytics-cohort-hoods");
  const [name, setName] = useState("");
  const [rules, setRules] = useState<CohortRules>(EMPTY_RULES);
  const [size, setSize] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sure, setSure] = useState<string | null>(null);
  const set = (next: Partial<CohortRules>) => setRules((r) => clean({ ...r, ...next }));

  // Live size: ask again 400 ms after the last change.
  useEffect(() => {
    if (!user) return;
    let gone = false;
    setSize(null);
    const t = setTimeout(() => {
      previewCohort(user, rules).then(
        (r) => !gone && setSize(r.size),
        () => !gone && setSize(null),
      );
    }, 400);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [user, rules]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!user || name.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await createCohort(user, name.trim(), rules);
      setName("");
      setRules(EMPTY_RULES);
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!user) return;
    setSure(null);
    try {
      await deleteCohort(user, id);
      onChanged();
    } catch (err) {
      setError(err);
    }
  }

  const hoodList = hoods.data ?? [];
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Panel title="Saved groups" className="min-w-0">
        {list.error && !list.data ? (
          <AdminProblem error={list.error} onRetry={list.refetch} />
        ) : !list.data ? (
          <Loading />
        ) : list.data.length ? (
          <ul className="divide-y divide-border">
            {list.data.map((g: AnalyticsCohort) => (
              <li key={g.id} className="space-y-2 py-3">
                <div>
                  <p className="font-semibold">{g.name}</p>
                  <p className="text-sm text-muted-foreground">{describeRules(g.rules, hoodList)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => onUse(g.id)} className={cn(button, "h-9")}>
                    See figures for this group
                  </button>
                  {sure === g.id ? (
                    <button type="button" onClick={() => void remove(g.id)} className="h-9 rounded-full bg-destructive px-4 text-sm font-semibold text-white">
                      Yes, delete
                    </button>
                  ) : (
                    <button type="button" onClick={() => setSure(g.id)} className="h-9 rounded-full px-3 text-sm font-semibold text-muted-foreground hover:bg-muted">
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No groups yet. Make one on the right, for example everyone who joined in December.</Empty>
        )}
      </Panel>

      <form onSubmit={save} className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4">
        <h2 className="font-semibold">New group</h2>
        <Field id="group-name" label="Name">
          <input id="group-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="For example: Joined in December" className={fieldInputClass} autoComplete="off" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="group-from" label="Joined from">
            <input id="group-from" type="date" value={rules.joinedFrom ?? ""} onChange={(e) => set({ joinedFrom: e.target.value || undefined })} className={fieldInputClass} />
          </Field>
          <Field id="group-to" label="Joined up to">
            <input id="group-to" type="date" value={rules.joinedTo ?? ""} onChange={(e) => set({ joinedTo: e.target.value || undefined })} className={fieldInputClass} />
          </Field>
        </div>
        <Field id="group-hood" label="Hood">
          <select
            id="group-hood"
            value=""
            onChange={(e) => e.target.value && set({ hoodIds: [...(rules.hoodIds ?? []), e.target.value] })}
            className={fieldInputClass}
          >
            <option value="">{rules.hoodIds?.length ? "Add another Hood" : "Any Hood"}</option>
            {hoodList
              .filter((h) => !rules.hoodIds?.includes(h.id))
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.city ? `${h.name}, ${h.city}` : h.name}
                </option>
              ))}
          </select>
          {!!rules.hoodIds?.length && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {rules.hoodIds.map((id) => (
                <button key={id} type="button" onClick={() => set({ hoodIds: rules.hoodIds!.filter((x) => x !== id) })} className="rounded-full bg-muted px-3 py-1 text-xs font-semibold" aria-label={`Remove ${hoodList.find((h) => h.id === id)?.name ?? "Hood"}`}>
                  {hoodList.find((h) => h.id === id)?.name ?? "Hood"} ×
                </button>
              ))}
            </div>
          )}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            id="group-verified"
            label="Verified"
            value={rules.verified === undefined ? "any" : rules.verified ? "yes" : "no"}
            options={[
              { id: "any", label: "Either" },
              { id: "yes", label: "Verified" },
              { id: "no", label: "Not yet verified" },
            ]}
            onChange={(v) => set({ verified: v === "any" ? undefined : v === "yes" })}
          />
          <Select
            id="group-answer"
            label="“Help improve myHoodora”"
            value={rules.answer ?? "any"}
            options={[
              { id: "any", label: "Any answer" },
              { id: "granted", label: "Said yes" },
              { id: "denied", label: "Said no" },
            ]}
            onChange={(v) => set({ answer: v === "any" ? undefined : (v as "granted" | "denied") })}
          />
        </div>
        <fieldset className="space-y-1">
          <legend className="text-xs font-semibold text-muted-foreground">Used in the last 30 days</legend>
          <div className="flex flex-wrap gap-3">
            {PLATFORMS.map((p) => (
              <label key={p} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={!!rules.platforms?.includes(p)}
                  onChange={(e) => set({ platforms: e.target.checked ? [...(rules.platforms ?? []), p] : rules.platforms?.filter((x) => x !== p) })}
                />
                {PLATFORM_LABEL[p]}
              </label>
            ))}
          </div>
        </fieldset>
        <ActionRule
          id="group-did"
          title="Did something"
          value={rules.did}
          withMin
          onChange={(did) => set({ did })}
        />
        <ActionRule id="group-didnot" title="Didn't do something" value={rules.didNot} onChange={(didNot) => set({ didNot })} />

        <div className="rounded-xl bg-muted/60 p-3 text-sm" aria-live="polite">
          <p className="font-semibold">{size === null ? "Counting…" : people(size)}</p>
          <p className="text-muted-foreground">{describeRules(rules, hoodList)}</p>
        </div>
        {error ? <Failed error={error} /> : null}
        <button type="submit" disabled={busy || name.trim().length < 2} className={primary}>
          {busy ? "Saving…" : "Save group"}
        </button>
        <p className="text-xs text-muted-foreground">Groups update themselves: someone who joins or starts doing the thing comes into the group. Saving and deleting are kept in the audit log.</p>
      </form>
    </div>
  );
}

/** Drops empty rules, so "Any" really means no rule. */
function clean(r: CohortRules): CohortRules {
  const out: CohortRules = {};
  for (const [k, v] of Object.entries(r)) {
    if (v === undefined || (Array.isArray(v) && !v.length)) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

function Field({ id, label: text, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">
        {text}
      </label>
      {children}
    </div>
  );
}

function ActionRule<T extends { event: AnalyticsEventName; days: number; min?: number }>({
  id,
  title,
  value,
  withMin,
  onChange,
}: {
  id: string;
  title: string;
  value: T | undefined;
  withMin?: boolean;
  onChange: (v: T | undefined) => void;
}) {
  return (
    <fieldset className={cn("space-y-2", value && "rounded-xl border border-border p-3")}>
      <legend className={cn("text-sm", value && "px-1 text-xs font-semibold text-muted-foreground")}>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" checked={!!value} onChange={(e) => onChange(e.target.checked ? ({ event: "post_created", days: 30, ...(withMin && { min: 1 }) } as T) : undefined)} />
          {title}
        </label>
      </legend>
      {value && (
        <div className={cn("grid gap-2", withMin ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          <Select id={`${id}-event`} label="What" value={value.event} options={EVENT_OPTIONS} onChange={(event) => onChange({ ...value, event })} />
          <Select id={`${id}-days`} label="In the last" value={String(value.days)} options={[7, 14, 30, 90].map((n) => ({ id: String(n), label: dayWord(n) }))} onChange={(d) => onChange({ ...value, days: Number(d) })} />
          {withMin && (
            <Select id={`${id}-min`} label="At least" value={String(value.min ?? 1)} options={[1, 2, 3, 5, 10].map((n) => ({ id: String(n), label: n === 1 ? "once" : `${n} times` }))} onChange={(m) => onChange({ ...value, min: Number(m) })} />
          )}
        </div>
      )}
    </fieldset>
  );
}

/* ---------------------------------------------------------------- Board */

type ChartDraft = Pick<AnalyticsChart, "kind" | "params">;

/** "Save to board" for the chart on screen, with its settings. */
export function SaveToBoard({ draft, title, onSaved }: { draft: ChartDraft; title: string; onSaved?: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(title);
  const [state, setState] = useState<"idle" | "busy" | "saved">("idle");
  const [error, setError] = useState<unknown>(null);
  const draftKey = `${draft.kind}:${JSON.stringify(draft.params)}`;
  useEffect(() => setState("idle"), [draftKey]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!user || name.trim().length < 2) return;
    setState("busy");
    setError(null);
    try {
      await saveChart(user, { title: name.trim(), ...draft });
      setState("saved");
      setOpen(false);
      onSaved?.();
    } catch (err) {
      setError(err);
      setState("idle");
    }
  }

  if (state === "saved") return <span className="text-xs font-semibold text-primary">Saved to the board</span>;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          setName(title);
          setOpen(true);
        }}
        className="h-8 rounded-full border border-border px-3 text-xs font-semibold hover:bg-muted"
      >
        Save to board
      </button>
    );
  return (
    <form onSubmit={save} className="flex w-full flex-wrap items-center gap-2">
      <label htmlFor="board-title" className="sr-only">
        Chart title
      </label>
      <input id="board-title" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={cn(fieldInputClass, "h-9 min-w-0 flex-1")} autoFocus />
      <button type="submit" disabled={state === "busy" || name.trim().length < 2} className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50">
        Save
      </button>
      <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-full px-3 text-xs font-semibold text-muted-foreground hover:bg-muted">
        Cancel
      </button>
      {error ? <p className="w-full text-xs text-destructive">Couldn&apos;t save. Try again.</p> : null}
    </form>
  );
}

const KIND_WORD: Record<AnalyticsChart["kind"], string> = { trend: "Trend", funnel: "Funnel", retention: "Retention" };
const SPLIT_WORD: Record<AnalyticsBreakdown, string> = { none: "", platform: "by platform", hood: "by Hood", appVersion: "by app version", category: "by post category" };

export function BoardTab({ version }: { version: number }) {
  const { user } = useAuth();
  const list = useAdminQuery((u) => listCharts(u), `analytics-charts:${version}`);
  const groups = useAdminQuery((u) => listCohorts(u), `analytics-cohorts:${version}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);

  async function act(id: string, fn: () => Promise<AnalyticsChart[] | void>) {
    if (!user) return;
    setBusy(id);
    try {
      const next = await fn();
      if (next) list.setData(next);
      else await list.refetch();
    } finally {
      setBusy(null);
      setSure(null);
    }
  }

  if (list.error && !list.data) return <AdminProblem error={list.error} onRetry={list.refetch} />;
  if (!list.data) return <Loading />;
  if (!list.data.length) return <Empty>The board is empty. On Trends, Funnels or Retention, set up a chart and press “Save to board”. Everyone on the team sees the same board.</Empty>;
  const charts = list.data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">The team&apos;s board: charts saved with their settings, worked out fresh each time you open it.</p>
      <div className="grid gap-6 xl:grid-cols-2">
        {charts.map((c, i) => {
          const group = c.params.cohort ? groups.data?.find((g) => g.id === c.params.cohort) : undefined;
          const meta = [
            KIND_WORD[c.kind],
            c.kind === "retention" ? `${c.params.weeks ?? 8} weeks` : `${c.params.days ?? 30} days`,
            c.kind === "trend" && c.params.breakdown && c.params.breakdown !== "none" ? SPLIT_WORD[c.params.breakdown] : null,
            c.params.cohort ? (group ? group.name : "a deleted group, so everyone") : null,
            c.params.everyone ? "with our accounts" : null,
            `saved by ${c.createdByName}`,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <Panel
              key={c.id}
              title={c.title}
              className="min-w-0"
              action={
                <div className="flex items-center">
                  <button type="button" className={iconButton} disabled={i === 0 || busy === c.id} onClick={() => void act(c.id, () => moveChart(user!, c.id, "up"))} aria-label={`Move ${c.title} up`}>
                    <ArrowUp className="size-4" />
                  </button>
                  <button type="button" className={iconButton} disabled={i === charts.length - 1 || busy === c.id} onClick={() => void act(c.id, () => moveChart(user!, c.id, "down"))} aria-label={`Move ${c.title} down`}>
                    <ArrowDown className="size-4" />
                  </button>
                  {sure === c.id ? (
                    <button type="button" className="ml-1 h-8 rounded-full bg-destructive px-3 text-xs font-semibold text-white" onClick={() => void act(c.id, () => deleteChart(user!, c.id))}>
                      Remove
                    </button>
                  ) : (
                    <button type="button" className={iconButton} onClick={() => setSure(c.id)} aria-label={`Take ${c.title} off the board`}>
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              }
            >
              <p className="mb-3 text-xs text-muted-foreground">{meta}</p>
              <BoardChart chart={c} cohortExists={!c.params.cohort || !!group || !groups.data} />
            </Panel>
          );
        })}
      </div>
    </div>
  );
}

function BoardChart({ chart, cohortExists }: { chart: AnalyticsChart; cohortExists: boolean }) {
  const p = chart.params;
  const scope: Scope = { everyone: !!p.everyone, ...(p.cohort && cohortExists && { cohort: p.cohort }) };
  const days = p.days ?? 30;
  const view = useAdminQuery<React.ReactNode>(async (u) => {
    if (chart.kind === "trend") {
      const d = await getAnalyticsTrend(u, p.event ?? "post_created", days, p.breakdown ?? "none", scope);
      return (
        <>
          <p className="mb-2 text-sm">
            <strong>{d.total.count.toLocaleString()}</strong> times by <strong>{people(d.total.people)}</strong>
          </p>
          <DayColumns rows={d.days.map((r) => ({ day: r.day, parts: [r.count] }))} names={["Times"]} extra={(day) => `${d.days.find((r) => r.day === day)?.people ?? 0} people`} />
          {p.breakdown && p.breakdown !== "none" && d.breakdown.length > 0 && (
            <div className="mt-4">
              <ListBars rows={d.breakdown.slice(0, 6).map((b) => ({ label: p.breakdown === "platform" ? (PLATFORM_LABEL[b.key] ?? b.label) : b.label, value: b.count, note: `${b.count.toLocaleString()} · ${people(b.people)}` }))} />
            </div>
          )}
        </>
      );
    }
    if (chart.kind === "funnel") {
      const d = await getAnalyticsFunnel(u, p.steps ?? ["signed_up", "verified"], days, p.within ?? 7, scope);
      return <Funnel steps={d.steps.map((s, i) => [`${i + 1}. ${label(s.event)}`, s.people])} />;
    }
    const d = await getAnalyticsRetention(u, p.event ?? "active", p.weeks ?? 8, scope);
    return d.cohorts.length ? <Retention cohorts={d.cohorts} /> : <Empty>Nobody joined in these weeks.</Empty>;
  }, `board-chart:${chart.id}:${keyOf(scope)}`);
  if (view.error && !view.data) return <AdminProblem error={view.error} onRetry={view.refetch} />;
  return view.data ? <>{view.data}</> : <Loading />;
}

/* ---------------------------------------------------------------- Taps */

const VIEW_WORD: Record<string, string> = { phone: "Phone", tablet: "Tablet", desktop: "Computer" };

/** Where people tap on a screen: a grid heat map (one hue, darker is more), the most tapped things, rage and dead taps. */
export function TapsTab({ days, scope }: { days: Period; scope: Scope }) {
  const [screen, setScreen] = useState<string | undefined>();
  const [viewSize, setViewSize] = useState<string | undefined>();
  const view = useAdminQuery((u) => getAnalyticsTaps(u, days, scope, screen, viewSize), `analytics-taps:${days}:${keyOf(scope)}:${screen ?? ""}:${viewSize ?? ""}`);
  const d = view.data;
  if (view.error && !d) return <AdminProblem error={view.error} onRetry={view.refetch} />;
  if (!d) return <Loading />;
  const f = d.focus;
  return (
    <div className="space-y-5">
      <Audience a={d.audience} />
      <p className="text-sm text-muted-foreground">
        Only from people who said yes to “Help improve myHoodora”. We keep where on the screen a tap landed and the button&apos;s own words, never what people typed, their posts or messages. <strong>Rage tap</strong>: three quick taps in the same spot. <strong>Dead tap</strong>: a tap on something that does nothing.
      </p>
      {d.deadEnds.length > 0 && (
        <Panel title="Dead ends: taps that did nothing" className="min-w-0">
          <p className="mb-3 text-sm text-muted-foreground">
            People tapped these, expecting something to happen, and nothing did. <strong>“Looks tappable”</strong> means it had a pointer, so it really looks like a button: make it work, or make it look plain. A photo or heading tapped a lot often means people want to open it. Web only: the app keeps where a tap landed, not what it hit.
          </p>
          <ul className="divide-y divide-border">
            {d.deadEnds.map((x) => (
              <li key={`${x.screen}:${x.target}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold">{x.target}</span>
                  <span className="text-muted-foreground"> on </span>
                  <button
                    type="button"
                    onClick={() => {
                      setScreen(x.screen);
                      setViewSize(undefined);
                    }}
                    className="break-all font-mono text-primary hover:underline"
                  >
                    {x.screen}
                  </button>
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {x.taps.toLocaleString()} taps · {people(x.people)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {!d.screens.length ? (
        <Empty>No taps yet in these {days} days.</Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Panel title="Screens by taps" className="min-w-0">
            <ul className="divide-y divide-border">
              {d.screens.slice(0, 20).map((s) => (
                <li key={s.screen}>
                  <button type="button" onClick={() => {
                      setScreen(s.screen);
                      setViewSize(undefined);
                    }} aria-pressed={f?.screen === s.screen} className={cn("w-full py-2 text-left text-sm hover:bg-muted/60", f?.screen === s.screen && "font-semibold text-primary")}>
                    <span className="block break-all font-mono">{s.screen}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {s.taps.toLocaleString()} taps
                      {s.rage > 0 && ` · ${s.rage} rage`}
                      {s.dead > 0 && ` · ${s.dead} dead`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          {f && (
            <div className="min-w-0 space-y-5">
              <Panel title={<span className="break-all font-mono">{f.screen}</span>} className="min-w-0">
                {f.views.length > 1 && (
                  <div role="group" aria-label="Screen size" className="mb-3 flex flex-wrap gap-1.5">
                    {f.views.map((v) => (
                      <button
                        key={v.view}
                        type="button"
                        aria-pressed={(viewSize ?? f.view) === v.view}
                        onClick={() => setViewSize(v.view)}
                        className={cn("rounded-full border px-3 py-1 text-xs font-semibold", (viewSize ?? f.view) === v.view ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted")}
                      >
                        {VIEW_WORD[v.view] ?? v.view} · {v.taps.toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}
                <HeatGrid grid={f.grid} view={f.view} />
              </Panel>
              <Panel title="Most tapped" className="min-w-0">
                {f.targets.length ? (
                  <ListBars
                    rows={f.targets.slice(0, 15).map((t) => ({
                      label: t.target,
                      value: t.taps,
                      note: [`${t.taps.toLocaleString()} taps`, people(t.people), t.rage ? `${t.rage} rage` : null, t.dead ? `${t.dead} dead` : null].filter(Boolean).join(" · "),
                    }))}
                  />
                ) : (
                  <Empty>Only positions on this screen (the app keeps no button names).</Empty>
                )}
              </Panel>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The page as a grid: `cols` across, rows of `rowPx` points down from the top. One hue, light to dark
 * (sequential); rage taps get a ring. Each cell says its count on hover and to screen readers.
 */
function HeatGrid({ grid, view }: { grid: { cols: number; rowPx: number; cells: { col: number; row: number; taps: number; rage: number }[] }; view: string | null }) {
  const rows = Math.max(1, ...grid.cells.map((c) => c.row + 1));
  const max = Math.max(1, ...grid.cells.map((c) => c.taps));
  const at = new Map(grid.cells.map((c) => [`${c.col}:${c.row}`, c]));
  const step = (n: number) => (n ? Math.min(4, Math.ceil((n / max) * 4)) : 0);
  const SHADE = ["bg-transparent", "bg-[#b2dfdb] dark:bg-[#0b4f47]", "bg-[#4db6ac] dark:bg-[#0f766b]", "bg-[#00897b] dark:bg-[#14a394]", "bg-[#00574b] dark:bg-[#5fd3c4]"];
  return (
    <figure className="space-y-2">
      <div
        className={cn("mx-auto grid gap-0.5 rounded-lg border border-border bg-muted/40 p-1", view === "desktop" ? "max-w-full" : view === "tablet" ? "max-w-md" : "max-w-xs")}
        style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` }}
        role="img"
        aria-label={`Where taps land: ${grid.cells.reduce((n, c) => n + c.taps, 0)} taps over ${rows} rows of the page`}
      >
        {Array.from({ length: rows * grid.cols }, (_, i) => {
          const col = i % grid.cols;
          const row = Math.floor(i / grid.cols);
          const c = at.get(`${col}:${row}`);
          return (
            <div
              key={i}
              title={c ? `${c.taps} taps${c.rage ? `, ${c.rage} rage` : ""} · ${row * grid.rowPx}–${(row + 1) * grid.rowPx} px down` : undefined}
              className={cn("aspect-square rounded-[3px]", SHADE[step(c?.taps ?? 0)], c?.rage && "ring-2 ring-inset ring-[#c62828] dark:ring-[#ef5350]")}
            />
          );
        })}
      </div>
      <figcaption className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          Fewer
          {SHADE.slice(1).map((s) => (
            <span key={s} className={cn("inline-block size-3 rounded-[3px]", s)} />
          ))}
          More
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-[3px] ring-2 ring-inset ring-[#c62828] dark:ring-[#ef5350]" />
          Rage taps
        </span>
        <span>Each row is {grid.rowPx} px of the page, top first</span>
      </figcaption>
    </figure>
  );
}

/* ---------------------------------------------------------------- Flags */

const BLANK: FlagInput = { key: "", description: "", on: false, rollout: 100, platforms: [], hoodIds: [], variants: [], windowDays: 7 };
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

export function FlagsTab() {
  const { can } = useAdminSession();
  const { user } = useAuth();
  const [version, setVersion] = useState(0);
  const list = useAdminQuery((u) => listFlags(u), `flags:${version}`);
  const groups = useAdminQuery((u) => listCohorts(u), "analytics-cohorts:flags");
  const [editing, setEditing] = useState<{ flag: FlagInput; isNew: boolean } | null>(null);
  const [results, setResults] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const canEdit = can("settings.manage");

  async function remove(key: string) {
    if (!user) return;
    setSure(null);
    try {
      await deleteFlag(user, key);
      if (results === key) setResults(null);
      setVersion((v) => v + 1);
    } catch (err) {
      setError(err);
    }
  }

  if (list.error && !list.data) return <AdminProblem error={list.error} onRetry={list.refetch} />;
  if (!list.data) return <Loading />;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Turn a new feature on for some neighbours first, or try two versions side by side. The same person always gets the same answer. A/B results leave out staff, test accounts and demo Hoods.
        {!canEdit && " Only the owner and admins can change flags."}
      </p>
      {canEdit && !editing && (
        <button type="button" className={primary} onClick={() => setEditing({ flag: BLANK, isNew: true })}>
          New flag
        </button>
      )}
      {editing && (
        <FlagForm
          initial={editing.flag}
          isNew={editing.isNew}
          groups={groups.data ?? []}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
      {error ? <Failed error={error} /> : null}
      {list.data.length ? (
        <ul className="grid gap-4 xl:grid-cols-2">
          {list.data.map((f) => {
            const test = f.variants.length >= 2;
            const group = f.cohort ? groups.data?.find((g) => g.id === f.cohort)?.name : null;
            return (
              <li key={f.key} className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-all font-mono font-semibold">{f.key}</p>
                    {f.description && <p className="text-sm text-muted-foreground">{f.description}</p>}
                  </div>
                  <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", f.on ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>{f.on ? "On" : "Off"}</span>
                </div>
                <p className="text-sm">
                  {[
                    f.on ? `${f.rollout}% of ${group ? `“${group}”` : "neighbours"}` : "Nobody",
                    f.platforms.length ? f.platforms.map((p) => PLATFORM_LABEL[p] ?? p).join(", ") : null,
                    f.hoodIds.length ? `${f.hoodIds.length} Hood${f.hoodIds.length > 1 ? "s" : ""}` : null,
                    test ? `A/B: ${f.variants.map((v) => `${v.key} ${v.weight}%`).join(" vs ")}` : null,
                    test && f.metric ? `goal: ${label(f.metric as AnalyticsEventName).toLowerCase()} within ${dayWord(f.windowDays)}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {f.updatedByName && <p className="text-xs text-muted-foreground">Changed by {f.updatedByName}{f.updatedAt ? ` on ${dateOnly(f.updatedAt)}` : ""}</p>}
                <div className="flex flex-wrap gap-2">
                  {test && (
                    <button type="button" className={cn(button, "h-9")} onClick={() => setResults(results === f.key ? null : f.key)} aria-expanded={results === f.key}>
                      {results === f.key ? "Hide results" : "Results"}
                    </button>
                  )}
                  {canEdit && (
                    <button type="button" className={cn(button, "h-9")} onClick={() => setEditing({ flag: { ...f, cohort: f.cohort ?? undefined, metric: f.metric ?? undefined }, isNew: false })}>
                      Change
                    </button>
                  )}
                  {canEdit &&
                    (sure === f.key ? (
                      <button type="button" onClick={() => void remove(f.key)} className="h-9 rounded-full bg-destructive px-4 text-sm font-semibold text-white">
                        Yes, delete
                      </button>
                    ) : (
                      <button type="button" onClick={() => setSure(f.key)} className="h-9 rounded-full px-3 text-sm font-semibold text-muted-foreground hover:bg-muted">
                        Delete
                      </button>
                    ))}
                </div>
                {results === f.key && <Results flagKey={f.key} />}
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>No flags yet.</Empty>
      )}
    </div>
  );
}

function Results({ flagKey }: { flagKey: string }) {
  const view = useAdminQuery((u) => getFlagResults(u, flagKey), `flag-results:${flagKey}`);
  const d: FlagResults | null = view.data;
  if (view.error && !d) return <AdminProblem error={view.error} onRetry={view.refetch} />;
  if (!d) return <Loading />;
  if (!d.metric) return <Empty>Set a goal on this flag to compare its versions.</Empty>;
  const control = d.versions[0];
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <p className="text-xs text-muted-foreground">
        Goal: {label(d.metric as AnalyticsEventName).toLowerCase()} within {dayWord(d.windowDays)} of first getting the flag{d.startedAt ? `, since ${dateOnly(d.startedAt)}` : ""}.
      </p>
      <div>
        <table className="w-full table-fixed text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="w-[40%] py-1 pr-2 font-semibold">Version</th>
              <th className="py-1 pr-2 text-right font-semibold">People</th>
              <th className="py-1 pr-2 text-right font-semibold">Did it</th>
              <th className="py-1 text-right font-semibold">Rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {d.versions.map((v, i) => (
              <tr key={v.key}>
                <td className="break-all py-1.5 pr-2 font-mono">
                  {v.key}
                  {i === 0 && <span className="block font-sans text-xs text-muted-foreground">control</span>}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{v.people.toLocaleString()}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{v.converted.toLocaleString()}</td>
                <td className="py-1.5 text-right tabular-nums">{pct(v.rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-1 text-sm">
        {d.versions.slice(1).map((v) =>
          v.vsControl ? (
            <li key={v.key}>
              <span className="font-mono">{v.key}</span>:{" "}
              {!v.vsControl.enough
                ? `not enough people yet (needs 30 in each version; ${control?.key ?? "control"} has ${control?.people ?? 0}, ${v.key} has ${v.people}).`
                : `${v.vsControl.lift >= 0 ? "+" : "−"}${Math.abs(Math.round(v.vsControl.lift * 1000) / 10)} points against ${control?.key}, ${Math.round((v.vsControl.confidence ?? 0) * 100)}% sure it's a real difference. ${verdict(v.key, control?.key ?? "control", v.vsControl.lift, v.vsControl.confidence ?? 0)}`}
            </li>
          ) : null,
        )}
      </ul>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">How to read this</summary>
        <div className="mt-2 space-y-2 text-muted-foreground">
          <p>An A/B test splits neighbours at random: some get the control (things as they are), others get the new version. Everything else is the same, so a difference in the goal comes from the change.</p>
          <p>
            <strong>Rate</strong>: of the people who got that version, the share who did the goal in time. <strong>Points</strong>: the new version&apos;s rate minus the control&apos;s (28% to 37% is +9 points).
          </p>
          <p>
            <strong>How sure</strong>: how unlikely the gap is to be luck. Wait for <strong>95%</strong> before deciding; below that, let more people in or wait longer. With fewer than 30 people per version there&apos;s too little to say.
          </p>
          <p>Then: if the new version wins, set its share to 100% or make it the normal app and delete the flag. If it loses or there&apos;s no difference, keep the control.</p>
        </div>
      </details>
    </div>
  );
}

/** What to do with a result, in one sentence. */
function verdict(version: string, control: string, lift: number, confidence: number): string {
  if (confidence < 0.95) return "Not settled yet: keep it running until 95%.";
  if (Math.abs(lift) < 0.005) return `No real difference: keep ${control}.`;
  return lift > 0 ? `${version} does better: roll it out to everyone.` : `${version} does worse: keep ${control}.`;
}

function FlagForm({ initial, isNew, groups, onCancel, onSaved }: { initial: FlagInput; isNew: boolean; groups: AnalyticsCohort[]; onCancel: () => void; onSaved: () => void }) {
  const { user } = useAuth();
  const [f, setF] = useState<FlagInput>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (next: Partial<FlagInput>) => setF((x) => ({ ...x, ...next }));
  const test = f.variants.length >= 2;
  const weights = f.variants.reduce((n, v) => n + v.weight, 0);
  const keyOk = /^[a-z0-9][a-z0-9_-]{1,39}$/.test(f.key);
  const ok = keyOk && (!test || weights === 100);
  const top = useRef<HTMLFormElement>(null);
  useEffect(() => top.current?.scrollIntoView({ block: "nearest" }), []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!user || !ok) return;
    setBusy(true);
    setError(null);
    try {
      await saveFlag(user, { ...f, description: f.description.trim(), ...(!test && { metric: undefined }) }, isNew);
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={top} onSubmit={save} className="space-y-4 rounded-2xl border border-border bg-card p-4 lg:max-w-2xl">
      <h2 className="font-semibold">{isNew ? "New flag" : `Change ${f.key}`}</h2>
      {isNew && (
        <Field id="flag-key" label="Key (lower case, used in the code)">
          <input id="flag-key" value={f.key} onChange={(e) => set({ key: e.target.value.toLowerCase() })} maxLength={40} placeholder="for-example: new-composer" className={cn(fieldInputClass, "font-mono")} autoComplete="off" />
          {f.key && !keyOk && <p className="text-xs text-destructive">2 to 40 letters, numbers, - or _.</p>}
        </Field>
      )}
      <Field id="flag-description" label="What it does">
        <input id="flag-description" value={f.description} onChange={(e) => set({ description: e.target.value })} maxLength={200} className={fieldInputClass} autoComplete="off" />
      </Field>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={f.on} onChange={(e) => set({ on: e.target.checked })} className="size-4 accent-primary" />
        On
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="flag-rollout" label={`Share of people: ${f.rollout}%`}>
          <input id="flag-rollout" type="range" min={0} max={100} step={5} value={f.rollout} onChange={(e) => set({ rollout: Number(e.target.value) })} className="w-full accent-primary" />
        </Field>
        <Select
          id="flag-group"
          label="Only this group"
          value={f.cohort ?? ""}
          options={[{ id: "", label: "Everyone" }, ...groups.map((g) => ({ id: g.id, label: g.name }))]}
          onChange={(v) => set({ cohort: v || undefined })}
        />
      </div>
      <fieldset className="space-y-1">
        <legend className="text-xs font-semibold text-muted-foreground">Only on (none ticked: everywhere)</legend>
        <div className="flex flex-wrap gap-3">
          {PLATFORMS.map((p) => (
            <label key={p} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={f.platforms.includes(p)} onChange={(e) => set({ platforms: e.target.checked ? [...f.platforms, p] : f.platforms.filter((x) => x !== p) })} />
              {PLATFORM_LABEL[p]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-xs font-semibold text-muted-foreground">A/B test</legend>
        {test ? (
          <>
            {f.variants.map((v, i) => (
              <div key={i} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Field id={`flag-v-${i}`} label={i === 0 ? "Version (control)" : "Version"}>
                    <input id={`flag-v-${i}`} value={v.key} onChange={(e) => set({ variants: f.variants.map((x, k) => (k === i ? { ...x, key: e.target.value.toLowerCase() } : x)) })} maxLength={30} className={cn(fieldInputClass, "font-mono")} />
                  </Field>
                </div>
                <div className="w-24">
                  <Field id={`flag-w-${i}`} label="Share %">
                    <input id={`flag-w-${i}`} type="number" min={0} max={100} value={v.weight} onChange={(e) => set({ variants: f.variants.map((x, k) => (k === i ? { ...x, weight: Number(e.target.value) } : x)) })} className={fieldInputClass} />
                  </Field>
                </div>
                {f.variants.length > 2 && (
                  <button type="button" className="h-10 px-2 text-xs font-semibold text-muted-foreground" onClick={() => set({ variants: f.variants.filter((_, k) => k !== i) })} aria-label={`Remove version ${v.key}`}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            {weights !== 100 && <p className="text-xs text-destructive">The shares add up to {weights}%; they need to make 100%.</p>}
            <div className="flex flex-wrap gap-2">
              {f.variants.length < 5 && (
                <button type="button" className={cn(button, "h-9")} onClick={() => set({ variants: [...f.variants, { key: `v${f.variants.length}`, weight: 0 }] })}>
                  Add a version
                </button>
              )}
              <button type="button" className="h-9 rounded-full px-3 text-sm font-semibold text-muted-foreground hover:bg-muted" onClick={() => set({ variants: [], metric: undefined })}>
                Not a test
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select id="flag-metric" label="Goal" value={f.metric ?? ""} options={[{ id: "", label: "Choose a goal" }, ...EVENT_OPTIONS]} onChange={(v) => set({ metric: v || undefined })} />
              <Select id="flag-window" label="Within" value={String(f.windowDays)} options={[1, 3, 7, 14, 30].map((n) => ({ id: String(n), label: dayWord(n) }))} onChange={(v) => set({ windowDays: Number(v) })} />
            </div>
          </>
        ) : (
          <button type="button" className={cn(button, "h-9")} onClick={() => set({ variants: [{ key: "control", weight: 50 }, { key: "new", weight: 50 }], metric: f.metric ?? "post_created" })}>
            Make it an A/B test
          </button>
        )}
      </fieldset>
      {error ? <Failed error={error} /> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !ok} className={primary}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className={button}>
          Cancel
        </button>
      </div>
      <p className="text-xs text-muted-foreground">Changes reach people within a minute and are kept in the audit log.</p>
    </form>
  );
}

/* ---------------------------------------------------------------- Journey replay */

type Event = AnalyticsTimeline["events"][number];

/**
 * One person's sessions as journeys: screen by screen with time on each and the taps in between,
 * and a Play button that steps through one. Only from sessions after they said yes.
 */
export function Journeys({ events }: { events: Event[] }) {
  const sessions = new Map<string, Event[]>();
  for (const e of events) {
    if (!e.session) continue;
    const list = sessions.get(e.session) ?? [];
    list.push(e);
    sessions.set(e.session, list);
  }
  // Oldest first; at the same moment the app opens before its first screen, and leaving comes last.
  const RANK: Record<string, number> = { app_open: 0, screen_view: 1, session_pause: 3 };
  const rank = (e: Event) => RANK[e.event] ?? 2;
  const all = [...sessions.entries()].map(([id, list]) => ({ id, steps: [...list].sort((a, b) => a.at.localeCompare(b.at) || rank(a) - rank(b)) })).filter((s) => s.steps.some((e) => e.event === "screen_view"));
  const [shown, setShown] = useState(5);
  if (!all.length) return <Empty>No journeys: they haven&apos;t said yes to “Help improve myHoodora”, or haven&apos;t opened the app since.</Empty>;
  return (
    <div className="space-y-3">
      {all.slice(0, shown).map((s) => (
        <Journey key={s.id} steps={s.steps} />
      ))}
      {all.length > shown && (
        <button type="button" onClick={() => setShown(shown + 5)} className="h-10 w-full rounded-full border border-border text-sm font-semibold hover:bg-muted">
          Show more journeys ({all.length - shown})
        </button>
      )}
    </div>
  );
}

const lagosTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(iso));

function Journey({ steps }: { steps: Event[] }) {
  const [at, setAt] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const play = () => {
    stop();
    setAt(0);
    timer.current = setInterval(() => {
      setAt((i) => {
        if (i === null || i >= steps.length - 1) {
          stop();
          return null;
        }
        return i + 1;
      });
    }, 700);
  };
  const playing = at !== null;
  const total = steps.reduce((n, e) => n + (e.ms ?? 0), 0);
  const screens = steps.filter((e) => e.event === "screen_view").length;
  const first = steps[0]!;
  return (
    <section className="rounded-xl border border-border p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-semibold">{lagosTime(first.at)}</span>
          <span className="text-muted-foreground">
            {" "}
            · {screens} screen{screens === 1 ? "" : "s"}
            {total ? ` · ${took(total)}` : ""}
            {first.platform ? ` · ${PLATFORM_LABEL[first.platform] ?? first.platform}` : ""}
          </span>
        </p>
        <button type="button" onClick={playing ? () => (stop(), setAt(null)) : play} className="flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold hover:bg-muted" aria-label={playing ? "Stop the replay" : "Play this journey"}>
          {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          {playing ? "Stop" : "Play"}
        </button>
      </div>
      <ol className="flex flex-wrap items-center gap-1.5" aria-live={playing ? "polite" : undefined}>
        {steps.map((e, i) => {
          const live = at === i;
          const done = at !== null && i < at;
          const word =
            e.event === "screen_view" ? e.screen ?? "screen" : e.event === "tap" ? `tap${e.target ? `: ${e.target}` : ""}` : e.event === "session_pause" ? "left" : e.event === "app_open" ? "opened" : label(e.event).toLowerCase();
          return (
            <li
              key={i}
              className={cn(
                "max-w-full rounded-full px-2.5 py-1 text-xs transition-colors",
                e.event === "screen_view" ? "bg-muted font-mono" : "border border-dashed border-border text-muted-foreground",
                e.rage && "border-solid border-[#c62828] text-[#c62828] dark:border-[#ef5350] dark:text-[#ef5350]",
                live && "bg-primary text-primary-foreground",
                done && "opacity-60",
              )}
              aria-current={live ? "step" : undefined}
            >
              <span className="break-all">{word}</span>
              {e.ms !== undefined && <span className="font-sans font-semibold"> · {took(e.ms)}</span>}
              {e.rage && " · rage"}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

