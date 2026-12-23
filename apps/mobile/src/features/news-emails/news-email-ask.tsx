import { NEWS_EMAILS_DETAIL } from "@myhoodora/api-contract/news-emails";
import { Mail } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { tint, useTheme } from "@/shared/theme/theme";
import { Button } from "@/shared/ui/button";
import { Text } from "@/shared/ui/text";
import { useNewsEmails } from "./news-emails-api";

/** Asked once, with "No thanks" as easy as yes. Either answer ends it here and on the web; Settings can change it. */
export function NewsEmailAsk() {
  const t = useTheme();
  const { state, saving, set } = useNewsEmails("ask_card");
  if (!state || state.on || state.answered || !state.canTurnOn) return null;
  return (
    <View style={[styles.card, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: tint(t.colors.primary) }]}>
          <Mail size={20} color={t.colors.primary} />
        </View>
        <View style={styles.text}>
          <Text variant="label" style={styles.title}>
            Would you like news and greetings by email?
          </Text>
          <Text tone="muted" style={styles.detail}>
            {NEWS_EMAILS_DETAIL}
          </Text>
        </View>
      </View>
      <View style={styles.buttons}>
        <Button label="No thanks" variant="secondary" disabled={saving} onPress={() => set(false)} style={styles.button} />
        <Button label="Yes, email me" disabled={saving} onPress={() => set(true)} style={styles.button} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 14 },
  row: { flexDirection: "row", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16, lineHeight: 22 },
  detail: { fontSize: 14, lineHeight: 20 },
  buttons: { flexDirection: "row", gap: 10 },
  button: { flex: 1, paddingHorizontal: 8 },
});
