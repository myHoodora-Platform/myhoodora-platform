import { Camera, Map, type CameraRef } from "@maplibre/maplibre-react-native";
import { LocateFixed, MapPin, Search, X } from "lucide-react-native";
import { useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { currentPosition, type Coords, type PositionProblem } from "@/core/location/location";
import { useKeyboardHeight } from "@/shared/hooks/use-keyboard-height";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { Text } from "@/shared/ui/text";
import { MAP_STYLE } from "./map-style";

/** How close a search result or "use my location" brings the map. */
const FOUND_ZOOM = 16;

export interface PinMapProps {
  /** Where the pin starts, and how close. */
  start: Coords;
  zoom: number;
  /** Map layers under the pin (alerts draw the Hood's boundary). */
  children?: ReactNode;
  /** A usable spot draws the pin in colour; an unusable one, greyed. */
  pinActive: boolean;
  onClose: () => void;
  closeLabel: string;
  searchPlaceholder: string;
  searchLabel: string;
  /** The line under the search box. */
  hint: string;
  /**
   * What was typed in the search box (3+ characters): where to move the map, or null when nothing was
   * found. The caller says what it found, in its own card.
   */
  onSearch: (query: string) => Promise<Coords | null>;
  /** "Use my location" was pressed: the caller clears its last message. */
  onLocateStart?: () => void;
  /** The phone couldn't give its location. */
  onLocateFailed: (reason: PositionProblem) => void;
  /** The map settled with the pin's tip on a new spot. */
  onMoved: (point: Coords) => void;
  /** The card at the bottom: what the spot is, and the button that uses it. */
  card: ReactNode;
}

/**
 * A full-screen map with a fixed pin in the middle: the map moves under the pin. Typing a street (or
 * landmark) finds it on the map, and "use my location" goes to the phone's position. Shared by the
 * alert place picker and onboarding's home pin; each brings its own layers, search and card.
 */
export function PinMap({ start, zoom, children, pinActive, onClose, closeLabel, searchPlaceholder, searchLabel, hint, onSearch, onLocateStart, onLocateFailed, onMoved, card }: PinMapProps) {
  const t = useTheme();
  const camera = useRef<CameraRef>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<"search" | "locate" | null>(null);
  // The card sits at the bottom: it rides above the keyboard (this is its own window, a Modal).
  const safe = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(safe.bottom, keyboardHeight.get()) + 12 }));

  const moveTo = (point: Coords) => camera.current?.easeTo({ center: [point.lng, point.lat], zoom: FOUND_ZOOM, duration: 500 });

  const search = async () => {
    const q = query.trim();
    if (q.length < 3 || busy) return;
    setBusy("search");
    try {
      const found = await onSearch(q);
      if (found) moveTo(found);
    } finally {
      setBusy(null);
    }
  };

  const locate = async () => {
    if (busy) return;
    setBusy("locate");
    onLocateStart?.();
    const res = await currentPosition();
    setBusy(null);
    if (res.ok) moveTo(res.coords);
    else onLocateFailed(res.reason);
  };

  return (
    <View style={[styles.flex, { backgroundColor: t.colors.background }]}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={MAP_STYLE[t.scheme === "dark" ? "dark" : "light"]}
        logo={false}
        attribution={false}
        compass={false}
        touchPitch={false}
        touchRotate={false}
        onRegionDidChange={(e) => onMoved({ lng: e.nativeEvent.center[0], lat: e.nativeEvent.center[1] })}
      >
        <Camera ref={camera} initialViewState={{ center: [start.lng, start.lat], zoom }} />
        {children}
      </Map>

      {/* The pin stays in the middle; the map moves under it. Its tip marks the spot. */}
      <View pointerEvents="none" style={styles.pinWrap}>
        <MapPin size={44} color={pinActive ? t.colors.destructive : t.colors.mutedForeground} fill={t.colors.card} strokeWidth={2.2} />
        <View style={[styles.pinShadow, { backgroundColor: t.colors.foreground }]} />
      </View>

      <SafeAreaView edges={["top"]} style={styles.top} pointerEvents="box-none">
        <View style={styles.topRow}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} style={[styles.round, { backgroundColor: t.colors.card }]}>
            <X size={22} color={t.colors.foreground} />
          </Pressable>
          <View style={[styles.search, { backgroundColor: t.colors.card }]}>
            <Search size={18} color={t.colors.mutedForeground} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => void search()}
              placeholder={searchPlaceholder}
              placeholderTextColor={t.colors.mutedForeground}
              returnKeyType="search"
              accessibilityLabel={searchLabel}
              style={[styles.searchInput, { color: t.colors.foreground, fontFamily: t.fonts.regular }]}
            />
            {busy === "search" ? <ActivityIndicator color={t.colors.primary} /> : null}
          </View>
        </View>
        <Text variant="caption" style={[styles.hint, { backgroundColor: t.colors.card, color: t.colors.foreground }]}>
          {hint}
        </Text>
      </SafeAreaView>

      <Animated.View style={[styles.bottom, lift]} pointerEvents="box-none">
        <Pressable
          onPress={() => void locate()}
          accessibilityRole="button"
          accessibilityLabel="Use my location"
          style={[styles.round, styles.locate, { backgroundColor: t.colors.card }]}
        >
          {busy === "locate" ? <ActivityIndicator color={t.colors.primary} /> : <LocateFixed size={22} color={t.colors.primary} />}
        </Pressable>
        <View style={[styles.card, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>{card}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The pin's tip (its bottom) sits on the map's centre.
  pinWrap: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", paddingBottom: 44 },
  pinShadow: { position: "absolute", top: "50%", width: 10, height: 4, borderRadius: 5, opacity: 0.25, marginTop: -2 },
  top: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 12, gap: 8 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  round: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: "center", justifyContent: "center", elevation: 3, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  search: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, paddingHorizontal: 14, minHeight: MIN_TOUCH, elevation: 3, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 8 },
  hint: { alignSelf: "center", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, overflow: "hidden" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 12, gap: 10 },
  locate: { alignSelf: "flex-end" },
  card: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 10 },
});
