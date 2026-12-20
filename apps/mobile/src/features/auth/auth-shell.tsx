import { Image } from "expo-image";
import { useRouter } from "@/core/navigation/use-router";
import { StatusBar } from "expo-status-bar";
import { ChevronLeft, Gift, PartyPopper } from "lucide-react-native";
import Svg, { Path, Rect } from "react-native-svg";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/shared/theme/theme";
import { Text } from "@/shared/ui/text";
import { CHAPTER_ART, paletteFor, signInGreeting } from "@myhoodora/api-contract/campaign-art";
import type { CampaignBanner } from "@myhoodora/api-contract/campaigns";
import { useCampaignBanner } from "@/features/campaign/campaign-api";
import { chapterHero } from "@/features/campaign/street";

/** The sign-in pages' photos: the web's own (scripts/make-assets.cjs). */
export const AUTH_PHOTOS = {
  login: require("../../../assets/photos/login.webp") as ImageSourcePropType,
  register: require("../../../assets/photos/register.webp") as ImageSourcePropType,
  reset: require("../../../assets/photos/reset.webp") as ImageSourcePropType,
};

/**
 * A photo across the top with a back button, and the form on a rounded sheet over it. Scrolls, and keeps
 * the focused field above the keyboard. While the festive campaign is on, its picture takes the photo's place,
 * under a band with one greeting line; the form is the same.
 */
export function AuthShell({ photo, title, subtitle, children }: { photo: ImageSourcePropType; title: string; subtitle: string; children: ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const photoHeight = Math.round(height * 0.3);
  const campaign = useCampaignBanner();

  return (
    <View style={[styles.flex, { backgroundColor: t.colors.background }]}>
      <StatusBar style="light" />
      <KeyboardAwareScrollView style={styles.flex} contentContainerStyle={styles.grow} keyboardShouldPersistTaps="handled" bounces={false} bottomOffset={24}>
          {campaign ? <FestiveHead campaign={campaign} top={insets.top} /> : <Image source={photo} style={{ height: photoHeight }} contentFit="cover" accessible={false} />}
          <View style={[styles.sheet, { backgroundColor: t.colors.background, paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.heading}>
              <Text variant="title">{title}</Text>
              <Text tone="muted">{subtitle}</Text>
            </View>
            {children}
          </View>
      </KeyboardAwareScrollView>
      {router.canGoBack() ? (
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={[styles.back, { top: insets.top + 8, backgroundColor: t.colors.card }]}
        >
          <ChevronLeft size={24} color={t.colors.foreground} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Room for the status bar and the back button, the greeting between them, then the campaign's picture. */
/** A Christmas tree that reads as one at 18 points (as on the web): pointed tiers, a trunk and a star. */
function ChristmasTree({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M12 .4l.75 1.53 1.69.25-1.22 1.19.29 1.68L12 4.26l-1.51.79.29-1.68-1.22-1.19 1.69-.25z" fill="#fff6d5" />
      <Path d="M12 4.2 7.6 9.6h8.8z" />
      <Path d="M12 7.2 5.4 14.4h13.2z" />
      <Path d="M12 10.6 3.4 19.4h17.2z" />
      <Rect x="10.4" y="19.4" width="3.2" height="3.4" rx=".6" />
    </Svg>
  );
}

/** A tree for Hoodmas, a present for the days after Christmas, party poppers for the New Year (as on the web). */
const CHAPTER_ICON = {
  hoodmas: ChristmasTree,
  between: ({ size, color }: { size: number; color: string }) => <Gift size={size} color={color} strokeWidth={2.4} />,
  goals: ({ size, color }: { size: number; color: string }) => <PartyPopper size={size} color={color} strokeWidth={2.4} />,
  closing: ({ size, color }: { size: number; color: string }) => <PartyPopper size={size} color={color} strokeWidth={2.4} />,
} as const;

function FestiveHead({ campaign, top }: { campaign: CampaignBanner; top: number }) {
  const p = paletteFor(campaign.chapter);
  const Icon = CHAPTER_ICON[campaign.chapter];
  return (
    <View style={{ backgroundColor: p.sky, paddingTop: top }}>
      <View style={styles.band}>
        <Icon size={18} color={p.lit} />
        <Text variant="label" style={{ color: p.text }} numberOfLines={1}>
          {signInGreeting(campaign.chapter, campaign.title)}
        </Text>
      </View>
      {/* The sheet's rounded top covers the picture's last 28 points: presents and floor, nothing to read. */}
      <Image source={chapterHero(campaign.chapter)} style={styles.hero} contentFit="fill" accessible={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  band: { height: 60, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 72 },
  hero: { width: "100%", aspectRatio: CHAPTER_ART.width / CHAPTER_ART.height },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  sheet: { flex: 1, marginTop: -28, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 28, gap: 18 },
  heading: { gap: 6 },
  back: { position: "absolute", left: 16, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
});
