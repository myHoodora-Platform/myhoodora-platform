import { Award, Crown, Drum, HeartHandshake, type LucideIcon, Megaphone, PartyPopper, Sunrise } from "lucide-react";
import { ACHIEVEMENTS, isAchievementKey, type Achievement, type AchievementKey } from "@myhoodora/api-contract/achievements";
import { cn } from "@myhoodora/ui/utils";

const ICONS: Record<AchievementKey, LucideIcon> = {
  hoodmas_starter: PartyPopper,
  festive_contributor: Drum,
  neighbourhood_connector: HeartHandshake,
  community_voice: Megaphone,
  new_year_trailblazer: Sunrise,
  hoodmas_champion: Crown,
};

/** One badge. Not earned yet: an empty outline, never greyed-out colour, so it can't be mistaken for a lost one. */
export function AchievementBadge({ badge, earned = true, className }: { badge: string; earned?: boolean; className?: string }) {
  const known = isAchievementKey(badge);
  const Icon = known ? ICONS[badge] : Award;
  const [background, symbol] = known ? ACHIEVEMENTS[badge].colours : ["#475569", "#ffffff"];
  return (
    <span aria-hidden className={cn("flex size-14 items-center justify-center rounded-full", !earned && "border-2 border-dashed border-border text-muted-foreground", className)} style={earned ? { backgroundColor: background, color: symbol } : undefined}>
      <Icon className="size-1/2" strokeWidth={1.8} />
    </span>
  );
}

/** On a profile: what they've earned, for good. Nothing at all until there's one. */
export function AchievementsRow({ achievements }: { achievements?: Achievement[] }) {
  if (!achievements?.length) return null;
  return (
    <section aria-labelledby="achievements" className="rounded-2xl border border-border bg-card p-5">
      <h2 id="achievements" className="text-base font-bold">
        Achievements
      </h2>
      <ul className="mt-4 grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-4">
        {achievements.map((a) => (
          <li key={a.key} className="flex flex-col items-center gap-2 text-center" title={isAchievementKey(a.key) ? ACHIEVEMENTS[a.key].how : undefined}>
            <AchievementBadge badge={a.key} />
            <span className="text-xs leading-tight font-semibold text-balance">{a.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
