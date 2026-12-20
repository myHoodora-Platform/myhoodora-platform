"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { layoutOf } from "@myhoodora/api-contract/greetings";
import { toast } from "sonner";
import { Button } from "@myhoodora/ui/button";
import {
  campaignDay,
  campaignLastDay,
} from "@myhoodora/api-contract/campaign-art";
import type {
  CampaignAdmin,
  CampaignSettingsInput,
} from "@myhoodora/api-contract/campaigns";
import { ActionDialog } from "@/components/admin/action-dialog";
import { StatusTabs } from "@/components/admin/admin-toolbar";
import { AdminProblem } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Field, fieldInputClass } from "@/components/shared/field";
import { CampaignStreet } from "@/features/campaign/street";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api/client";
import { getCampaignAdmin, updateCampaign } from "@/lib/api/campaign";
import { broadcastDrafts } from "../support/broadcast-drafts";
import { Bars } from "../insights/bars";
import { fromLagosInput, toLagosInput } from "../seasons/lagos-time";
import { useAdminSession } from "../session";
import { GreetingsPanel } from "./greetings-panel";
import { RewardsPanel } from "./rewards-panel";
import { WinnersPanel } from "./winners-panel";
import { LayoutPicker } from "./layout-picker";
import { useListParams } from "../use-list-params";
import { useAdminQuery } from "../use-admin-query";

const DATES = [
  ["startsAt", "Hoodmas begins"],
  ["hoodmasEndsAt", "Hoodmas ends"],
  ["goalsStartAt", "New Year goals begin"],
  ["challengesEndAt", "Challenges end"],
  ["endsAt", "Everything comes down"],
] as const;
const WORDS = [
  ["hoodmasTitle", "Hoodmas title", 60],
  ["hoodmasTagline", "Hoodmas tagline", 140],
  ["goalsTitle", "New Year title", 60],
  ["goalsTagline", "New Year tagline", 140],
] as const;
const PRIZE = ["prize", "prizeRules", "layout"] as const;
const TABS = [
  { value: "overview", label: "Overview" },
  { value: "greetings", label: "Banners and greetings" },
  { value: "challenges", label: "Challenges" },
  { value: "badges", label: "Badges" },
  { value: "seasons", label: "Seasons and content" },
  { value: "rewards", label: "Rewards" },
  { value: "winners", label: "Winners" },
] as const;
type Tab = (typeof TABS)[number]["value"];
const TAB_DEFAULTS = { tab: "overview" };
const CHAPTER = {
  hoodmas: "Hoodmas is on",
  between: "Between Hoodmas and New Year",
  goals: "New Year goals are on",
  closing: "Challenges are over, results showing",
} as const;

/** Admin → Festive hub (contract §53): one switch, the dates and words, and how it's going, in tabs. */
export function FestiveHubPage() {
  const { user } = useAuth();
  const { can } = useAdminSession();
  const view = useAdminQuery((u) => getCampaignAdmin(u), "festive-hub");
  const [draft, setDraft] = useState<CampaignAdmin | null>(null);
  const [saving, setSaving] = useState(false);
  const [switching, setSwitching] = useState(false);
  // In the address, so a refresh or a shared link comes back to the same tab.
  const params = useListParams<"tab">(TAB_DEFAULTS);
  const tab: Tab = TABS.some((t) => t.value === params.get("tab"))
    ? (params.get("tab") as Tab)
    : "overview";
  useEffect(() => {
    if (view.data) setDraft(view.data);
  }, [view.data]);

  if (view.error && !view.data)
    return <AdminProblem error={view.error} onRetry={view.refetch} />;
  if (!view.data || !draft)
    return (
      <div
        className="h-64 animate-pulse rounded-2xl bg-muted"
        aria-label="Loading"
      />
    );
  const c = view.data;
  const manage = can("engagement.manage");
  const changed = Object.fromEntries(
    [...[...DATES, ...WORDS].map(([k]) => k), ...PRIZE]
      .map((k) => [k, draft[k]])
      .filter(([k, v]) => v !== c[k as keyof CampaignAdmin]),
  ) as CampaignSettingsInput;
  const dirty = Object.keys(changed).length > 0;

  const save = async () => {
    if (!user) return;
    setSaving(true);
    try {
      view.setData(await updateCampaign(user, changed));
      toast.success("Saved. Apps pick it up the next time they open.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const saveRow = manage && (
    <div className="mt-4 flex justify-end gap-2">
      {dirty && (
        <Button variant="outline" onClick={() => setDraft(c)}>
          Undo changes
        </Button>
      )}
      <Button disabled={!dirty} loading={saving} onClick={() => void save()}>
        Save
      </Button>
    </div>
  );

  const waiting = Date.parse(c.startsAt) > Date.now();
  const status = !c.enabled
    ? "Off. Nobody sees it."
    : c.chapter
      ? CHAPTER[c.chapter]
      : waiting
        ? `On. It appears by itself on ${campaignDay(c.startsAt)}.`
        : "Over. Nobody sees it any more.";
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Festive hub"
        description="The Hoodmas and New Year campaign: switch it on, change its dates or words, and see how neighbours are joining in. Switching it off leaves nothing behind but the badges people earned."
      />

      <StatusTabs<Tab>
        tabs={[...TABS]}
        active={tab}
        onChange={(v) => params.set({ tab: v })}
      />

      {tab === "overview" && (
        <>
          <section className="grid overflow-hidden rounded-2xl border border-border bg-card lg:grid-cols-[1fr_360px]">
            <div className="flex flex-col items-start justify-center gap-4 p-5">
              <div>
                <p className="text-lg font-bold">{status}</p>
                <p className="text-sm text-muted-foreground">
                  {campaignDay(c.startsAt)} to {campaignLastDay(c.endsAt)}.
                  While it&apos;s on, it has a card at the top of the feed and
                  its own page at{" "}
                  <Link
                    href="/festive"
                    className="font-semibold text-primary hover:underline"
                  >
                    /festive
                  </Link>
                  .
                </p>
              </div>
              {manage && (
                <Button
                  variant={c.enabled ? "outline" : "default"}
                  onClick={() => setSwitching(true)}
                >
                  {c.enabled ? "Switch it off" : "Switch it on"}
                </Button>
              )}
            </div>
            <div
              className="flex items-end"
              style={{ backgroundColor: "#7a060d" }}
            >
              <CampaignStreet
                chapter="hoodmas"
                lit={c.enabled ? "all" : []}
                className="block h-auto w-full"
              />
            </div>
          </section>

          <Panel title="The prize">
            <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
              <div>
                <p className="text-sm text-muted-foreground">
                  Once both boxes are filled in and saved, “Stand a chance to
                  win” appears on the feed card, the festive page and shared
                  links. Until then, nothing mentions winning.
                </p>
                <div className="mt-4 space-y-4">
                  <Field label="What can be won" htmlFor="fh-prize">
                    <input
                      id="fh-prize"
                      disabled={!manage}
                      maxLength={120}
                      value={draft.prize}
                      onChange={(e) =>
                        setDraft({ ...draft, prize: e.target.value })
                      }
                      placeholder="The prize, and how many winners"
                      className={fieldInputClass}
                    />
                  </Field>
                  <Field
                    label="How winners are chosen"
                    htmlFor="fh-prizeRules"
                    hint="Who can enter, what counts as an entry, the closing date, how and when winners are picked, and how they're told."
                  >
                    <textarea
                      id="fh-prizeRules"
                      rows={5}
                      disabled={!manage}
                      maxLength={3000}
                      value={draft.prizeRules}
                      onChange={(e) =>
                        setDraft({ ...draft, prizeRules: e.target.value })
                      }
                      className={fieldInputClass}
                    />
                  </Field>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  Picking winners by chance usually needs approval first from
                  the National Lottery Regulatory Commission, and sales
                  promotions are registered with the FCCPC. Check with a lawyer
                  before you save. myHoodora doesn&apos;t pick winners for you.
                </p>
                {saveRow}
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element -- a ready-made local picture */}
              <img
                src={`/campaign/hoodmas-hero${draft.prize.trim() && draft.prizeRules.trim() ? "-win" : ""}.webp`}
                alt="The campaign's picture as neighbours will see it"
                width={1440}
                height={756}
                className="h-auto w-full self-start rounded-xl"
              />
            </div>
          </Panel>

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(
              [
                ["Neighbours who joined in", c.stats.tookPart],
                [
                  "Badges earned",
                  c.stats.badges.reduce((n, b) => n + b.people, 0),
                ],
                ["Hoods with points", c.stats.hoods.length],
                ["Hoods with neighbours", c.stats.populatedHoods],
              ] as const
            ).map(([label, n]) => (
              <div
                key={label}
                className="rounded-2xl border border-border bg-card p-4"
              >
                <dt className="text-xs font-semibold text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-1 text-2xl font-bold">
                  {n.toLocaleString()}
                  {label === "Hoods with points" && n === 10 ? "+" : ""}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}

      {tab === "greetings" && (
        <>
          <Panel title="The campaign on the feed">
            <p className="text-sm text-muted-foreground">
              How neighbours meet the campaign on the feed. Closing it is
              remembered on their device until the New Year chapter begins.
            </p>
            <div className="mt-4 max-w-xl">
              <LayoutPicker
                banner
                value={layoutOf(draft.layout)}
                onChange={(layout) => setDraft({ ...draft, layout })}
                disabled={!manage}
                label="How the feed shows it"
              />
            </div>
            {saveRow}
          </Panel>
          {manage && <GreetingsPanel />}
        </>
      )}

      {tab === "challenges" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="People who finished each challenge">
            <Bars
              rows={c.stats.challenges.map((x) => ({
                label: x.title,
                value: x.people,
              }))}
            />
          </Panel>
          <Panel title="Hoods joining in (Hood of the week)">
            {c.stats.hoods.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No points yet. They come from neighbours&apos; own posts (2) and
                replies (1), at most 10 a person, so one person can&apos;t win
                it alone. The Hood Team and our test accounts never count.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Hood</th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Neighbours joining in
                    </th>
                    <th className="py-2 text-right font-medium">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {c.stats.hoods.map((h) => (
                    <tr key={h.name}>
                      <td className="py-2 pr-3">{h.name}</td>
                      <td className="py-2 pr-3 text-right">{h.neighbours}</td>
                      <td className="py-2 text-right">{h.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
      )}

      {tab === "badges" && (
        <>
          <Panel title="Badges earned">
            <Bars
              rows={c.stats.badges.map((x) => ({
                label: x.name,
                value: x.people,
              }))}
            />
          </Panel>
        </>
      )}

      {tab === "rewards" && (manage ? <RewardsPanel /> : <p className="text-sm text-muted-foreground">Only admins can see the rewards.</p>)}
      {tab === "winners" && (manage ? <WinnersPanel /> : <p className="text-sm text-muted-foreground">Only admins can see the winners.</p>)}

      {tab === "seasons" && (
        <>
          <Panel title="Dates and words">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {DATES.map(([k, label]) => (
                <Field
                  key={k}
                  label={label}
                  htmlFor={`fh-${k}`}
                  hint="Lagos time"
                >
                  <input
                    id={`fh-${k}`}
                    type="datetime-local"
                    disabled={!manage}
                    value={toLagosInput(draft[k])}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        [k]: fromLagosInput(e.target.value) ?? draft[k],
                      })
                    }
                    className={fieldInputClass}
                  />
                </Field>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {WORDS.map(([k, label, max]) => (
                <Field key={k} label={label} htmlFor={`fh-${k}`}>
                  <input
                    id={`fh-${k}`}
                    disabled={!manage}
                    maxLength={max}
                    value={draft[k]}
                    onChange={(e) =>
                      setDraft({ ...draft, [k]: e.target.value })
                    }
                    className={fieldInputClass}
                  />
                </Field>
              ))}
            </div>
            {saveRow}
          </Panel>

          <Panel title="Tell people about it">
            {can("broadcasts.send") && (
              <>
                <p className="text-sm text-muted-foreground">
                  These broadcasts are already written. Open one to change the
                  words, choose who gets it, and send.
                </p>
                <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
                  {broadcastDrafts(c).map((d) => (
                    <li key={d.key}>
                      <Link
                        href={`/admin/broadcasts?draft=${d.key}`}
                        className="group flex items-center gap-3 p-4 hover:bg-muted/40"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs text-muted-foreground">
                            <span className="font-semibold text-foreground">
                              {d.name}
                            </span>{" "}
                            ·{" "}
                            {d.audience === "all"
                              ? "Everyone"
                              : "Not verified yet"}{" "}
                            · {d.when}
                          </span>
                          <span className="mt-1 block font-semibold group-hover:text-primary">
                            {d.title}
                          </span>
                          <span className="line-clamp-2 text-sm text-muted-foreground">
                            {d.body}
                          </span>
                        </span>
                        <ChevronRight
                          className="size-5 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <ul className="mt-4 space-y-2 text-sm">
              <li>
                <Link
                  href="/admin/settings/seasons"
                  className="font-semibold text-primary hover:underline"
                >
                  Seasons
                </Link>{" "}
                holds the lights, hats, greeting card and New Year countdown.
                They run on their own dates.
              </li>
              <li>
                <Link
                  href="/admin/invites"
                  className="font-semibold text-primary hover:underline"
                >
                  Invites
                </Link>{" "}
                shows who brought the most neighbours between any two dates.
              </li>
              <li>
                <Link
                  href="/admin/hood-content"
                  className="font-semibold text-primary hover:underline"
                >
                  Hood content
                </Link>{" "}
                holds the Hood Team&apos;s daily prompts and starter posts, for
                festive ones too.
              </li>
            </ul>
          </Panel>
        </>
      )}

      {switching && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setSwitching(false)}
          title={
            c.enabled ? "Switch the campaign off?" : "Switch the campaign on?"
          }
          consequence={
            c.enabled
              ? "The card and the page disappear for everyone within a few minutes. Badges already earned stay on profiles."
              : waiting
                ? `Nothing changes until ${campaignDay(c.startsAt)}, then everyone sees it.`
                : "Every neighbour sees the card at the top of their feed the next time they open myHoodora."
          }
          requireReason={false}
          destructive={c.enabled}
          confirmLabel={c.enabled ? "Switch off" : "Switch on"}
          onConfirm={async () => {
            if (!user) return;
            view.setData(await updateCampaign(user, { enabled: !c.enabled }));
            toast.success(c.enabled ? "It's off." : "It's on.");
          }}
        />
      )}
    </div>
  );
}
