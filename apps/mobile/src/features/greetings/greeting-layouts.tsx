import { ACCENT, accentOf, announcementBadge, GREETING_PICTURE, type AnnouncementAccent, type Greeting } from "@myhoodora/api-contract/greetings";
import { Image, type ImageSource } from "expo-image";
import { ArrowRight, Megaphone, Store, X } from "lucide-react-native";
import { useId, useState, useSyncExternalStore } from "react";
import { Modal, Pressable, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { BottomSheet } from "@/shared/ui/bottom-sheet";
import { Text } from "@/shared/ui/text";

/**
 * An announcement, or the campaign, as people see it (contract §54 and §56), as on the web: one design in
 * three layouts. A pop-up (greeting-popup.tsx), a sheet from the bottom, and a strip at the top of the feed.
 * A ring in its colours, its picture (tall in a pop-up on a tall phone, wide elsewhere, or a band in its
 * colours when it has none), who it's from, a line or two, one button and "Not now".
 */
export interface Picture {
  source: ImageSource | number;
  alt: string;
  width: number;
  height: number;
}

export interface FestiveMessage {
  title: string;
  body: string;
  button: string;
  /** Its main picture, any shape; null for words only. */
  picture: Picture | null;
  /** A wide one (2:1) for sheets and strips, when the main one is tall. */
  wide?: Picture | null;
  accent?: AnnouncementAccent;
  /** "From myHoodora" or "Sponsored · …", with the sponsor's logo. */
  badge?: { label: string; logo?: string | null; sponsored?: boolean } | null;
}

const WIDE = { width: 2, height: 1 };

export const greetingMessage = (g: Pick<Greeting, "title" | "body" | "button" | "image" | "imageText"> & Partial<Pick<Greeting, "wideImage" | "kind" | "sponsor" | "accent">>): FestiveMessage => {
  const wide = g.wideImage ? { source: { uri: g.wideImage }, alt: g.imageText || g.title, ...WIDE } : null;
  return {
    title: g.title,
    body: g.body,
    button: g.button,
    picture: g.image ? { source: { uri: g.image }, alt: g.imageText, ...GREETING_PICTURE } : wide,
    wide,
    accent: accentOf(g.accent),
    badge: { label: announcementBadge(g), logo: g.sponsor?.logo ?? null, sponsored: g.kind === "sponsored" },
  };
};

const isWide = (p: { width: number; height: number }) => p.width > p.height;
/** The picture for a wide place: the wide one, or a main one that's wide. */
export const widePicture = (m: FestiveMessage) => m.wide ?? (m.picture && isWide(m.picture) ? m.picture : null);

/** Its colours, corner to corner, filling whatever it sits in. */
export function AccentFill({ accent }: { accent: AnnouncementAccent }) {
  const id = `accent-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [a, b, c] = ACCENT[accent].ring;
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={a} />
          <Stop offset="0.5" stopColor={b} />
          <Stop offset="1" stopColor={c} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

/** Who it's from, above the title: a megaphone in its colours for ours; the sponsor's logo, or a shop, for theirs. */
export function AnnouncementBadge({ badge, accent }: { badge: NonNullable<FestiveMessage["badge"]>; accent: AnnouncementAccent }) {
  const t = useTheme();
  return (
    <View style={[styles.badge, { backgroundColor: t.colors.muted }]}>
      {badge.logo ? (
        <Image source={{ uri: badge.logo }} style={styles.badgeMark} contentFit="cover" accessible={false} />
      ) : (
        // Never our mark on someone else's message.
        <View style={[styles.badgeMark, badge.sponsored && { backgroundColor: "#6b7280" }]}>
          {badge.sponsored ? null : <AccentFill accent={accent} />}
          {badge.sponsored ? <Store size={12} color="#fff" strokeWidth={2.4} /> : <Megaphone size={12} color="#fff" strokeWidth={2.4} />}
        </View>
      )}
      <Text variant="caption" numberOfLines={1} style={[styles.badgeText, { color: t.colors.mutedForeground, fontFamily: t.fonts.bold }]}>
        {badge.label}
      </Text>
    </View>
  );
}

/** The close button over the top of a card: dark glass, readable on any picture. */
export function CloseDisc({ onClose, style }: { onClose: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={4} style={[styles.closeTouch, style]}>
      <View style={styles.closeDisc}>
        <X size={19} color="#fff" strokeWidth={2.6} />
      </View>
    </Pressable>
  );
}

/** A band in its colours for one without a picture. */
export function WordsBand({ accent, style, small = false }: { accent: AnnouncementAccent; style?: StyleProp<ViewStyle>; small?: boolean }) {
  return (
    <View style={[styles.band, style]} accessible={false}>
      <AccentFill accent={accent} />
      <View style={[styles.bubble, small ? styles.bubbleSmallA : styles.bubbleA]} />
      <View style={[styles.bubble, small ? styles.bubbleSmallB : styles.bubbleB]} />
      <View style={[styles.bandDisc, small && styles.bandDiscSmall]}>
        <Megaphone size={small ? 18 : 28} color={ACCENT[accent].button} strokeWidth={2.2} />
      </View>
    </View>
  );
}

/** The picture across the top of a card, or the band. `shape`: which one goes there. */
export function AnnouncementPicture({ message, shape, width, bandHeight = 112 }: { message: FestiveMessage; shape: "tall" | "wide"; width: number; bandHeight?: number }) {
  const wide = widePicture(message);
  const picture = shape === "wide" ? (wide ?? message.picture) : (message.picture ?? wide);
  if (!picture) return <WordsBand accent={message.accent ?? "brand"} style={{ height: bandHeight }} />;
  return <Image source={picture.source} style={{ width, height: Math.round((width * picture.height) / picture.width) }} contentFit="cover" accessibilityLabel={picture.alt} />;
}

/** Who it's from, its title and its words, in the middle. */
export function AnnouncementWords({ message }: { message: FestiveMessage }) {
  const t = useTheme();
  return (
    <View style={styles.wordsBlock}>
      {message.badge ? <AnnouncementBadge badge={message.badge} accent={message.accent ?? "brand"} /> : null}
      <Text style={[styles.title, { fontFamily: t.fonts.bold }]} accessibilityRole="header">
        {message.title}
      </Text>
      <Text tone="muted" style={styles.body}>
        {message.body}
      </Text>
    </View>
  );
}

/** Its one button, in its colours, and "Not now". */
export function AnnouncementActions({ message, onPress, onClose }: { message: FestiveMessage; onPress: () => void; onClose: () => void }) {
  const t = useTheme();
  return (
    <View style={styles.actions}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={message.button} style={({ pressed }) => [styles.button, { backgroundColor: ACCENT[message.accent ?? "brand"].button }, pressed && { opacity: 0.85 }]}>
        <Text style={[styles.buttonText, { fontFamily: t.fonts.bold }]}>{message.button}</Text>
        <ArrowRight size={20} color="#fff" strokeWidth={2.4} />
      </Pressable>
      <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.notNow, pressed && { backgroundColor: t.colors.muted }]}>
        <Text variant="label" tone="muted">
          Not now
        </Text>
      </Pressable>
    </View>
  );
}

/** A strip at the top of the feed: a thin ring in its colours, the picture small (or a tile), the words, a link, and a close. */
export function FestiveStrip({ message, onClose, onPress }: { message: FestiveMessage; onClose: () => void; onPress: () => void }) {
  const t = useTheme();
  const accent = message.accent ?? "brand";
  const wide = widePicture(message);
  const tall = message.picture && !isWide(message.picture) ? message.picture : null;
  // On a narrow phone a wide picture would be cut down to nothing: the tall one if there is one.
  const narrow = useWindowDimensions().width < 420;
  const picture = narrow && tall ? tall : (wide ?? message.picture);
  const link = t.scheme === "dark" ? ACCENT[accent].link.dark : ACCENT[accent].link.light;
  return (
    <View style={styles.stripRing}>
      <AccentFill accent={accent} />
      <View style={[styles.strip, { backgroundColor: t.colors.card }]}>
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${message.title}. ${message.body} ${message.button}`} style={({ pressed }) => [styles.stripRow, pressed && { opacity: 0.85 }]}>
          {picture ? (
            <Image source={picture.source} style={[styles.thumb, isWide(picture) ? (narrow ? styles.thumbSquare : styles.thumbWide) : styles.thumbTall]} contentFit="cover" accessibilityLabel={picture.alt} />
          ) : (
            <WordsBand accent={accent} small style={styles.thumbTile} />
          )}
          <View style={styles.flex}>
            {message.badge?.sponsored ? (
              <Text variant="caption" tone="muted" numberOfLines={1} style={[styles.sponsored, { fontFamily: t.fonts.bold }]}>
                {message.badge.label.toUpperCase()}
              </Text>
            ) : null}
            <Text style={{ fontFamily: t.fonts.bold }} numberOfLines={2}>
              {message.title}
            </Text>
            <Text tone="muted" variant="caption" numberOfLines={2}>
              {message.body}
            </Text>
            {/* The arrow sits inline, so it stays with the last word when the words wrap. */}
            <Text variant="label" style={[styles.action, { color: link }]}>
              {message.button}{" "}
              <View style={styles.inlineArrow}>
                <ArrowRight size={15} color={link} />
              </View>
            </Text>
          </View>
        </Pressable>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${message.title}`} style={styles.stripClose}>
          <X size={18} color={t.colors.mutedForeground} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * A sheet from the bottom, the app's own (shared/ui/bottom-sheet: Reanimated, drag to close, still for
 * reduced motion) in a Modal, so it sits over the tab bar. A line in its colours under the handle, the wide
 * picture edge to edge, and the button with "Not now" always in sight at the bottom.
 */
export function FestiveSheet({ message, onClose, onPress }: { message: FestiveMessage; onClose: () => void; onPress: () => void }) {
  const { width } = useWindowDimensions();
  const [height, setHeight] = useState<number>();
  // The sheet sizes itself once, from the words and the buttons together: given the words first, it can
  // settle before the buttons are counted and end up too short.
  const [footer, setFooter] = useState(false);
  const accent = message.accent ?? "brand";
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={styles.flex}>
        <BottomSheet
          label={message.title}
          onClose={onClose}
          header={() => (
            <View style={styles.sheetEdge}>
              <AccentFill accent={accent} />
            </View>
          )}
          footer={
            <View style={styles.sheetFooter} onLayout={() => setFooter(true)}>
              <AnnouncementActions message={message} onPress={onPress} onClose={onClose} />
            </View>
          }
          minOpen={0}
          // Opens to show it whole (on a short phone too), never past the top.
          maxOpen={0.9}
          contentHeight={footer ? height : undefined}
        >
          <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
            <AnnouncementPicture message={message} shape="wide" width={width} />
            <AnnouncementWords message={message} />
            <CloseDisc onClose={onClose} style={styles.sheetClose} />
          </View>
        </BottomSheet>
      </GestureHandlerRootView>
    </Modal>
  );
}

// ── The strip's place ─────────────────────────────────────────────────────
// The announcement is fetched once for the whole app (greeting-popup.tsx); a strip belongs on the feed, so
// it's handed over here and the feed shows it (festive-slot.tsx).

type StripGreeting = { greeting: Greeting; onClose: () => void; onPress: () => void } | null;
let strip: StripGreeting = null;
const listeners = new Set<() => void>();

export function showGreetingStrip(next: StripGreeting): void {
  strip = next;
  listeners.forEach((l) => l());
}

export const useGreetingStrip = (): StripGreeting =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => strip,
    () => strip,
  );

const styles = StyleSheet.create({
  flex: { flex: 1 },
  badge: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "center", maxWidth: "100%", borderRadius: 999, paddingVertical: 4, paddingLeft: 4, paddingRight: 10 },
  badgeMark: { width: 20, height: 20, borderRadius: 10, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  badgeText: { fontSize: 12, lineHeight: 16, flexShrink: 1 },
  closeTouch: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center" },
  closeDisc: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  band: { overflow: "hidden", alignItems: "center", justifyContent: "center" },
  bubble: { position: "absolute", borderRadius: 999 },
  bubbleA: { width: 112, height: 112, top: -32, left: -24, backgroundColor: "rgba(255,255,255,0.15)" },
  bubbleB: { width: 128, height: 128, bottom: -40, right: -16, backgroundColor: "rgba(255,255,255,0.1)" },
  bubbleSmallA: { width: 40, height: 40, top: -12, left: -10, backgroundColor: "rgba(255,255,255,0.15)" },
  bubbleSmallB: { width: 44, height: 44, bottom: -16, right: -12, backgroundColor: "rgba(255,255,255,0.1)" },
  bandDisc: { width: 56, height: 56, borderRadius: 28, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", elevation: 6, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  bandDiscSmall: { width: 34, height: 34, borderRadius: 17 },
  wordsBlock: { paddingHorizontal: 22, paddingTop: 18, gap: 8, alignItems: "center" },
  title: { fontSize: 21, lineHeight: 28, textAlign: "center", marginTop: 4 },
  body: { fontSize: 15, lineHeight: 22, textAlign: "center" },
  actions: { alignSelf: "stretch", gap: 2 },
  button: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 26, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonText: { color: "#fff", fontSize: 16, lineHeight: 22, textAlign: "center", flexShrink: 1 },
  notNow: { minHeight: MIN_TOUCH, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  stripRing: { borderRadius: 18, padding: 1.5, overflow: "hidden" },
  strip: { borderRadius: 16.5, overflow: "hidden" },
  stripRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, paddingRight: MIN_TOUCH },
  thumb: { borderRadius: 12 },
  thumbTall: { width: 56, aspectRatio: GREETING_PICTURE.width / GREETING_PICTURE.height },
  thumbWide: { width: 112, aspectRatio: 2 },
  thumbSquare: { width: 64, aspectRatio: 1 },
  thumbTile: { width: 56, height: 56, borderRadius: 12 },
  sponsored: { fontSize: 11, lineHeight: 14, letterSpacing: 0.4 },
  action: { marginTop: 4 },
  inlineArrow: { transform: [{ translateY: 2 }] },
  stripClose: { position: "absolute", top: 0, right: 0, width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center" },
  sheetEdge: { height: 4, marginTop: 4, overflow: "hidden" },
  sheetFooter: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
  sheetClose: { position: "absolute", top: 4, right: 4 },
});
