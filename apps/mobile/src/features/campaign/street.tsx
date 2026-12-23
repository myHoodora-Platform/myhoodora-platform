import { artFor, CHAPTER_ART, STREET, STREET_PICTURE } from "@myhoodora/api-contract/campaign-art";
import type { CampaignChapter, ChallengeKey } from "@myhoodora/api-contract/campaigns";
import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

// The same pictures as the web's public/campaign.
const PICTURES = {
  hoodmas: { dark: require("../../../assets/images/campaign/hoodmas-dark.webp"), lit: require("../../../assets/images/campaign/hoodmas-lit.webp") },
  goals: { dark: require("../../../assets/images/campaign/goals-dark.webp"), lit: require("../../../assets/images/campaign/goals-lit.webp") },
};

const HEROES = {
  hoodmas: require("../../../assets/images/campaign/hoodmas-hero.webp"),
  hoodmasWin: require("../../../assets/images/campaign/hoodmas-hero-win.webp"),
  goals: require("../../../assets/images/campaign/goals-hero.webp"),
  goalsWin: require("../../../assets/images/campaign/goals-hero-win.webp"),
};

/** The chapter's wide picture on its own, for frames of their own (the sign-in pages). */
export const chapterHero = (chapter: CampaignChapter, win = false) => HEROES[win ? (`${artFor(chapter)}Win` as const) : artFor(chapter)];

/** The chapter's picture. Hoodmas's has the name in it. `win`: with the ticket, when there's a prize. */
export function ChapterArt({ chapter, win = false }: { chapter: CampaignChapter; win?: boolean }) {
  const art = artFor(chapter);
  return <Image source={HEROES[win ? (`${art}Win` as const) : art]} style={styles.art} contentFit="fill" accessibilityLabel={`${CHAPTER_ART[art].label}${win ? ". Stand a chance to win" : ""}`} />;
}

/** The campaign's street: a house per challenge, lit once it's done. */
export function CampaignStreet({ chapter, lit }: { chapter: CampaignChapter; lit: readonly ChallengeKey[] | "all" }) {
  const art = PICTURES[artFor(chapter)];
  const label = lit === "all" ? "A street of houses with their lights on" : `A street of ${STREET.length} houses, ${lit.length} with the lights on`;
  return (
    <View style={styles.box} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Image source={lit === "all" ? art.lit : art.dark} style={StyleSheet.absoluteFill} contentFit="fill" />
      {lit === "all"
        ? null
        : STREET.filter((h) => lit.includes(h.key)).map((h) => {
            const share = h.to - h.from;
            return (
              // A window on to the lit picture, as wide as this house.
              <View key={h.key} style={[styles.house, { left: `${h.from * 100}%`, width: `${share * 100}%` }]}>
                <Image source={art.lit} style={[styles.picture, { left: `${(-h.from / share) * 100}%`, width: `${100 / share}%` }]} contentFit="fill" />
              </View>
            );
          })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: "100%", aspectRatio: STREET_PICTURE.width / STREET_PICTURE.height },
  art: { width: "100%", aspectRatio: CHAPTER_ART.width / CHAPTER_ART.height },
  house: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" },
  picture: { position: "absolute", top: 0, bottom: 0 },
});
