import { ACHIEVEMENTS, isAchievementKey, type Achievement, type AchievementKey } from "@myhoodora/api-contract/achievements";
import { Award, Crown, Drum, HeartHandshake, Megaphone, PartyPopper, Sunrise, type LucideIcon } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { useTheme } from "@/shared/theme/theme";
import { Text } from "@/shared/ui/text";

/** The web uses the same symbols (features/profile/achievement-badge.tsx there). */
const ICONS: Record<AchievementKey, LucideIcon> = {
  hoodmas_starter: PartyPopper,
  festive_contributor: Drum,
  neighbourhood_connector: HeartHandshake,
  community_voice: Megaphone,
  new_year_trailblazer: Sunrise,
  hoodmas_champion: Crown,
};
const SIZE = 56;

/** One badge. Not earned yet: an empty outline, so it can't be mistaken for one that was lost. */
export function AchievementBadge({ badge, earned = true }: { badge: string; earned?: boolean }) {
  const t = useTheme();
  const known = isAchievementKey(badge);
  const Icon = known ? ICONS[badge] : Award;
  const [background, symbol] = known ? ACHIEVEMENTS[badge].colours : ["#475569", "#ffffff"];
  return (
    <View style={[styles.badge, earned ? { backgroundColor: background } : [styles.empty, { borderColor: t.colors.border }]]}>
      <Icon size={SIZE / 2} strokeWidth={1.8} color={earned ? symbol : t.colors.mutedForeground} />
    </View>
  );
}

/** On a profile: what they've earned, for good. Nothing at all until there's one. */
export function AchievementsRow({ achievements }: { achievements?: Achievement[] }) {
  const t = useTheme();
  if (!achievements?.length) return null;
  return (
    <View style={[styles.card, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>
      <Text variant="heading">Achievements</Text>
      <View style={styles.grid}>
        {achievements.map((a) => (
          <View key={a.key} style={styles.cell} accessible accessibilityLabel={a.name}>
            <AchievementBadge badge={a.key} />
            <Text variant="caption" style={styles.name}>
              {a.name}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: "center", justifyContent: "center" },
  empty: { borderWidth: 2, borderStyle: "dashed" },
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 16 },
  cell: { width: "33.33%", alignItems: "center", gap: 6, paddingHorizontal: 4 },
  name: { textAlign: "center", fontWeight: "600" },
});
