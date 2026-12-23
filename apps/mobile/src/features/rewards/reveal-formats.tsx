import { wheelLabels, wheelTurn, type RewardOutcomeView, type RewardPlayView } from "@myhoodora/api-contract/rewards";
import { Gift } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import Svg, { Circle, G, Path, Text as SvgText } from "react-native-svg";
import { useReducedMotion } from "@/shared/hooks/use-reduced-motion";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { Button } from "@/shared/ui/button";
import { Text } from "@/shared/ui/text";

/**
 * The three ways to open today's surprise (contract §57, the web's reveal-formats). Each asks the server
 * first (`reveal`) and only then shows what it picked: nothing here chooses or nudges the result.
 */
export interface FormatProps {
  outcomes: RewardOutcomeView[];
  reveal: () => Promise<RewardPlayView | null>;
  onDone: (play: RewardPlayView) => void;
}

const SLICES = ["#b3202a", "#0b7a3b", "#c8891a", "#7a1c4e", "#1f6f8b", "#5a3e9b"];
const GREEN = "#0b7a3b";

// ── Wheel ──────────────────────────────────────────────────────────────────

export function Wheel({ outcomes, reveal, onDone }: FormatProps) {
  const t = useTheme();
  const still = useReducedMotion();
  const turn = useSharedValue(0);
  const [busy, setBusy] = useState(false);
  const n = Math.max(outcomes.length, 1);
  const slice = 360 / n;
  const labels = wheelLabels(outcomes.map((o) => o.label));
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));

  async function spin() {
    setBusy(true);
    const play = await reveal();
    if (!play) return setBusy(false);
    const to = wheelTurn(outcomes.findIndex((o) => o.key === play.outcome.key), n);
    if (still) {
      turn.value = to % 360;
      onDone(play);
    } else {
      turn.value = withTiming(to, { duration: 3600, easing: Easing.bezier(0.12, 0.8, 0.2, 1) }, (fin) => {
        if (fin) runOnJS(onDone)(play);
      });
    }
  }

  const r = 100;
  const point = (deg: number) => [r + r * Math.sin((deg * Math.PI) / 180), r - r * Math.cos((deg * Math.PI) / 180)];
  return (
    <View style={styles.center}>
      <View style={styles.wheelBox}>
        <View style={[styles.pointer, { borderTopColor: t.colors.foreground }]} />
        <Animated.View style={[styles.fill, spinStyle]} accessible accessibilityLabel={`A wheel with ${outcomes.map((o) => o.label).join(", ")}`}>
          <Svg viewBox="0 0 200 200" width="100%" height="100%">
            {outcomes.map((o, i) => {
              const [x1, y1] = point(i * slice);
              const [x2, y2] = point((i + 1) * slice);
              const l = labels[i]!;
              return (
                <G key={o.key}>
                  <Path d={`M100 100 L${x1} ${y1} A100 100 0 ${slice > 180 ? 1 : 0} 1 ${x2} ${y2} Z`} fill={SLICES[i % SLICES.length]} stroke="#fff" strokeWidth={1.5} />
                  {l.lines.map((line, k) => (
                    <SvgText key={k} x={l.x} y={100 + l.fontSize * (0.35 + (k - (l.lines.length - 1) / 2) * 1.1)} fill="#fff" fontSize={l.fontSize} fontWeight="700" textAnchor={l.anchor} transform={`rotate(${l.rotate} 100 100)`}>
                      {line}
                    </SvgText>
                  ))}
                </G>
              );
            })}
            <Circle cx="100" cy="100" r="16" fill="#fff" stroke="#e5e5e5" />
          </Svg>
        </Animated.View>
      </View>
      <Button label={busy ? "Spinning…" : "Spin"} onPress={() => void spin()} disabled={busy} style={styles.action} />
    </View>
  );
}

// ── Scratch card ───────────────────────────────────────────────────────────

const COLS = 6;
const ROWS = 4;
const ALL = Array.from({ length: COLS * ROWS }, (_, i) => i);

/** Rub the tiles away with a finger. The result is asked for at the first touch and sits under them. */
export function ScratchCard({ reveal, onDone }: FormatProps) {
  const t = useTheme();
  const [play, setPlay] = useState<RewardPlayView | null>(null);
  const [gone, setGone] = useState<Set<number>>(new Set());
  const size = useRef({ w: 1, h: 1 });
  const asking = useRef(false);
  const finished = useRef(false);

  async function start() {
    if (asking.current || play) return play;
    asking.current = true;
    const p = await reveal();
    asking.current = false;
    if (p) setPlay(p);
    return p;
  }

  function rub(e: GestureResponderEvent) {
    if (!play) return void start();
    const { locationX: x, locationY: y } = e.nativeEvent;
    const c = Math.floor((x / size.current.w) * COLS);
    const r = Math.floor((y / size.current.h) * ROWS);
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return;
    const i = r * COLS + c;
    setGone((g) => (g.has(i) ? g : new Set(g).add(i)));
  }

  // Once half is rubbed off, clear the rest and move on. The timer lives in a ref: clearing the tiles
  // re-runs this effect, which must not cancel it.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  useEffect(() => {
    if (play && !finished.current && gone.size >= ALL.length / 2) {
      finished.current = true;
      setGone(new Set(ALL));
      timer.current = setTimeout(() => onDone(play), 350);
    }
  }, [gone, play, onDone]);

  return (
    <View style={styles.center}>
      <View
        style={[styles.card, { borderColor: t.colors.border, backgroundColor: t.colors.card }]}
        onLayout={(e: LayoutChangeEvent) => (size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={rub}
        onResponderMove={rub}
        accessibilityRole="button"
        accessibilityLabel="Scratch card. Rub to reveal, or use the button below."
      >
        <View style={styles.under} pointerEvents="none">
          {play ? (
            <>
              <Text variant="heading" style={styles.centerText}>
                {play.outcome.label}
              </Text>
              <Text variant="caption" tone="muted" style={styles.centerText}>
                {play.outcome.description}
              </Text>
            </>
          ) : (
            <Text variant="caption" tone="muted">
              Rub to reveal
            </Text>
          )}
        </View>
        <View style={styles.tiles} pointerEvents="none">
          {ALL.map((i) => (
            <View key={i} style={[styles.tile, gone.has(i) && styles.tileGone]} />
          ))}
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={async () => {
          if (await start()) setGone(new Set(ALL));
        }}
        style={styles.textButton}
      >
        <Text variant="label" style={{ color: t.scheme === "dark" ? "#5fd38d" : GREEN }}>
          Reveal it all at once
        </Text>
      </Pressable>
    </View>
  );
}

// ── Gift boxes ─────────────────────────────────────────────────────────────

const BOX = ["#b3202a", GREEN, "#c8891a"];

/** Three boxes; whichever is tapped opens on what the server picked. The others stay shut. */
export function GiftBoxes({ reveal, onDone }: FormatProps) {
  const t = useTheme();
  const still = useReducedMotion();
  const [chosen, setChosen] = useState<number | null>(null);

  async function open(i: number) {
    if (chosen !== null) return;
    setChosen(i);
    const p = await reveal();
    if (!p) return setChosen(null);
    setTimeout(() => onDone(p), still ? 0 : 900);
  }

  return (
    <View style={styles.center}>
      <Text variant="caption" tone="muted">
        Pick one box.
      </Text>
      <View style={styles.boxes}>
        {[0, 1, 2].map((i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={`Box ${i + 1}`}
            accessibilityState={{ disabled: chosen !== null, selected: chosen === i }}
            disabled={chosen !== null}
            onPress={() => void open(i)}
            style={[styles.box, { backgroundColor: BOX[i] }, chosen === i && { borderColor: t.colors.foreground }, chosen !== null && chosen !== i && styles.dim]}
          >
            <Lid lifted={chosen === i} still={still} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Lid({ lifted, still }: { lifted: boolean; still: boolean }) {
  const y = useSharedValue(0);
  useEffect(() => {
    if (!still) y.value = withSpring(lifted ? -10 : 0, { stiffness: 260, damping: 14 });
  }, [lifted, still, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { rotate: `${y.value * 1.2}deg` }] }));
  return (
    <Animated.View style={style}>
      <Gift size={36} color="#fff" strokeWidth={1.8} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", gap: 16, width: "100%" },
  centerText: { textAlign: "center" },
  wheelBox: { width: "100%", maxWidth: 260, aspectRatio: 1 },
  fill: { width: "100%", height: "100%" },
  pointer: { position: "absolute", top: -6, alignSelf: "center", zIndex: 1, width: 0, height: 0, borderLeftWidth: 11, borderRightWidth: 11, borderTopWidth: 18, borderLeftColor: "transparent", borderRightColor: "transparent" },
  action: { width: "100%", maxWidth: 260 },
  card: { width: "100%", maxWidth: 300, aspectRatio: 1.5, borderRadius: 18, borderWidth: 1, overflow: "hidden" },
  under: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", padding: 16, gap: 4 },
  tiles: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row", flexWrap: "wrap" },
  tile: { width: `${100 / COLS}%`, height: `${100 / ROWS}%`, backgroundColor: "#d9a640", borderWidth: 0.5, borderColor: "#e9c86b" },
  tileGone: { opacity: 0 },
  textButton: { minHeight: MIN_TOUCH, justifyContent: "center", paddingHorizontal: 12 },
  boxes: { flexDirection: "row", gap: 12, width: "100%", maxWidth: 320 },
  box: { flex: 1, aspectRatio: 1, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "transparent" },
  dim: { opacity: 0.5 },
});
