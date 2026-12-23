import { announcementQuery, GREETING_PICTURE, layoutOf, type Greeting } from "@myhoodora/api-contract/greetings";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Dimensions, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { apiFetch } from "@/core/api/client";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { useRouter } from "@/core/navigation/use-router";
import { isAppRoute } from "@/core/push/push-routes";
import { promptStore } from "@/features/feedback/prompt-store";
import { useTour } from "@/features/tour/tour-provider";
import { useTheme } from "@/shared/theme/theme";
import { AccentFill, AnnouncementActions, AnnouncementPicture, AnnouncementWords, CloseDisc, FestiveSheet, greetingMessage, showGreetingStrip } from "./greeting-layouts";
import { setGreetingOpen } from "./greeting-open";

/** Each showing is remembered on its own: an announcement can come back (the API decides when). */
const seenKey = (g: Pick<Greeting, "key" | "showing">) => `greeting.seen.${g.key}${(g.showing ?? 1) > 1 ? `:${g.showing}` : ""}`;
/** The screen settles first. */
const SHOW_AFTER_MS = 1200;
const ASK_AGAIN_MS = 10 * 60_000;
/** Screens people open just to look around. Never over a chat or something being written. */
const CALM = /^\/(news-feed|for-sale|events|festive|groups|alerts|invite|notifications|more|search)?$/;
/** A strip lives at the top of the feed, so it waits for the feed. */
const FEED = /^\/(news-feed)?$/;

/**
 * An announcement (contract §54): a greeting, news from us, or a sponsor's. The API picks which and when
 * (at most one a day, three a week, none on someone's first day); here it waits for a calm screen, the tour
 * and any feedback prompt, with its picture already loaded. Waits for the tour and for a feedback prompt. As staff
 * chose (`layout`): a pop-up, a sheet from the bottom, or a strip handed to the feed.
 */
export function GreetingPopup() {
  const user = useSignedInUser();
  const path = usePathname();
  const { running: touring } = useTour();
  const [waiting, setWaiting] = useState<Greeting | null>(null);
  const [open, setOpen] = useState<Greeting | null>(null);
  const askedAt = useRef(0);

  useEffect(() => {
    let live = true;
    const ask = async () => {
      if (Date.now() - askedAt.current < ASK_AGAIN_MS) return;
      askedAt.current = Date.now();
      try {
        const { greeting } = await apiFetch<{ greeting: Greeting | null }>(user, `/greetings/current${announcementQuery("app")}`);
        if (!greeting || (await AsyncStorage.getItem(seenKey(greeting)))) return;
        // Its picture loaded first, so it never opens half-drawn; words only show straight away.
        const picture = pictureToLoad(greeting, Dimensions.get("window").height);
        if ((!picture || (await Image.prefetch(picture))) && live) setWaiting(greeting);
      } catch {
        // Offline, or an API from before greetings: the push and the feed still say it.
      }
    };
    void ask();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void ask();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, [user]);

  const router = useRouter();
  const strip = waiting ? layoutOf(waiting.layout) === "strip" : false;
  const calm = (strip ? FEED : CALM).test(path) && !touring;
  useEffect(() => {
    if (!waiting || !calm) return;
    const id = setInterval(() => {
      const prompt = promptStore.get();
      if (prompt && prompt.layout !== "feed") return;
      setWaiting(null);
      if (Date.parse(waiting.endsAt) <= Date.now()) return;
      if (layoutOf(waiting.layout) === "strip") {
        const g = waiting;
        showGreetingStrip({
          greeting: g,
          onClose: () => showGreetingStrip(null),
          onPress: () => {
            showGreetingStrip(null);
            void apiFetch(user, `/greetings/${g.key}/seen`, { method: "POST", json: { tapped: true } }).catch(() => undefined);
            if (isAppRoute(g.href)) router.push(g.href as never);
          },
        });
      } else {
        setOpen(waiting);
        setGreetingOpen(true);
      }
      void AsyncStorage.setItem(seenKey(waiting), "1").catch(() => undefined);
      void apiFetch(user, `/greetings/${waiting.key}/seen`, { method: "POST", json: {} }).catch(() => undefined);
    }, SHOW_AFTER_MS);
    return () => clearInterval(id);
  }, [waiting, calm, user, router]);
  useEffect(() => () => setGreetingOpen(false), []);

  if (!open) return null;
  const close = () => {
    setOpen(null);
    setGreetingOpen(false);
  };
  const press = () => {
    close();
    void apiFetch(user, `/greetings/${open.key}/seen`, { method: "POST", json: { tapped: true } }).catch(() => undefined);
    if (isAppRoute(open.href) && open.href !== path) router.push(open.href as never);
  };
  if (layoutOf(open.layout) === "sheet") return <FestiveSheet message={greetingMessage(open)} onClose={close} onPress={press} />;
  return <GreetingCard greeting={open} onClose={close} onPress={press} />;
}

/**
 * The pop-up: a ring in its colours round a card with its picture, who it's from, the words, the button and
 * "Not now". The tall picture only where it fits with the words under it; else the wide one, or a band.
 */
function GreetingCard({ greeting, onClose, onPress }: { greeting: Greeting; onClose: () => void; onPress: () => void }) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const message = greetingMessage(greeting);
  const shape = pictureShape(greeting, height);
  // Our pictures are never cropped, so on a short screen a tall one narrows the card to leave room for the words.
  const tall = GREETING_PICTURE.height / GREETING_PICTURE.width;
  const side = Math.round(Math.max(250, Math.min(width - 40, 400, shape === "tall" && message.picture ? (height - 300) / tall : 400)));
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(160)} style={[StyleSheet.absoluteFill, styles.dim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <Animated.View entering={ZoomIn.duration(220)} style={[styles.ring, { width: side + RING * 2, maxHeight: height - 48 }]} accessibilityViewIsModal>
          <AccentFill accent={message.accent ?? "brand"} />
          <View style={[styles.card, { backgroundColor: t.colors.card }]}>
            <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
              <AnnouncementPicture message={message} shape={shape} width={side} />
              <AnnouncementWords message={message} />
              <View style={styles.actions}>
                <AnnouncementActions message={message} onPress={onPress} onClose={onClose} />
              </View>
            </ScrollView>
            <CloseDisc onClose={onClose} style={styles.close} />
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

/** The tall picture on a tall phone; anywhere shorter, the wide one when there is one. */
const pictureShape = (g: Pick<Greeting, "image" | "wideImage">, height: number): "tall" | "wide" => (height >= TALL_SCREEN || !g.wideImage ? "tall" : "wide");
/** Which picture to load before showing it; null for words only. */
const pictureToLoad = (g: Pick<Greeting, "image" | "wideImage">, height: number) => (pictureShape(g, height) === "tall" ? (g.image ?? g.wideImage) : (g.wideImage ?? g.image)) ?? null;

const RING = 3;
const TALL_SCREEN = 700;

const styles = StyleSheet.create({
  dim: { backgroundColor: "rgba(8,16,13,0.62)", alignItems: "center", justifyContent: "center" },
  ring: { borderRadius: 30, padding: RING, overflow: "hidden", elevation: 16, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 28, shadowOffset: { width: 0, height: 12 } },
  card: { borderRadius: 30 - RING, overflow: "hidden", flexShrink: 1 },
  actions: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 10 },
  close: { position: "absolute", top: 6, right: 6 },
});
