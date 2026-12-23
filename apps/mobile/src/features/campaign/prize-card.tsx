import { PRIZE_NOTE, type CampaignPrize } from "@myhoodora/api-contract/campaigns";
import { ChevronDown, ChevronUp, Ticket } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { Text } from "@/shared/ui/text";

const INK = "#1c1416";

/** What can be won, and how winners are chosen (the web's PrizeCard). */
export function PrizeCard({ prize }: { prize: CampaignPrize }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ticket size={24} color={INK} />
        <View style={styles.flex}>
          <Text variant="label" style={styles.ink}>
            Stand a chance to win
          </Text>
          <Text style={[styles.what, styles.ink, { fontFamily: t.fonts.bold }]}>{prize.what}</Text>
        </View>
      </View>
      <View style={styles.line} />
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.toggle}>
        <Text variant="label" style={[styles.ink, styles.flex]}>
          How winners are chosen
        </Text>
        <Chevron size={20} color={INK} />
      </Pressable>
      {open ? (
        <View style={styles.rules}>
          <Text style={[styles.ink, styles.rule]}>{prize.rules}</Text>
          <Text variant="caption" style={styles.ink}>
            {PRIZE_NOTE}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, backgroundColor: "#f9b616" },
  head: { flexDirection: "row", gap: 12, padding: 16 },
  flex: { flex: 1 },
  ink: { color: INK },
  what: { fontSize: 20, lineHeight: 26, marginTop: 2 },
  line: { borderTopWidth: 2, borderStyle: "dashed", borderColor: "rgba(28,20,22,0.3)" },
  toggle: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", paddingHorizontal: 16 },
  rules: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  rule: { fontSize: 14, lineHeight: 21 },
});
