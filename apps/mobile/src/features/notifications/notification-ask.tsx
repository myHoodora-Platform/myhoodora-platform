import { afterAsking, ASK_WORDS, shouldAsk, type AskMoment } from "@myhoodora/api-contract/push";
import { BellRing } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { reportError } from "@/core/monitoring/monitoring";
import { onAskMoment, readAskState, saveAskState } from "@/core/push/ask-moment";
import { pushPermission, registerPush, requestPushPermission } from "@/core/push/push";
import { useTheme } from "@/shared/theme/theme";
import { Button } from "@/shared/ui/button";
import { Sheet } from "@/shared/ui/sheet";
import { Text } from "@/shared/ui/text";

/** Long enough for the composer or keyboard to close first, so the sheet doesn't fight the screen. */
const SHOW_AFTER_MS = 900;

/**
 * Asks for notifications right after something a notification would follow up on (contract §60), in
 * that moment's words, before the system prompt (which iOS shows only once). "Not now" waits for a
 * later moment, at least a week on, three times at most. Mounted once in the signed-in app.
 */
export function NotificationAskHost() {
  const user = useSignedInUser();
  const t = useTheme();
  const [moment, setMoment] = useState<AskMoment | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(
    () =>
      onAskMoment((m) => {
        if (pending.current) return;
        pending.current = true;
        void (async () => {
          try {
            const [permission, state] = await Promise.all([pushPermission(), readAskState()]);
            const now = Date.now();
            if (!shouldAsk(permission, state, now)) return;
            await saveAskState(afterAsking(state, now));
            await new Promise((r) => setTimeout(r, SHOW_AFTER_MS));
            setMoment(m);
          } catch (err) {
            reportError(err, "push-ask");
          } finally {
            pending.current = false;
          }
        })();
      }),
    [],
  );

  const close = () => setMoment(null);
  const enable = async () => {
    setBusy(true);
    try {
      if ((await requestPushPermission()) === "granted") await registerPush(user);
    } catch (err) {
      reportError(err, "push-enable");
    } finally {
      setBusy(false);
      close();
    }
  };

  const words = moment ? ASK_WORDS[moment] : null;
  return (
    <Sheet visible={!!words} title={words?.title ?? ""} onClose={close}>
      <View style={styles.body}>
        <View style={[styles.icon, { backgroundColor: t.colors.muted }]}>
          <BellRing size={26} color={t.colors.primary} />
        </View>
        <Text tone="muted" style={styles.center}>
          {words?.body}
        </Text>
        <Text variant="caption" tone="muted" style={styles.center}>
          You choose which ones in Settings → Notifications.
        </Text>
        <Button label="Turn on notifications" onPress={() => void enable()} loading={busy} />
        <Button label="Not now" variant="ghost" onPress={close} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, paddingTop: 4, paddingBottom: 4 },
  icon: { alignSelf: "center", width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
});
