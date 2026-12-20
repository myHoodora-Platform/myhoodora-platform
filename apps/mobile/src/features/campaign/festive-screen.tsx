import { ACHIEVEMENTS } from "@myhoodora/api-contract/achievements";
import { artFor, campaignDay, campaignLastDay, CHAPTER_ART, paletteFor } from "@myhoodora/api-contract/campaign-art";
import { CHALLENGE_ACTIONS, CHALLENGE_STARTERS, challengeState, type CampaignChallenge, type CampaignView } from "@myhoodora/api-contract/campaigns";
import { useQueryClient } from "@tanstack/react-query";
import type { Href } from "expo-router";
import { Check, Trophy } from "lucide-react-native";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "@/core/navigation/use-router";
import { NewsEmailAsk } from "@/features/news-emails/news-email-ask";
import { AchievementBadge } from "@/features/profile/achievement-badge";
import { usePullRefresh } from "@/shared/hooks/use-pull-refresh";
import { useTheme } from "@/shared/theme/theme";
import { AppScreen, useScreenInsets } from "@/shared/ui/app-screen";
import { Button } from "@/shared/ui/button";
import { Skeleton } from "@/shared/ui/skeleton";
import { EmptyState, ErrorState } from "@/shared/ui/states";
import { Text } from "@/shared/ui/text";
import { useCampaign } from "./campaign-api";
import { RewardEntry } from "@/features/rewards/reward-entry";
import { PrizeCard } from "./prize-card";
import { CampaignStreet, ChapterArt } from "./street";

/** `/festive` (the web's page): the street, what to do, how the Hoods are doing, and the badges. */
export function FestiveScreen() {
  return (
    <AppScreen title="Celebrate your Hood" fallback="/news-feed">
      <Body />
    </AppScreen>
  );
}

function Body() {
  const insets = useScreenInsets();
  const router = useRouter();
  const t = useTheme();
  const campaign = useCampaign();
  const client = useQueryClient();
  // The festive surprise card has its own query; a pull refreshes it with the campaign.
  const pull = usePullRefresh(() => Promise.all([campaign.refetch(), client.invalidateQueries({ queryKey: ["rewards"] })]).then(([c]) => c));
  const pad = { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 };
  if (campaign.isPending)
    return (
      <View style={[styles.body, pad]} accessible accessibilityLabel="Loading">
        <Skeleton height={230} radius={18} />
        <Skeleton height={320} radius={18} />
      </View>
    );
  if (campaign.data === undefined) return <ErrorState error={campaign.error} onRetry={() => void campaign.refetch()} title="Couldn't load this page" />;
  if (!campaign.data)
    return (
      <EmptyState
        title="Nothing on right now"
        body="When there's something to celebrate with your Hood, you'll find it here. Badges you've earned stay on your profile."
        action={{ label: "Back to your feed", onPress: () => router.navigate("/news-feed") }}
      />
    );
  const c = campaign.data;
  const p = paletteFor(c.chapter);
  const { named } = CHAPTER_ART[artFor(c.chapter)];
  const lit = c.challenges.filter((x) => x.done >= x.target).map((x) => x.key);
  return (
    <ScrollView
      contentContainerStyle={[styles.body, pad]}
      scrollIndicatorInsets={{ top: insets.top }}
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} progressViewOffset={insets.top} tintColor={t.colors.primary} colors={[t.colors.primary]} />}
    >
      <View style={[styles.hero, { backgroundColor: p.sky }]}>
        <ChapterArt chapter={c.chapter} win={!!c.prize && c.open} />
        <View style={styles.heroWords}>
          {named ? null : (
            <Text style={[styles.heroTitle, { color: p.text, fontFamily: t.fonts.bold }]} accessibilityRole="header">
              {c.title}
            </Text>
          )}
          <Text style={[styles.heroTagline, { color: p.quiet }]}>{c.tagline}</Text>
          <Text variant="label" style={{ color: p.lit, marginTop: 10 }}>
            {lit.length === c.challenges.length ? "Every house on your street is lit" : lit.length === 0 ? "Each challenge lights a house on your street" : `${lit.length} of ${c.challenges.length} houses lit`}
          </Text>
        </View>
        <CampaignStreet chapter={c.chapter} lit={lit} />
      </View>

      {c.prize ? <PrizeCard prize={c.prize} /> : null}

      {c.open ? <RewardEntry /> : null}

      <View style={[styles.card, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>
        <View style={styles.cardHead}>
          <Text variant="heading">{c.open ? "Things to do" : "How you did"}</Text>
          <Text variant="caption" tone="muted">
            {c.open ? `Any order, at your own pace, until ${campaignLastDay(c.challengesEndAt)}.` : `Challenges finished on ${campaignLastDay(c.challengesEndAt)}. Thank you for being part of it.`}
          </Text>
        </View>
        {c.challenges.map((x, i) => (
          <View key={x.key} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border }}>
            <Challenge c={x} open={c.open} />
          </View>
        ))}
      </View>

      <HoodOfTheWeek hood={c.hoodOfTheWeek} open={c.open} />

      <View style={[styles.card, styles.padded, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>
        <View>
          <Text variant="heading">Badges</Text>
          <Text variant="caption" tone="muted">
            Earned ones go on your profile and stay there.
          </Text>
        </View>
        <View style={styles.badges}>
          {c.badges.map((b) => (
            <View key={b.key} style={styles.badge} accessible accessibilityLabel={`${ACHIEVEMENTS[b.key].name}. ${b.earnedAt ? `Earned ${campaignDay(b.earnedAt)}` : ACHIEVEMENTS[b.key].how}`}>
              <AchievementBadge badge={b.key} earned={Boolean(b.earnedAt)} />
              <Text variant="label" style={styles.centre}>
                {ACHIEVEMENTS[b.key].name}
              </Text>
              <Text variant="caption" tone="muted" style={styles.centre}>
                {b.earnedAt ? `Earned ${campaignDay(b.earnedAt)}` : ACHIEVEMENTS[b.key].how}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <NewsEmailAsk />
    </ScrollView>
  );
}

const GO: Partial<Record<CampaignChallenge["key"], Href>> = { warmth: "/news-feed", connect: "/invite", join_in: "/events", face: "/settings/profile" };

function Challenge({ c, open }: { c: CampaignChallenge; open: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const state = challengeState(c, open);
  const quiet = state === "later" || state === "closed";
  const go = () => {
    const text = CHALLENGE_STARTERS[c.key];
    if (text) router.push({ pathname: "/compose", params: { kind: "general", text } });
    else if (c.key === "warmth") router.navigate("/news-feed");
    else router.push(GO[c.key] ?? "/news-feed");
  };
  const when = state === "later" ? `Opens ${campaignDay(c.opensAt!)}` : state === "closed" ? "Finished" : state === "open" && c.closesAt ? `Until ${campaignLastDay(c.closesAt)}` : null;
  const note = [state === "open" && c.target > 1 && `${c.done} of ${c.target} done`, when].filter(Boolean).join(" · ");
  return (
    <View style={styles.challenge}>
      <View style={[styles.mark, state === "done" ? { backgroundColor: t.colors.primary, borderColor: t.colors.primary } : { borderColor: t.colors.border }]} accessible accessibilityLabel={state === "done" ? "Done" : `${c.done} of ${c.target}`}>
        {state === "done" ? <Check size={16} strokeWidth={3} color={t.colors.primaryForeground} /> : c.target > 1 && state === "open" ? <Text variant="caption">{c.done}</Text> : null}
      </View>
      <View style={styles.challengeText}>
        <Text variant="label" tone={quiet ? "muted" : "default"} style={styles.challengeTitle}>
          {c.title}
        </Text>
        <Text tone="muted" style={styles.detail}>
          {c.detail}
        </Text>
        {note ? (
          <Text variant="caption" tone="muted">
            {note}
          </Text>
        ) : null}
        {state === "open" ? <Button label={CHALLENGE_ACTIONS[c.key]} variant="secondary" onPress={go} style={styles.action} /> : null}
      </View>
    </View>
  );
}

function HoodOfTheWeek({ hood, open }: { hood: CampaignView["hoodOfTheWeek"]; open: boolean }) {
  const t = useTheme();
  if (!open && !hood.winner) return null;
  return (
    <View style={[styles.card, styles.padded, styles.tight, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>
      <View style={styles.headRow}>
        <Trophy size={20} color={t.colors.primary} />
        <Text variant="heading">Hood of the week</Text>
      </View>
      {hood.winner ? (
        <Text style={styles.detail}>
          Last week: {hood.winner.name}
          {hood.winner.city && hood.winner.city !== hood.winner.name ? `, ${hood.winner.city}` : ""}
        </Text>
      ) : null}
      {open ? (
        <>
          <Text tone="muted" style={styles.detail}>
            {hood.mine ? `This week ${hood.mine.name} is number ${hood.mine.place} with ${hood.mine.points} ${hood.mine.points === 1 ? "point" : "points"}.` : "Your Hood hasn't started this week. The first post puts it on the board."} Posts count 2, replies 1.
          </Text>
          {hood.top.map((h, i) => {
            const mine = h.name === hood.mine?.name;
            return (
              <View key={h.name} style={styles.place}>
                <Text variant={mine ? "label" : "body"} tone={mine ? "primary" : "default"} style={styles.number}>
                  {i + 1}
                </Text>
                <Text variant={mine ? "label" : "body"} tone={mine ? "primary" : "default"} numberOfLines={1} style={styles.flex}>
                  {h.name}
                </Text>
                <Text variant={mine ? "label" : "body"} tone={mine ? "primary" : "default"}>
                  {h.points}
                </Text>
              </View>
            );
          })}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, gap: 16 },
  flex: { flex: 1 },
  hero: { borderRadius: 18, overflow: "hidden" },
  heroWords: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10 },
  heroTitle: { fontSize: 25, lineHeight: 31 },
  heroTagline: { fontSize: 15, lineHeight: 22, marginTop: 6 },
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  padded: { padding: 16, gap: 16 },
  tight: { gap: 6 },
  cardHead: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 2, gap: 2 },
  headRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  challenge: { flexDirection: "row", gap: 12, padding: 16 },
  challengeText: { flex: 1, gap: 3 },
  challengeTitle: { fontSize: 16 },
  detail: { fontSize: 14, lineHeight: 20 },
  mark: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  action: { alignSelf: "flex-start", marginTop: 8 },
  place: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 36 },
  number: { width: 16, textAlign: "center" },
  badges: { flexDirection: "row", flexWrap: "wrap", rowGap: 20 },
  badge: { width: "50%", alignItems: "center", gap: 4, paddingHorizontal: 6 },
  centre: { textAlign: "center" },
});
