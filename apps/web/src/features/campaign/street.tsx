import type { CampaignChapter, ChallengeKey } from "@myhoodora/api-contract/campaigns";
import { artFor, CHAPTER_ART, STREET, STREET_PICTURE } from "@myhoodora/api-contract/campaign-art";
import { cn } from "@myhoodora/ui/utils";

/** The chapter's picture. Hoodmas's has the name in it, so headings beside it are for screen readers only.
 * `win`: the one that says "Stand a chance to win", when there's a prize. */
export function ChapterArt({ chapter, win = false, className }: { chapter: CampaignChapter; win?: boolean; className?: string }) {
  const art = artFor(chapter);
  // eslint-disable-next-line @next/next/no-img-element -- one fixed-size local picture, already compressed
  return <img src={`/campaign/${art}-hero${win ? "-win" : ""}.webp`} alt={`${CHAPTER_ART[art].label}${win ? ". Stand a chance to win" : ""}`} width={CHAPTER_ART.width} height={CHAPTER_ART.height} className={cn("block h-auto w-full", className)} />;
}

/** The campaign's street: a house per challenge, lit once it's done. `lit: "all"` for the public page. */
export function CampaignStreet({ chapter, lit, className }: { chapter: CampaignChapter; lit: readonly ChallengeKey[] | "all"; className?: string }) {
  const name = artFor(chapter);
  const picture = (which: "dark" | "lit", style?: React.CSSProperties, extra?: string) => (
    // eslint-disable-next-line @next/next/no-img-element -- fixed-size local pictures, already compressed and laid over each other
    <img src={`/campaign/${name}-${which}.webp`} alt="" width={STREET_PICTURE.width} height={STREET_PICTURE.height} className={cn("absolute inset-0 size-full", extra)} style={style} />
  );
  return (
    <div
      role="img"
      aria-label={lit === "all" ? "A street of houses with their lights on" : `A street of ${STREET.length} houses, ${lit.length} with the lights on`}
      className={cn("relative", className)}
      style={{ aspectRatio: `${STREET_PICTURE.width} / ${STREET_PICTURE.height}` }}
    >
      {lit === "all" ? (
        picture("lit")
      ) : (
        <>
          {picture("dark")}
          {STREET.map((h) => (
            <span key={h.key} className={cn("transition-opacity duration-700 motion-reduce:transition-none", lit.includes(h.key) ? "opacity-100" : "opacity-0")}>
              {picture("lit", { clipPath: `inset(0 ${(1 - h.to) * 100}% 0 ${h.from * 100}%)` })}
            </span>
          ))}
        </>
      )}
    </div>
  );
}
