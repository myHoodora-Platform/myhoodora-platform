"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, PartyPopper, Trophy } from "lucide-react";
import { Button } from "@myhoodora/ui/button";
import { cn } from "@myhoodora/ui/utils";
import { ACHIEVEMENTS } from "@myhoodora/api-contract/achievements";
import { artFor, campaignDay, campaignLastDay, CHAPTER_ART, paletteFor } from "@myhoodora/api-contract/campaign-art";
import { CHALLENGE_ACTIONS, CHALLENGE_STARTERS, challengeState, type CampaignChallenge, type CampaignView } from "@myhoodora/api-contract/campaigns";
import { EmptyState } from "@/components/shared/states";
import { ProblemState } from "@/components/shared/connection-states";
import { useAuth } from "@/context/AuthContext";
import { useComposer } from "@/features/feed/composer-context";
import { NewsEmailAsk } from "@/features/news-emails/news-email-ask";
import { AchievementBadge } from "@/features/profile/achievement-badge";
import { ROUTES } from "@/lib/routes";
import { RewardEntry } from "@/features/rewards/reward-reveal";
import { PrizeCard } from "./prize-card";
import { CampaignStreet, ChapterArt } from "./street";
import { useCampaign } from "./use-campaign";

/** The campaign (contract §53): the street, what to do, how the Hoods are doing, and the badges. */
export function FestivePage() {
  const { campaign, failed, reload } = useCampaign();
  if (failed && !campaign) return <ProblemState title="Couldn't load this page" message="Check your connection and try again." kind={null} onRetry={reload} />;
  if (campaign === undefined) return <div className="h-96 animate-pulse rounded-2xl bg-muted" aria-label="Loading" />;
  if (!campaign)
    return (
      <EmptyState
        icon={PartyPopper}
        title="Nothing on right now"
        description="When there's something to celebrate with your Hood, you'll find it here. Badges you've earned stay on your profile."
        action={
          <Link href={ROUTES.newsFeed} className="inline-flex h-10 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted">
            Back to your feed
          </Link>
        }
      />
    );
  return <Campaign c={campaign} />;
}

function Campaign({ c }: { c: CampaignView }) {
  const p = paletteFor(c.chapter);
  const { named } = CHAPTER_ART[artFor(c.chapter)];
  const lit = c.challenges.filter((x) => x.done >= x.target).map((x) => x.key);
  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-2xl" style={{ backgroundColor: p.sky, color: p.text }}>
        <ChapterArt chapter={c.chapter} win={!!c.prize && c.open} />
        <div className="sm:flex sm:items-end">
        <div className="px-5 pt-5 pb-3 sm:flex-1 sm:self-center sm:py-6 sm:pr-2 sm:pl-6">
          <h1 className={named ? "sr-only" : "text-2xl font-bold text-balance sm:text-3xl"}>{c.title}</h1>
          <p className="mt-1.5 max-w-md text-[15px]" style={{ color: p.quiet }}>
            {c.tagline}
          </p>
          <p className="mt-3 text-sm font-semibold" style={{ color: p.lit }}>
            {lit.length === c.challenges.length ? "Every house on your street is lit" : lit.length === 0 ? "Each challenge lights a house on your street" : `${lit.length} of ${c.challenges.length} houses lit`}
          </p>
        </div>
        <CampaignStreet chapter={c.chapter} lit={lit} className="block h-auto w-full sm:w-[58%] sm:shrink-0 sm:[mask-image:linear-gradient(to_right,transparent,#000_16%)]" />
        </div>
      </section>

      {c.prize && <PrizeCard prize={c.prize} />}

      {c.open && <RewardEntry />}

      <section aria-labelledby="challenges" className="rounded-2xl border border-border bg-card">
        <header className="px-5 pt-5 pb-1">
          <h2 id="challenges" className="text-base font-bold">
            {c.open ? "Things to do" : "How you did"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {c.open ? `Any order, at your own pace, until ${campaignLastDay(c.challengesEndAt)}.` : `Challenges finished on ${campaignLastDay(c.challengesEndAt)}. Thank you for being part of it.`}
          </p>
        </header>
        <ul className="divide-y divide-border">
          {c.challenges.map((x) => (
            <Challenge key={x.key} c={x} open={c.open} />
          ))}
        </ul>
      </section>

      <HoodOfTheWeek hood={c.hoodOfTheWeek} open={c.open} />

      <section aria-labelledby="badges" className="rounded-2xl border border-border bg-card p-5">
        <h2 id="badges" className="text-base font-bold">
          Badges
        </h2>
        <p className="text-sm text-muted-foreground">Earned ones go on your profile and stay there.</p>
        <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
          {c.badges.map((b) => (
            <li key={b.key} className="flex flex-col items-center text-center">
              <AchievementBadge badge={b.key} earned={Boolean(b.earnedAt)} />
              <span className="mt-2 text-sm leading-tight font-semibold">{ACHIEVEMENTS[b.key].name}</span>
              <span className="mt-0.5 text-xs text-muted-foreground text-balance">{b.earnedAt ? `Earned ${campaignDay(b.earnedAt)}` : ACHIEVEMENTS[b.key].how}</span>
            </li>
          ))}
        </ul>
      </section>

      <NewsEmailAsk />
    </div>
  );
}

function Challenge({ c, open }: { c: CampaignChallenge; open: boolean }) {
  const router = useRouter();
  const { user } = useAuth();
  const { openComposer } = useComposer();
  const state = challengeState(c, open);
  const go = () => {
    const starter = CHALLENGE_STARTERS[c.key];
    if (starter) return openComposer("general", starter);
    router.push({ connect: ROUTES.invite, join_in: ROUTES.events, face: ROUTES.settingsAccount, warmth: ROUTES.newsFeed }[c.key as "connect" | "join_in" | "face" | "warmth"] ?? ROUTES.profile(user?.uid ?? ""));
  };
  const when = state === "later" ? `Opens ${campaignDay(c.opensAt!)}` : state === "closed" ? "Finished" : state === "open" && c.closesAt ? `Until ${campaignLastDay(c.closesAt)}` : null;
  return (
    <li className={cn("flex gap-3 px-5 py-4", (state === "later" || state === "closed") && "text-muted-foreground")}>
      <span
        className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold", state === "done" ? "bg-primary text-primary-foreground" : "border-2 border-border")}
        aria-label={state === "done" ? "Done" : `${c.done} of ${c.target}`}
        role="img"
      >
        {state === "done" ? <Check className="size-4" strokeWidth={3} aria-hidden /> : c.target > 1 && state === "open" ? c.done : null}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold">{c.title}</h3>
        <p className="text-sm text-muted-foreground">{c.detail}</p>
        {(when || (state === "open" && c.target > 1)) && (
          <p className="mt-1 text-xs font-medium text-muted-foreground">{[state === "open" && c.target > 1 && `${c.done} of ${c.target} done`, when].filter(Boolean).join(" · ")}</p>
        )}
        {state === "open" && (
          <Button variant="outline" size="sm" className="mt-3" onClick={go}>
            {CHALLENGE_ACTIONS[c.key]}
          </Button>
        )}
      </div>
    </li>
  );
}

function HoodOfTheWeek({ hood, open }: { hood: CampaignView["hoodOfTheWeek"]; open: boolean }) {
  if (!open && !hood.winner) return null;
  return (
    <section aria-labelledby="hood-week" className="rounded-2xl border border-border bg-card p-5">
      <h2 id="hood-week" className="flex items-center gap-2 text-base font-bold">
        <Trophy className="size-5 text-primary" aria-hidden /> Hood of the week
      </h2>
      {hood.winner && (
        <p className="mt-1 text-sm">
          Last week: <span className="font-semibold">{hood.winner.name}</span>
          {hood.winner.city && hood.winner.city !== hood.winner.name ? `, ${hood.winner.city}` : ""}
        </p>
      )}
      {open && (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            {hood.mine ? `This week ${hood.mine.name} is number ${hood.mine.place} with ${hood.mine.points} ${hood.mine.points === 1 ? "point" : "points"}.` : "Your Hood hasn't started this week. The first post puts it on the board."} Posts count 2, replies 1.
          </p>
          {hood.top.length > 0 && (
            <ol className="mt-3 divide-y divide-border text-sm">
              {hood.top.map((h, i) => (
                <li key={h.name} className={cn("flex items-center gap-3 py-2.5", h.name === hood.mine?.name && "font-bold text-primary")}>
                  <span className="w-4 text-center tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{h.name}</span>
                  <span className="tabular-nums">{h.points}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
