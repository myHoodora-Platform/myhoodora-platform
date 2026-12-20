import { artFor, CHAPTER_ART, paletteFor } from "@myhoodora/api-contract/campaign-art";
import type { CampaignBanner } from "@myhoodora/api-contract/campaigns";
import { layoutOf } from "@myhoodora/api-contract/greetings";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ArrowRight, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "@/core/navigation/use-router";
import { FestiveSheet, FestiveStrip, greetingMessage, useGreetingStrip, type FestiveMessage } from "@/features/greetings/greeting-layouts";
import { useGreetingOpen } from "@/features/greetings/greeting-open";
import { NewsEmailAsk } from "@/features/news-emails/news-email-ask";
import { SeasonGreeting } from "@/features/season/season-greeting";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { Text } from "@/shared/ui/text";
import { useCampaignBanner } from "./campaign-api";
import { ChapterArt, chapterHero } from "./street";

// Closed once per chapter: New Year brings it back once.
const closedKey = (b: CampaignBanner) => `campaign.closed.${b.key}.${b.chapter}`;

/**
 * The one festive spot at the top of the feed (the web's FestiveSlot): the campaign while it's on, else
 * the season's greeting. Between Christmas and New Year both, because the greeting has the countdown.
 * With the campaign closed or over, the question about news by email can take its place. A greeting staff
 * set to show as a strip sits above it all. The campaign comes as staff chose (`layout`): the card, a
 * strip, or a sheet from the bottom once per chapter; closing any of them is remembered the same way.
 */
export function FestiveSlot() {
  const campaign = useCampaignBanner();
  const [closed, setClosed] = useState(true);
  const key = campaign ? closedKey(campaign) : null;
  useEffect(() => {
    if (key) void AsyncStorage.getItem(key).then((v) => setClosed(v === "1"), () => setClosed(false));
  }, [key]);
  const router = useRouter();
  const greetingStrip = useGreetingStrip();
  const greeting = greetingStrip ? <FestiveStrip message={greetingMessage(greetingStrip.greeting)} onClose={greetingStrip.onClose} onPress={greetingStrip.onPress} /> : null;
  if (campaign === undefined) return greeting;
  const show = campaign && !closed;
  const close = () => {
    setClosed(true);
    if (key) void AsyncStorage.setItem(key, "1").catch(() => undefined);
  };
  return (
    <>
      {greeting}
      {show ? (
        layoutOf(campaign.layout) === "strip" ? (
          <FestiveStrip message={bannerMessage(campaign)} onClose={close} onPress={() => router.push("/festive")} />
        ) : layoutOf(campaign.layout) === "sheet" ? (
          <BannerSheet message={bannerMessage(campaign)} onClose={close} onPress={() => (close(), router.push("/festive"))} />
        ) : (
          <Banner campaign={campaign} onClose={close} />
        )
      ) : null}
      {!campaign || campaign.chapter === "between" ? <SeasonGreeting /> : null}
      {show ? null : <NewsEmailAsk />}
    </>
  );
}

/** The campaign in a strip's or a sheet's words: its picture, name and tagline. */
function bannerMessage(campaign: CampaignBanner): FestiveMessage {
  const art = artFor(campaign.chapter);
  const win = !!campaign.prize && campaign.chapter !== "closing";
  return {
    title: campaign.title,
    body: campaign.tagline,
    button: campaign.chapter === "closing" ? "See how it went" : "Light up your street",
    picture: { source: chapterHero(campaign.chapter, win), alt: `${CHAPTER_ART[art].label}${win ? ". Stand a chance to win" : ""}`, width: CHAPTER_ART.width, height: CHAPTER_ART.height },
    accent: "festive",
    badge: { label: "From myHoodora" },
  };
}

/** Once per chapter, and not over a greeting: it waits for the greeting to close. */
function BannerSheet({ message, onClose, onPress }: { message: FestiveMessage; onClose: () => void; onPress: () => void }) {
  const greetingOpen = useGreetingOpen();
  return greetingOpen ? null : <FestiveSheet message={message} onClose={onClose} onPress={onPress} />;
}

function Banner({ campaign, onClose }: { campaign: CampaignBanner; onClose: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const p = paletteFor(campaign.chapter);
  const { named } = CHAPTER_ART[artFor(campaign.chapter)];
  const action = campaign.chapter === "closing" ? "See how it went" : "Light up your street";
  return (
    <View style={[styles.card, { backgroundColor: p.sky }]}>
      <Pressable onPress={() => router.push("/festive")} accessibilityRole="button" accessibilityLabel={`${campaign.title}. ${campaign.tagline} ${action}`} style={({ pressed }) => pressed && { opacity: 0.85 }}>
        <ChapterArt chapter={campaign.chapter} win={!!campaign.prize && campaign.chapter !== "closing"} />
        <View style={styles.words}>
          {named ? null : <Text style={[styles.title, { color: p.text, fontFamily: t.fonts.bold }]}>{campaign.title}</Text>}
          <Text style={[styles.tagline, !named && styles.underTitle, { color: p.quiet }]}>{campaign.tagline}</Text>
          <View style={styles.action}>
            <Text variant="label" style={{ color: p.lit }}>
              {action}
            </Text>
            <ArrowRight size={16} color={p.lit} />
          </View>
        </View>
      </Pressable>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${campaign.title}`} style={styles.close}>
        <View style={styles.closeDisc}>
          <X size={17} color="#17302c" />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, overflow: "hidden" },
  words: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 },
  title: { fontSize: 19, lineHeight: 24 },
  tagline: { fontSize: 14, lineHeight: 20 },
  underTitle: { marginTop: 4 },
  action: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8 },
  // Its own ground: the picture behind it may be light or dark.
  closeDisc: { width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(255,244,223,0.88)", alignItems: "center", justifyContent: "center" },
  close: { position: "absolute", top: -4, right: -4, width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center" },
});
