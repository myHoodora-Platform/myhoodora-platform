"use client";

import Link from "next/link";
import { MascotWordmark } from "@myhoodora/ui/logo";
import { artFor, campaignLastDay, CHAPTER_ART, paletteFor } from "@myhoodora/api-contract/campaign-art";
import { PLAY_STORE_URL } from "@/features/shared-post/shared-visit";
import { PrizeCard } from "./prize-card";
import { ChapterArt } from "./street";
import { useCampaignBanner } from "./use-campaign";

const WHAT = [
  ["Share what your street is like this season", "A photo, a memory, the family with the best lights."],
  ["Reply, vote and say you're coming", "Small things count. They're how neighbours start talking."],
  ["Bring a neighbour in", "The more of your street that's here, the more useful it gets."],
] as const;

/** `/festive` for someone not signed in (the proxy shows it there): what the campaign is, and how to join. */
export function FestiveLanding() {
  const campaign = useCampaignBanner();
  const chapter = campaign?.chapter ?? "goals";
  const p = paletteFor(chapter);
  const { named } = CHAPTER_ART[artFor(chapter)];
  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
          <Link href="/" aria-label="myHoodora home">
            <MascotWordmark className="h-7 w-auto" />
          </Link>
          <Link href="/login?next=/festive" className="rounded-full px-3 py-1.5 text-sm font-semibold text-primary hover:bg-primary/5">
            Log in
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-4 px-4 py-6 sm:py-8">
        <section className="overflow-hidden rounded-3xl" style={{ backgroundColor: p.sky, color: p.text }}>
          <ChapterArt chapter={chapter} win={!!campaign?.prize && chapter !== "closing"} />
          <div className="px-6 pt-4 pb-5 sm:px-8">
            {campaign !== undefined && (
              <>
                <h1 className={named ? "sr-only" : "text-3xl leading-tight font-bold text-balance"}>{campaign?.title ?? "Join your neighbours on myHoodora"}</h1>
                <p className="mt-2" style={{ color: p.quiet }}>
                  {campaign?.tagline ?? "The app for your neighbourhood."}
                </p>
                {campaign && (
                  <p className="mt-2 text-sm font-semibold" style={{ color: p.lit }}>
                    On until {campaignLastDay(campaign.endsAt)}
                  </p>
                )}
              </>
            )}
          </div>
        </section>
        {campaign?.prize && <PrizeCard prize={campaign.prize} />}
        <section className="rounded-3xl bg-card p-6 ring-1 ring-border sm:p-8">
          <h2 className="text-lg font-bold">{campaign ? "What neighbours are doing" : "What neighbours do here"}</h2>
          <ul className="mt-3 space-y-3">
            {WHAT.map(([title, text]) => (
              <li key={title}>
                <span className="block font-semibold">{title}</span>
                <span className="block text-sm text-muted-foreground">{text}</span>
              </li>
            ))}
          </ul>
          <Link href="/register?next=/festive" className="mt-6 block w-full rounded-xl bg-primary py-3 text-center text-base font-bold text-primary-foreground hover:bg-primary/90">
            Create your free account
          </Link>
          <a href={PLAY_STORE_URL} className="mt-2 block w-full rounded-xl border border-border py-3 text-center text-sm font-semibold hover:bg-muted">
            Get it on Google Play
          </a>
          <p className="mt-3 text-center text-xs text-muted-foreground">Free, and only for verified neighbours. We check your address, never share it.</p>
        </section>
      </main>
    </div>
  );
}
