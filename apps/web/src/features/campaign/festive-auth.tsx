"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Gift, PartyPopper } from "lucide-react";
import type { CampaignChapter } from "@myhoodora/api-contract/campaigns";
import {
  paletteFor,
  signInGreeting,
} from "@myhoodora/api-contract/campaign-art";
import { SEASON_PALETTES } from "@myhoodora/api-contract/seasons";
import { LIGHTS_CSS, LightString } from "@/features/season/season-layer";
import { useCampaignBanner } from "./use-campaign";

type ChapterIcon = (props: {
  className?: string;
  style?: CSSProperties;
}) => React.ReactNode;

/**
 * A Christmas tree drawn to read as one at 18 px: three pointed tiers, a trunk and a star. Lucide's pine
 * has rounded tiers that look like a bell that small, filled or not.
 */
function ChristmasTree({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="currentColor"
      aria-hidden
    >
      <path
        d="M12 .4l.75 1.53 1.69.25-1.22 1.19.29 1.68L12 4.26l-1.51.79.29-1.68-1.22-1.19 1.69-.25z"
        fill="#fff6d5"
      />
      <path d="M12 4.2 7.6 9.6h8.8z" />
      <path d="M12 7.2 5.4 14.4h13.2z" />
      <path d="M12 10.6 3.4 19.4h17.2z" />
      <rect x="10.4" y="19.4" width="3.2" height="3.4" rx=".6" />
    </svg>
  );
}

const lucide = (Icon: typeof Gift): ChapterIcon =>
  function ChapterLucide({
    className,
    style,
  }: {
    className?: string;
    style?: CSSProperties;
  }) {
    return (
      <Icon className={className} style={style} strokeWidth={2.4} aria-hidden />
    );
  };

/** A tree for Hoodmas, a present for the days after Christmas, party poppers for the New Year. */
export const CHAPTER_ICON: Record<CampaignChapter, ChapterIcon> = {
  hoodmas: ChristmasTree,
  between: lucide(Gift),
  goals: lucide(PartyPopper),
  closing: lucide(PartyPopper),
};

/** Christmas bulbs, then New Year's golds. */
const bulbsFor = (chapter: CampaignChapter) =>
  chapter === "hoodmas" || chapter === "between"
    ? SEASON_PALETTES.red
    : SEASON_PALETTES.gold;

/**
 * The campaign over the sign-in pages: a string of lights under the header, twinkling for a few seconds
 * (still for anyone who asks for less motion). Laid over the page and out of the layout, so the form
 * never moves when it arrives, and never in the way of a tap. Nothing while the campaign is off.
 */
export function FestiveAuthLights() {
  const campaign = useCampaignBanner();
  const [still, setStill] = useState(true);
  useEffect(
    () =>
      setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches),
    [],
  );
  if (!campaign) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-16 z-40 print:hidden"
    >
      <style>{LIGHTS_CSS}</style>
      {/* Bulbs about as wide as they're tall at any width: fewer on a phone, more on a wide screen. */}
      <LightString
        colours={bulbsFor(campaign.chapter)}
        still={still}
        count={10}
        className="h-8 w-full sm:hidden"
      />
      <LightString
        colours={bulbsFor(campaign.chapter)}
        still={still}
        count={20}
        className="hidden h-8 w-full sm:block lg:hidden"
      />
      <LightString
        colours={bulbsFor(campaign.chapter)}
        still={still}
        count={34}
        className="hidden h-8 w-full lg:block"
      />
    </div>
  );
}

/** One line on the card's top edge, over the border, so the form under it stays where it is. */
export function FestiveAuthGreeting() {
  const campaign = useCampaignBanner();
  if (!campaign) return null;
  const p = paletteFor(campaign.chapter);
  const Icon = CHAPTER_ICON[campaign.chapter];
  return (
    <p
      className="absolute top-0 left-1/2 flex max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold whitespace-nowrap shadow-md"
      style={{
        backgroundColor: p.sky,
        color: p.text,
        boxShadow: `0 0 0 3px ${p.lit}`,
      }}
    >
      <Icon className="size-[18px] shrink-0" style={{ color: p.lit }} />
      <span className="truncate">
        {signInGreeting(campaign.chapter, campaign.title)}
      </span>
    </p>
  );
}
