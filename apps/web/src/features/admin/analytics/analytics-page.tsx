"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";
import { ArrowRight, CircleAlert, Info, ThumbsUp } from "lucide-react";
import type { AnalyticsEventName, AnalyticsFinding, AnalyticsTimeline } from "@myhoodora/api-contract/analytics";
import { Skeleton } from "@myhoodora/ui/skeleton";
import { cn } from "@myhoodora/ui/utils";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminProblem } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { fieldInputClass } from "@/components/shared/field";
import { useAuth } from "@/context/AuthContext";
import {
  getAnalyticsConsent,
  getAnalyticsConsentPeople,
  getAnalyticsFindings,
  getAnalyticsFlows,
  getAnalyticsFunnel,
  getAnalyticsOverview,
  getAnalyticsRetention,
  getAnalyticsScreens,
  getAnalyticsTimeline,
  getAnalyticsTrend,
  type AnalyticsBreakdown,
  type Scope,
} from "@/lib/api/admin/analytics";
import { useAdminSession } from "../session";
import { useAdminQuery } from "../use-admin-query";
import { DayColumns, Funnel, Retention, Tile } from "../insights/engagement-panels";
import { keyOf } from "./analytics-parts";
import { BoardTab, FlagsTab, GroupPicker, GroupsTab, Journeys, SaveToBoard, TapsTab } from "./analytics-more";
import { Audience, EVENT_OPTIONS, Empty, ListBars, Loading, PERIODS, PLATFORM_LABEL, Select, label, people, share, took, type Period } from "./analytics-parts";

type Tab = "overview" | "trends" | "funnels" | "retention" | "screens" | "flows" | "taps" | "board" | "groups" | "flags" | "person";
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "trends", label: "Trends" },
  { id: "funnels", label: "Funnels" },
  { id: "retention", label: "Retention" },
  { id: "screens", label: "Screens" },
  { id: "flows", label: "Flows" },
  { id: "taps", label: "Taps" },
  { id: "board", label: "Board" },
  { id: "groups", label: "Groups" },
  { id: "flags", label: "Flags" },
  { id: "person", label: "One person" },
];

const BREAKDOWNS: { id: AnalyticsBreakdown; label: string }[] = [
  { id: "none", label: "Nothing" },
  { id: "platform", label: "Web, Android or iPhone" },
  { id: "hood", label: "Hood" },
  { id: "appVersion", label: "App version" },
  { id: "category", label: "Post category" },
];
const SPLIT_TITLE: Record<AnalyticsBreakdown, string> = { none: "", platform: "By platform", hood: "By Hood", appVersion: "By app version", category: "By post category" };
/** Funnels worth looking at first; any other comes from "Build your own". */
const PRESETS: { group: string; name: string; steps: AnalyticsEventName[]; why: string }[] = [
  { group: "Getting started", name: "New neighbour to first post", steps: ["signed_up", "verified", "post_created"], why: "Are new people getting verified, then posting? A big drop at verifying means the address check is the hurdle." },
  { group: "Getting started", name: "New neighbour to first chat", steps: ["signed_up", "verified", "message_sent"], why: "Do new neighbours start talking to someone in their first days?" },
  { group: "Getting started", name: "Invited neighbour to joining in", steps: ["invite_claimed", "verified", "reaction_added"], why: "Do invites bring people who verify and take part, or people who sign up and leave?" },
  { group: "Joining in", name: "Visit to joining in", steps: ["active", "reaction_added", "comment_created"], why: "Of the people who open myHoodora, how many react, then go on to comment?" },
  { group: "Joining in", name: "Reader to poster", steps: ["active", "comment_created", "post_created"], why: "Do people who only read move on to commenting, then to posting their own?" },
  { group: "Joining in", name: "Joining a group to posting in it", steps: ["active", "group_joined", "group_post_created"], why: "Do people join groups, and do groups get them posting?" },
  { group: "Joining in", name: "Visit to answering an event", steps: ["active", "event_rsvp"], why: "How many visitors answer an event (going or interested)?" },
  { group: "Selling and chatting", name: "Visit to listing", steps: ["active", "listing_created"], why: "How many visitors put something up for sale or free?" },
  { group: "Selling and chatting", name: "Search to chat", steps: ["search", "conversation_started", "message_sent"], why: "Do searches lead to contacting someone? A drop after searching means people don't find what they look for." },
  { group: "Coming back", name: "Push to joining in", steps: ["push_opened", "reaction_added", "comment_created"], why: "Do notifications bring people in to take part, or do they open one and leave?" },
  { group: "Coming back", name: "Festive surprise to posting", steps: ["festive_play", "post_created"], why: "Does the festive surprise get people posting?" },
];
const dateTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(iso));
/** Tabs with their own settings: no period, group or "our accounts" controls. */
const NO_CONTROLS: Tab[] = ["person", "board", "groups", "flags"];
const dayLabel = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/**
 * Admin → Analytics (contract §59): our own product analytics. What neighbours do, which screens they use,
 * where they drop off and whether they come back. Staff, test accounts and demo Hoods are left out unless
 * "Include our accounts" is ticked. One person's timeline is for owner and admins, with a reason.
 */
export function AnalyticsPage() {
  const { can } = useAdminSession();
  const [tab, setTab] = useState<Tab>("overview");
  const [days, setDays] = useState<Period>(30);
  const [everyone, setEveryone] = useState(false);
  const [cohort, setCohort] = useState<string | undefined>();
  // Bumped when a group or chart is saved or deleted, so lists elsewhere on the page catch up.
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion((v) => v + 1), []);
  const pickGroup = useCallback((id?: string) => setCohort(id), []);
  const scope = useMemo<Scope>(() => ({ everyone, ...(cohort && { cohort }) }), [everyone, cohort]);
  const [flowScreen, setFlowScreen] = useState<string | undefined>();
  const open = (next: Tab, screen?: string) => {
    if (screen) setFlowScreen(screen);
    setTab(next);
  };
  const tabs = TABS.filter((t) => t.id !== "person" || can("analytics.person"));

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Analytics" description="What neighbours do on myHoodora, which screens they use, where they stop and whether they come back. Kept in our own database." />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Analytics views" className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold", tab === t.id ? "bg-primary text-primary-foreground" : "border border-border bg-card hover:bg-muted")}
            >
              {t.label}
            </button>
          ))}
        </div>
        {!NO_CONTROLS.includes(tab) && (
          <div className="flex flex-wrap items-center gap-2">
            <GroupPicker value={cohort} onChange={pickGroup} version={version} />
            {tab !== "retention" && (
              <div role="group" aria-label="Period" className="flex rounded-full border border-border bg-card p-0.5">
                {PERIODS.map((p) => (
                  <button key={p} type="button" aria-pressed={days === p} onClick={() => setDays(p)} className={cn("rounded-full px-3 py-1.5 text-xs font-semibold", days === p ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                    {p} days
                  </button>
                ))}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} className="size-4 accent-primary" />
              Include our accounts
            </label>
          </div>
        )}
      </div>

      <div role="tabpanel">
        {tab === "overview" && <OverviewTab days={days} scope={scope} open={open} />}
        {tab === "trends" && <TrendsTab days={days} scope={scope} />}
        {tab === "funnels" && <FunnelsTab days={days} scope={scope} />}
        {tab === "retention" && <RetentionTab scope={scope} />}
        {tab === "screens" && <ScreensTab days={days} scope={scope} open={open} />}
        {tab === "flows" && <FlowsTab days={days} scope={scope} screen={flowScreen} onScreen={setFlowScreen} />}
        {tab === "taps" && <TapsTab days={days} scope={scope} />}
        {tab === "board" && <BoardTab version={version} />}
        {tab === "groups" && (
          <GroupsTab
            version={version}
            onChanged={changed}
            onUse={(id) => {
              setCohort(id);
              setTab("overview");
            }}
          />
        )}
        {tab === "flags" && <FlagsTab />}
        {tab === "person" && can("analytics.person") && <PersonTab />}
      </div>
    </div>
  );
}


type Open = (tab: Tab, screen?: string) => void;

const TONE: Record<AnalyticsFinding["tone"], { word: string; icon: typeof Info; className: string }> = {
  good: { word: "Good sign", icon: ThumbsUp, className: "text-[#00897b] dark:text-[#00a08c]" },
  watch: { word: "Worth a look", icon: CircleAlert, className: "text-[#c2570c] dark:text-[#d97333]" },
  info: { word: "Note", icon: Info, className: "text-muted-foreground" },
};

/** "What the numbers say": findings worked out by fixed rules on the API, each with its figures. */
function Findings({ days, scope, open }: { days: Period; scope: Scope; open: Open }) {
  const view = useAdminQuery((u) => getAnalyticsFindings(u, days, scope), `analytics-findings:${days}:${keyOf(scope)}`);
  const d = view.data;
  return (
    <Panel title="What the numbers say" className="min-w-0">
      {view.error && !d ? (
        <AdminProblem error={view.error} onRetry={view.refetch} />
      ) : !d ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : d.findings.length ? (
        <ul className="divide-y divide-border">
          {d.findings.map((f) => {
            const tone = TONE[f.tone];
            const Icon = tone.icon;
            return (
              <li key={f.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <Icon className={cn("mt-0.5 size-4 shrink-0", tone.className)} aria-hidden />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">
                    <span className="sr-only">{tone.word}: </span>
                    {f.title}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">{f.detail}</p>
                  <button type="button" onClick={() => open(f.tab, f.screen)} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                    Look closer <ArrowRight className="size-3" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>Not enough activity in this period to say anything with confidence yet. Each finding needs at least 30 views or sessions behind it.</Empty>
      )}
      <p className="mt-3 text-xs text-muted-foreground">Worked out from the figures by fixed rules, as a prompt to look closer. Not a verdict.</p>
    </Panel>
  );
}

/** "Help improve myHoodora": how many said yes or no, and (owner and admins) who said no. */
function ConsentPanel({ scope }: { scope: Scope }) {
  const { can } = useAdminSession();
  const { user } = useAuth();
  const view = useAdminQuery((u) => getAnalyticsConsent(u, { everyone: scope.everyone }), `analytics-consent:${scope.everyone}`);
  const [list, setList] = useState<{ page: number; data: Awaited<ReturnType<typeof getAnalyticsConsentPeople>> } | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const d = view.data;
  const showNo = async (page: number) => {
    if (!user) return;
    setLoadingList(true);
    try {
      setList({ page, data: await getAnalyticsConsentPeople(user, "denied", page) });
    } finally {
      setLoadingList(false);
    }
  };
  const answered = d ? d.people.granted + d.people.denied : 0;
  return (
    <Panel title="“Help improve myHoodora” answers" className="min-w-0">
      {view.error && !d ? (
        <AdminProblem error={view.error} onRetry={view.refetch} />
      ) : !d ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-3">
            <Tile label="Said yes" value={d.people.granted.toLocaleString()} note={answered ? `${share(d.people.granted, answered)} of answers` : "No answers yet"} />
            <Tile label="Said no" value={d.people.denied.toLocaleString()} note={answered ? `${share(d.people.denied, answered)} of answers` : undefined} />
          </dl>
          {d.byPlatform.length > 0 && (
            <ListBars rows={d.byPlatform.map((p) => ({ label: PLATFORM_LABEL[p.platform] ?? p.platform, value: p.granted + p.denied, note: `${p.granted.toLocaleString()} yes · ${p.denied.toLocaleString()} no` }))} />
          )}
          <p className="text-xs text-muted-foreground">Each person&apos;s latest answer. Every answer is kept with when, where and under which policy. Actions are recorded either way; screens only after a yes.</p>
          {can("analytics.person") && d.people.denied > 0 && (
            <div>
              {!list ? (
                <button type="button" onClick={() => void showNo(1)} disabled={loadingList} className="h-9 rounded-full border border-border px-4 text-sm font-semibold hover:bg-muted disabled:opacity-50">
                  {loadingList ? "Loading…" : "See who said no"}
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">Said no ({list.data.total.toLocaleString()})</p>
                  <ol className="divide-y divide-border text-sm">
                    {list.data.items.map((p) => (
                      <li key={p.uid} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                        <span className="min-w-0">
                          {p.displayName} <span className="font-mono text-xs text-muted-foreground">{p.uid}</span>
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {dateTime(p.at)} · {PLATFORM_LABEL[p.platform] ?? p.platform} · {p.via === "card" ? "feed card" : p.via === "settings" ? "Settings" : "before signing in"}
                        </span>
                      </li>
                    ))}
                  </ol>
                  <div className="flex gap-2">
                    {list.page > 1 && (
                      <button type="button" onClick={() => void showNo(list.page - 1)} className="h-9 rounded-full border border-border px-4 text-sm font-semibold hover:bg-muted">
                        Newer
                      </button>
                    )}
                    {list.page * list.data.pageSize < list.data.total && (
                      <button type="button" onClick={() => void showNo(list.page + 1)} className="h-9 rounded-full border border-border px-4 text-sm font-semibold hover:bg-muted">
                        Older
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

function OverviewTab({ days, scope, open }: { days: Period; scope: Scope; open: Open }) {
  const view = useAdminQuery((u) => getAnalyticsOverview(u, days, scope), `analytics-overview:${days}:${keyOf(scope)}`);
  const d = view.data;
  if (view.error && !d) return <AdminProblem error={view.error} onRetry={view.refetch} />;
  if (!d) return <Loading />;
  return (
    <div className="space-y-5">
      <Audience a={d.audience} />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        <Tile label="Opened today" value={d.dau.toLocaleString()} />
        <Tile label="Opened in 7 days" value={d.wau.toLocaleString()} />
        <Tile label="Opened in 30 days" value={d.mau.toLocaleString()} note={d.mau ? `${Math.round((d.dau / d.mau) * 100)}% came today` : undefined} />
        <Tile label="Signed up" value={d.signedUp.toLocaleString()} note={`in ${days} days`} />
        <Tile label="Verified" value={d.verified.toLocaleString()} note={`in ${days} days`} />
      </dl>
      <Findings days={days} scope={scope} open={open} />
      <ConsentPanel scope={scope} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="People who opened myHoodora, per day" className="min-w-0">
          <DayColumns
            rows={d.days.map((r) => ({ day: r.day, parts: [r.active] }))}
            names={["Opened it"]}
            extra={(day) => {
              const r = d.days.find((x) => x.day === day);
              return r ? `Android ${r.platforms.android} · iPhone ${r.platforms.ios} · Web ${r.platforms.web}` : "";
            }}
          />
        </Panel>
        <Panel title="What people did" className="min-w-0">
          {d.topEvents.length ? (
            <ListBars rows={d.topEvents.slice(0, 12).map((e) => ({ label: label(e.event), value: e.count, note: `${e.count.toLocaleString()} times · ${people(e.people)}` }))} />
          ) : (
            <Empty>Nothing recorded in this period yet.</Empty>
          )}
        </Panel>
        <Panel title="App versions in use" className="min-w-0">
          {d.appVersions.length ? <ListBars rows={d.appVersions.map((v) => ({ label: v.version, value: v.people, note: people(v.people) }))} /> : <Empty>Shows once people with the app say yes to usage analytics.</Empty>}
        </Panel>
      </div>
      <p className="text-xs text-muted-foreground">
        {d.since ? `Counted since ${dayLabel(d.since)}.` : "Counted from this update on."} Actions cover everyone. Screens and time on them come only from people who said yes to “Help improve myHoodora”, so they show a share of neighbours. Sign-ups, verifications and visits go further back: they come from records we already keep. Kept for 13 months, and deleted with the account.
      </p>
    </div>
  );
}

const timeOnly = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(iso));
const lagosDayOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" }).format(new Date(iso));
const PAGE = 60;

/** One person's events, newest first, under a heading per day, 60 at a time. */
function Timeline({ events }: { events: AnalyticsTimeline["events"] }) {
  const [shown, setShown] = useState(PAGE);
  const days: { day: string; rows: AnalyticsTimeline["events"] }[] = [];
  for (const e of events.slice(0, shown)) {
    const day = lagosDayOf(e.at);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1)!.rows.push(e);
  }
  return (
    <div className="space-y-4">
      {days.map((d) => (
        <section key={d.day}>
          <h3 className="sticky top-0 bg-card py-1 text-xs font-semibold text-muted-foreground">{d.day}</h3>
          <ol className="divide-y divide-border text-sm">
            {d.rows.map((e, i) => (
              <li key={`${e.at}-${i}`} className="grid grid-cols-[3rem_1fr] gap-x-2 py-1.5">
                <span className="text-xs text-muted-foreground tabular-nums">{timeOnly(e.at)}</span>
                <span className="min-w-0">
                  {label(e.event)}
                  {e.category && <span className="text-xs text-muted-foreground"> · {e.category}</span>}
                  {e.ms !== undefined && <span className="text-xs font-semibold text-muted-foreground"> · {took(e.ms)}</span>}
                  {(e.screen || e.platform || e.appVersion) && (
                    <span className="block text-xs text-muted-foreground">
                      {e.screen && <span className="font-mono">{e.screen}</span>}
                      {e.screen && (e.platform || e.appVersion) && " · "}
                      {[e.platform && (PLATFORM_LABEL[e.platform] ?? e.platform), e.appVersion].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {events.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="h-10 w-full rounded-full border border-border text-sm font-semibold hover:bg-muted">
          Show {Math.min(PAGE, events.length - shown)} more of {events.length - shown}
        </button>
      )}
    </div>
  );
}


function TrendsTab({ days, scope }: { days: Period; scope: Scope }) {
  const [event, setEvent] = useState<AnalyticsEventName>("post_created");
  const [breakdown, setBreakdown] = useState<AnalyticsBreakdown>("platform");
  const view = useAdminQuery((u) => getAnalyticsTrend(u, event, days, breakdown, scope), `analytics-trend:${event}:${days}:${breakdown}:${keyOf(scope)}`);
  const d = view.data;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <Select id="trend-event" label="Event" value={event} options={EVENT_OPTIONS} onChange={setEvent} />
        <Select id="trend-breakdown" label="Split by" value={breakdown} options={BREAKDOWNS} onChange={setBreakdown} />
      </div>
      {view.error && !d ? (
        <AdminProblem error={view.error} onRetry={view.refetch} />
      ) : !d ? (
        <Loading />
      ) : (
        <>
          <Audience a={d.audience} />
          <dl className="grid grid-cols-2 gap-3 lg:max-w-xl">
            <Tile label="Times" value={d.total.count.toLocaleString()} note={`in ${days} days`} />
            <Tile label="People" value={d.total.people.toLocaleString()} note={d.total.people ? `${(d.total.count / d.total.people).toFixed(1)} each on average` : undefined} />
          </dl>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={`${label(d.event)}, per day`} className="min-w-0" action={<SaveToBoard title={`${label(d.event)}, per day`} draft={{ kind: "trend", params: { event, breakdown, days, everyone: scope.everyone, ...(scope.cohort && { cohort: scope.cohort }) } }} />}>
              <DayColumns rows={d.days.map((r) => ({ day: r.day, parts: [r.count] }))} names={["Times"]} extra={(day) => `${d.days.find((r) => r.day === day)?.people ?? 0} people`} />
            </Panel>
            {breakdown !== "none" && (
              <Panel title={SPLIT_TITLE[breakdown]} className="min-w-0">
                {d.breakdown.length ? (
                  <ListBars rows={d.breakdown.slice(0, 15).map((b) => ({ label: breakdown === "platform" ? (PLATFORM_LABEL[b.key] ?? b.label) : b.label, value: b.count, note: `${b.count.toLocaleString()} times · ${people(b.people)}` }))} />
                ) : (
                  <Empty>Nothing to split yet.</Empty>
                )}
              </Panel>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function FunnelsTab({ days, scope }: { days: Period; scope: Scope }) {
  const [steps, setSteps] = useState<AnalyticsEventName[]>(PRESETS[0]!.steps);
  const [within, setWithin] = useState(7);
  const view = useAdminQuery((u) => getAnalyticsFunnel(u, steps, days, within, scope), `analytics-funnel:${steps.join(",")}:${days}:${within}:${keyOf(scope)}`);
  const d = view.data;
  const preset = PRESETS.find((p) => p.steps.join() === steps.join());
  const setStep = (i: number, e: AnalyticsEventName) => setSteps(steps.map((s, k) => (k === i ? e : s)));
  return (
    <div className="space-y-5">
      <div className="space-y-2.5" role="group" aria-label="Ready-made funnels">
        {[...new Set(PRESETS.map((p) => p.group))].map((g) => (
          <div key={g} className="flex flex-wrap items-center gap-2">
            <span className="w-full text-xs font-semibold text-muted-foreground sm:w-36 sm:shrink-0">{g}</span>
            {PRESETS.filter((p) => p.group === g).map((p) => (
              <button key={p.name} type="button" aria-pressed={preset === p} onClick={() => setSteps(p.steps)} className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold", preset === p ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-muted")}>
                {p.name}
              </button>
            ))}
          </div>
        ))}
      </div>
      <details className="rounded-2xl border border-border bg-card p-4" open={!preset}>
        <summary className="cursor-pointer text-sm font-semibold">Build your own</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((s, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Select id={`funnel-step-${i}`} label={`Step ${i + 1}`} value={s} options={EVENT_OPTIONS} onChange={(e) => setStep(i, e)} />
              </div>
              {steps.length > 2 && (
                <button type="button" onClick={() => setSteps(steps.filter((_, k) => k !== i))} className="h-10 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted" aria-label={`Remove step ${i + 1}`}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {steps.length < 6 && (
            <button type="button" onClick={() => setSteps([...steps, "post_created"])} className="h-10 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted">
              Add a step
            </button>
          )}
          <div className="w-48">
            <Select
              id="funnel-within"
              label="Time to finish"
              value={String(within)}
              options={[1, 7, 14, 30].map((n) => ({ id: String(n), label: n === 1 ? "1 day" : `${n} days` }))}
              onChange={(v) => setWithin(Number(v))}
            />
          </div>
        </div>
      </details>
      {view.error && !d ? (
        <AdminProblem error={view.error} onRetry={view.refetch} />
      ) : !d ? (
        <Loading />
      ) : (
        <>
          <Audience a={d.audience} />
          <Panel title={preset?.name ?? "Your funnel"} className="min-w-0 lg:max-w-3xl" action={<SaveToBoard title={preset?.name ?? "Funnel"} draft={{ kind: "funnel", params: { steps, within, days, everyone: scope.everyone, ...(scope.cohort && { cohort: scope.cohort }) } }} />}>
            {preset && <p className="mb-3 text-sm text-muted-foreground">{preset.why}</p>}
            <Funnel steps={d.steps.map((s, i) => [`${i + 1}. ${label(s.event)}`, s.people])} />
            <p className="mt-3 text-xs text-muted-foreground">
              People who did the first step in the last {days} days, then each next step in order within {d.withinDays === 1 ? "a day" : `${d.withinDays} days`} of starting.
            </p>
          </Panel>
        </>
      )}
    </div>
  );
}

function RetentionTab({ scope }: { scope: Scope }) {
  const [event, setEvent] = useState<AnalyticsEventName>("active");
  const [weeks, setWeeks] = useState("8");
  const view = useAdminQuery((u) => getAnalyticsRetention(u, event, Number(weeks), scope), `analytics-retention:${event}:${weeks}:${keyOf(scope)}`);
  const d = view.data;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <Select id="retention-event" label="Coming back means" value={event} options={EVENT_OPTIONS.filter((o) => o.id !== "signed_up" && o.id !== "verified")} onChange={setEvent} />
        <Select id="retention-weeks" label="Weeks" value={weeks} options={["4", "8", "12", "26"].map((n) => ({ id: n, label: `${n} weeks` }))} onChange={setWeeks} />
      </div>
      {view.error && !d ? (
        <AdminProblem error={view.error} onRetry={view.refetch} />
      ) : !d ? (
        <Loading />
      ) : (
        <>
          <Audience a={d.audience} />
          <Panel
            title={`Of the people who joined each week, how many ${event === "active" ? "came back" : `${label(event).toLowerCase()} again`}`}
            className="min-w-0"
            action={<SaveToBoard title={event === "active" ? "Coming back, by week joined" : `${label(event)} again, by week joined`} draft={{ kind: "retention", params: { event, weeks: Number(weeks), everyone: scope.everyone, ...(scope.cohort && { cohort: scope.cohort }) } }} />}
          >
            {d.cohorts.length ? <Retention cohorts={d.cohorts} /> : <Empty>Nobody joined in these weeks.</Empty>}
          </Panel>
        </>
      )}
    </div>
  );
}

function ScreensTab({ days, scope, open }: { days: Period; scope: Scope; open: Open }) {
  const view = useAdminQuery((u) => getAnalyticsScreens(u, days, scope), `analytics-screens:${days}:${keyOf(scope)}`);
  const d = view.data;
  if (view.error && !d) return <AdminProblem error={view.error} onRetry={view.refetch} />;
  if (!d) return <Loading />;
  return (
    <div className="space-y-5">
      <Audience a={d.audience} />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Sessions" value={d.sessions.count.toLocaleString()} note={`in ${days} days`} />
        <Tile label="Screens per session" value={d.sessions.medianScreens.toLocaleString()} note="the middle session" />
        <Tile label="Time per session" value={d.sessions.medianEngagedMs ? took(d.sessions.medianEngagedMs) : "—"} note="on screens, the middle session" />
        <Tile label="One screen only" value={share(Math.round(d.sessions.singleScreenShare * 1000), 1000)} note="of sessions" />
      </dl>
      {d.byPlatform.length > 1 && (
        <Panel title="Sessions by platform" className="min-w-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Platform</th>
                  <th className="py-2 pr-3 text-right font-medium">Sessions</th>
                  <th className="py-2 pr-3 text-right font-medium">Screens</th>
                  <th className="py-2 text-right font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.byPlatform.map((p) => (
                  <tr key={p.platform}>
                    <td className="py-2 pr-3">{PLATFORM_LABEL[p.platform] ?? p.platform}</td>
                    <td className="py-2 pr-3 text-right">{p.count.toLocaleString()}</td>
                    <td className="py-2 pr-3 text-right">{p.medianScreens}</td>
                    <td className="py-2 text-right">{p.medianEngagedMs ? took(p.medianEngagedMs) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Screens and time are for the middle session on each.</p>
        </Panel>
      )}
      <Panel title="Most viewed screens" className="min-w-0">
        {d.screens.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Screen</th>
                  <th className="py-2 pr-3 text-right font-medium">Views</th>
                  <th className="py-2 pr-3 text-right font-medium">Time</th>
                  <th className="py-2 text-right font-medium">Ends here</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {d.screens.map((s) => (
                  <tr key={s.screen}>
                    <td className="max-w-[16rem] py-2 pr-3">
                      <button type="button" onClick={() => open("flows", s.screen)} className="block max-w-full truncate font-mono text-xs text-primary hover:underline" title={`Where people go from ${s.screen}`}>
                        {s.screen}
                      </button>
                      <span className="block text-[11px] text-muted-foreground">
                        {[`${s.people.toLocaleString()} people`, `Android ${(s.platforms.android ?? 0).toLocaleString()}`, `iPhone ${(s.platforms.ios ?? 0).toLocaleString()}`, `Web ${(s.platforms.web ?? 0).toLocaleString()}`].map((part, i) => (
                          <span key={part} className="whitespace-nowrap">
                            {i > 0 && " · "}
                            {part}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right align-top">{s.views.toLocaleString()}</td>
                    <td className="py-2 pr-3 text-right align-top whitespace-nowrap">{s.timed ? took(s.medianMs) : "—"}</td>
                    <td className="py-2 text-right align-top">{share(s.leaves, s.views)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No screen views yet. They come only from people who said yes to “Help improve myHoodora”, on the web or in the app.</Empty>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">
        Time is the middle visit: until the next screen, or until they left the app or tab (visits over 30 minutes aren&apos;t counted, the screen was left on). &ldquo;Ends here&rdquo; is how often the visit ended on that screen. Tap a screen to see where people went from it. Screens only, never what was typed or shown on them.
      </p>
    </div>
  );
}

/** Where people go between screens: the most common steps, and one screen's before and after. */
function FlowsTab({ days, scope, screen, onScreen }: { days: Period; scope: Scope; screen?: string; onScreen: (s: string) => void }) {
  const view = useAdminQuery((u) => getAnalyticsFlows(u, days, scope, screen), `analytics-flows:${days}:${keyOf(scope)}:${screen ?? ""}`);
  const d = view.data;
  if (view.error && !d) return <AdminProblem error={view.error} onRetry={view.refetch} />;
  if (!d) return <Loading />;
  const f = d.focus;
  const name = (s: string) => (s === "(left)" ? "Left the app or tab" : s);
  const Steps = ({ rows, total }: { rows: { screen: string; count: number }[]; total: number }) =>
    rows.length ? (
      <ListBars rows={rows.map((r) => ({ label: name(r.screen), value: r.count, note: `${r.count.toLocaleString()} · ${share(r.count, total)}` }))} />
    ) : (
      <Empty>Nothing yet.</Empty>
    );
  return (
    <div className="space-y-5">
      <Audience a={d.audience} />
      {d.screens.length === 0 ? (
        <Empty>No screen views yet. They come only from people who said yes to “Help improve myHoodora”.</Empty>
      ) : (
        <>
          <div className="lg:max-w-md">
            <Select id="flow-screen" label="Screen" value={f?.screen ?? d.screens[0]!} options={d.screens.map((s) => ({ id: s, label: s }))} onChange={onScreen} />
          </div>
          {f && (
            <>
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tile label="Views" value={f.views.toLocaleString()} note={`in ${days} days`} />
                <Tile label="Time on it" value={f.medianMs ? took(f.medianMs) : "—"} note="the middle visit" />
                <Tile label="Visits start here" value={share(f.entries, f.views)} />
                <Tile label="Visits end here" value={share(f.leaves, f.views)} />
              </dl>
              <div className="grid gap-6 lg:grid-cols-2">
                <Panel title={`Before ${f.screen}`} className="min-w-0">
                  <Steps rows={f.cameFrom} total={f.cameFrom.reduce((n, r) => n + r.count, 0)} />
                </Panel>
                <Panel title={`After ${f.screen}`} className="min-w-0">
                  <Steps rows={f.wentTo} total={f.wentTo.reduce((n, r) => n + r.count, 0)} />
                </Panel>
              </div>
            </>
          )}
          <Panel title="Most common steps" className="min-w-0">
            <ol className="divide-y divide-border text-sm">
              {d.paths.map((p) => (
                <li key={`${p.from}>${p.to}`} className="flex items-center justify-between gap-3 py-2">
                  <button type="button" onClick={() => onScreen(p.from)} className="min-w-0 text-left font-mono text-xs hover:underline">
                    <span className="break-all">{p.from}</span> <span className="text-muted-foreground">→</span> <span className="break-all">{p.to}</span>
                  </button>
                  <span className="shrink-0 text-muted-foreground tabular-nums">{p.count.toLocaleString()}</span>
                </li>
              ))}
            </ol>
          </Panel>
        </>
      )}
    </div>
  );
}

function PersonTab() {
  const { user } = useAuth();
  const [uid, setUid] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<AnalyticsTimeline | null>(null);
  const ready = uid.trim().length > 0 && reason.trim().length >= 5;

  async function look(e: FormEvent) {
    e.preventDefault();
    if (!user || !ready) return;
    setBusy(true);
    setError(null);
    try {
      setData(await getAnalyticsTimeline(user, uid.trim(), reason.trim(), 30));
    } catch (err) {
      setData(null);
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={look} className="space-y-3 rounded-2xl border border-border bg-card p-4 lg:max-w-2xl">
        <p className="text-sm">
          One neighbour&apos;s activity over the last 30 days, for a support or safety case. <strong>Every look is kept in the audit log with your reason.</strong>
        </p>
        <div className="space-y-1">
          <label htmlFor="person-uid" className="text-xs font-semibold text-muted-foreground">
            Account id
          </label>
          <input id="person-uid" value={uid} onChange={(e) => setUid(e.target.value)} placeholder="From Neighbours → the person's page" className={fieldInputClass} autoComplete="off" />
        </div>
        <div className="space-y-1">
          <label htmlFor="person-reason" className="text-xs font-semibold text-muted-foreground">
            Why are you looking?
          </label>
          <input id="person-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="For example: support email about missing posts" className={fieldInputClass} autoComplete="off" />
        </div>
        <button type="submit" disabled={!ready || busy} className="h-10 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {busy ? "Looking…" : "Show activity"}
        </button>
      </form>
      {error ? <AdminProblem error={error} onRetry={() => void look({ preventDefault() {} } as FormEvent)} /> : null}
      {data && (
        <Panel title={data.person.displayName} action={<span className="text-xs text-muted-foreground">{data.activeDays} days active</span>} className="min-w-0 lg:max-w-3xl">
          <p className="mb-3 text-sm text-muted-foreground">
            {[data.person.hood ?? "No Hood", data.person.role !== "user" && data.person.role !== "member" ? data.person.role : null, data.person.testAccount ? "test account" : null, data.person.joinedAt ? `joined ${dateTime(data.person.joinedAt)}` : null, data.person.lastSeenAt ? `last seen ${dateTime(data.person.lastSeenAt)}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h3 className="mb-2 text-sm font-bold">Journeys</h3>
          <div className="mb-5">
            <Journeys events={data.events} />
          </div>
          <h3 className="mb-2 text-sm font-bold">Everything, newest first</h3>
          {data.events.length ? (
            <Timeline events={data.events} />
          ) : (
            <Empty>Nothing recorded in the last 30 days.</Empty>
          )}
        </Panel>
      )}
    </div>
  );
}
