"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { artFor, CHAPTER_ART, paletteFor } from "@myhoodora/api-contract/campaign-art";
import type { CampaignBanner } from "@myhoodora/api-contract/campaigns";
import { layoutOf } from "@myhoodora/api-contract/greetings";
import { FestiveSheet, FestiveStrip, greetingMessage, useGreetingStrip, type FestiveMessage } from "@/features/greetings/greeting-layouts";
import { ROUTES } from "@/lib/routes";
import { SeasonGreeting } from "@/features/season/season-greeting";
import { NewsEmailAsk } from "@/features/news-emails/news-email-ask";
import { ChapterArt } from "./street";
import { bannerClosed, closeBanner, useCampaignBanner } from "./use-campaign";

/**
 * The one festive spot at the top of the feed: the campaign while it's on, else the season's greeting.
 * Between Christmas and New Year both show, because the greeting carries the countdown. Once the
 * campaign is closed or over, the question about news by email can take its place. A greeting staff set
 * to show as a strip sits above it all. The campaign comes as staff chose (`layout`): the card, a strip,
 * or a sheet from the bottom once per chapter; closing any of them is remembered the same way.
 */
export function FestiveSlot() {
  const campaign = useCampaignBanner();
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    if (campaign) setClosed(bannerClosed(campaign));
  }, [campaign]);

  const greetingStrip = useGreetingStrip();
  const greeting = greetingStrip && <FestiveStrip message={greetingMessage(greetingStrip.greeting)} onClose={greetingStrip.onClose} onPress={greetingStrip.onPress} />;
  if (campaign === undefined) return greeting || null;
  const showBanner = campaign && !closed;
  const close = () => campaign && (closeBanner(campaign), setClosed(true));
  const layout = campaign ? layoutOf(campaign.layout) : "popup";
  return (
    <>
      {greeting}
      {showBanner &&
        (layout === "strip" ? (
          <FestiveStrip message={bannerMessage(campaign)} onClose={close} />
        ) : layout === "sheet" ? (
          <BannerSheet message={bannerMessage(campaign)} onClose={close} />
        ) : (
          <Banner campaign={campaign} onClose={close} />
        ))}
      {(!campaign || campaign.chapter === "between") && <SeasonGreeting />}
      {!showBanner && <NewsEmailAsk />}
    </>
  );
}

/** The campaign in a strip's or a sheet's words: its picture, name and tagline, and the way to its page. */
function bannerMessage(campaign: CampaignBanner): FestiveMessage {
  const art = artFor(campaign.chapter);
  const win = !!campaign.prize && campaign.chapter !== "closing";
  return {
    title: campaign.title,
    body: campaign.tagline,
    button: campaign.chapter === "closing" ? "See how it went" : "Light up your street",
    href: ROUTES.festive,
    picture: { src: `/campaign/${art}-hero${win ? "-win" : ""}.webp`, alt: `${CHAPTER_ART[art].label}${win ? ". Stand a chance to win" : ""}`, width: CHAPTER_ART.width, height: CHAPTER_ART.height },
    accent: "festive",
    badge: { label: "From myHoodora" },
  };
}

/** Once per chapter, and only once nothing else is open over the page (a greeting goes first). */
function BannerSheet({ message, onClose }: { message: FestiveMessage; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !document.querySelector('[role="dialog"], [role="alertdialog"]')) setOpen(true);
    }, 1200);
    return () => clearInterval(id);
  }, [open]);
  return open ? <FestiveSheet message={message} onClose={onClose} onPress={onClose} /> : null;
}

function Banner({ campaign, onClose }: { campaign: NonNullable<ReturnType<typeof useCampaignBanner>>; onClose: () => void }) {
  const p = paletteFor(campaign.chapter);
  const { named } = CHAPTER_ART[artFor(campaign.chapter)];
  return (
    <section aria-label={campaign.title} className="relative overflow-hidden rounded-2xl" style={{ backgroundColor: p.sky, color: p.text }}>
      <Link href={ROUTES.festive} className="flex flex-col-reverse focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none focus-visible:ring-inset sm:flex-row sm:items-center">
        <span className="block px-4 py-3 sm:flex-1 sm:py-4 sm:pr-3">
          <span className={named ? "sr-only" : "block text-lg leading-tight font-bold"}>{campaign.title}</span>
          <span className="mt-1 block text-sm" style={{ color: p.quiet }}>
            {campaign.tagline}
          </span>
          <span className="mt-2 inline-flex items-center gap-1 text-sm font-semibold" style={{ color: p.lit }}>
            {campaign.chapter === "closing" ? "See how it went" : "Light up your street"} <ArrowRight className="size-4" aria-hidden />
          </span>
        </span>
        <ChapterArt chapter={campaign.chapter} win={!!campaign.prize && campaign.chapter !== "closing"} className="sm:w-[58%] sm:shrink-0" />
      </Link>
      <button type="button" onClick={onClose} aria-label={`Close ${campaign.title}`} className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-full bg-[#fff4df]/85 text-[#17302c] hover:bg-[#fff4df]">
        <X className="size-5" aria-hidden />
      </button>
    </section>
  );
}
