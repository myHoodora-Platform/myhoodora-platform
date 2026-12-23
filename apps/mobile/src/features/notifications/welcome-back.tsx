import AsyncStorage from "@react-native-async-storage/async-storage";
import { isWelcomeBack } from "@myhoodora/api-contract/push";
import { type Href } from "expo-router";
import { Image } from "expo-image";
import { X } from "lucide-react-native";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "@/core/navigation/use-router";
import { useTheme } from "@/shared/theme/theme";
import { Button } from "@/shared/ui/button";
import { Text } from "@/shared/ui/text";
import { useNotifications } from "./use-notifications";

const APP_ICON = require("../../../assets/images/mascot-256.png");

const LAST_VISIT_KEY = "visit.last";
/** Unread ones shown by name; the rest are a count. */
const SHOWN = 3;

/** Read once per launch: the visit before this one, then this one is remembered. */
let previousVisit: Promise<number | null> | null = null;
function previousVisitAt(): Promise<number | null> {
  previousVisit ??= (async () => {
    const raw = await AsyncStorage.getItem(LAST_VISIT_KEY).catch(() => null);
    await AsyncStorage.setItem(LAST_VISIT_KEY, String(Date.now())).catch(() => undefined);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  })();
  return previousVisit;
}
let closedThisLaunch = false;

/**
 * "Welcome back" at the top of the feed (contract §60): after three days or more away, what arrived
 * meanwhile, from the same notifications list as the bell. Only when something is unread; closed for
 * the rest of this launch.
 */
export function WelcomeBack({ otherwise = null }: { /** Shown instead when there's no welcome back (one card above the feed at most). */ otherwise?: ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  const { data } = useNotifications();
  const [back, setBack] = useState(false);
  const [closed, setClosed] = useState(closedThisLaunch);

  useEffect(() => {
    void previousVisitAt().then((at) => setBack(isWelcomeBack(at, Date.now())));
  }, []);

  const unread = (data ?? []).filter((n) => !n.read);
  if (!back || closed || !unread.length) return <>{otherwise}</>;
  const close = () => {
    closedThisLaunch = true;
    setClosed(true);
  };
  const more = unread.length - SHOWN;

  return (
    <View style={[styles.card, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>
      <View style={styles.head}>
        <Image source={APP_ICON} style={[styles.icon, { borderColor: t.colors.border }]} contentFit="cover" accessibilityIgnoresInvertColors />
        <Text variant="label" style={styles.flex}>
          Welcome back
        </Text>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
          <X size={18} color={t.colors.mutedForeground} />
        </Pressable>
      </View>
      <Text variant="caption" tone="muted">
        {unread.length === 1 ? "While you were away, 1 thing happened for you:" : `While you were away, ${unread.length} things happened for you:`}
      </Text>
      {unread.slice(0, SHOWN).map((n) => (
        <Text key={n._id} variant="caption" numberOfLines={2}>
          • {n.title}
        </Text>
      ))}
      {more > 0 ? (
        <Text variant="caption" tone="muted">
          {`and ${more} more`}
        </Text>
      ) : null}
      <Button
        label="See what you missed"
        variant="secondary"
        onPress={() => {
          close();
          router.push("/notifications" as Href);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, backgroundColor: "#fff" },
  card: { borderRadius: 20, padding: 16, gap: 8, borderWidth: 1 },
});
