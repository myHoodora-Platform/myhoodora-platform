import { afterAsking, NO_ASKS, shouldAsk, type AskState } from "@myhoodora/api-contract/push";
import { useEffect, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { reportError } from "@/core/monitoring/monitoring";
import { readAskState, saveAskState } from "@/core/push/ask-moment";
import { pushPermission, registerPush, requestPushPermission, type PushPermission } from "@/core/push/push";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/layout";
import { Text } from "@/shared/ui/text";

/**
 * The feed's card, for someone never asked on this phone. After that, notifications are asked for at
 * good moments instead (notification-ask.tsx), and "Not now" here counts as one of those asks. The
 * More screen always offers it again.
 */
export function PushPrompt() {
  const user = useSignedInUser();
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [state, setState] = useState<AskState | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    void Promise.all([pushPermission(), readAskState()]).then(([p, s]) => {
      setPermission(p);
      setState(s);
      setShow(s.asks === 0 && shouldAsk(p, s, Date.now()));
    });
  }, []);

  if (!permission || !state || !show) return null;

  const enable = async () => {
    setBusy(true);
    void saveAskState(afterAsking(state, Date.now()));
    try {
      const result = await requestPushPermission();
      setPermission(result);
      if (result === "granted") await registerPush(user);
    } catch (err) {
      reportError(err, "push-enable");
    } finally {
      setBusy(false);
      setShow(false);
    }
  };

  const notNow = () => {
    const next = afterAsking(state ?? NO_ASKS, Date.now());
    setState(next);
    setShow(false);
    void saveAskState(next);
  };

  return (
    <Card>
      <Text variant="heading">Hear about urgent alerts</Text>
      <Text tone="muted">Get a notification when neighbours post a safety alert, reply to you or message you. You can change this any time in Settings.</Text>
      <View style={styles.row}>
        <Button label="Turn on" onPress={enable} loading={busy} style={styles.flex} />
        <Button label="Not now" variant="ghost" onPress={notNow} style={styles.flex} />
      </View>
    </Card>
  );
}

/** For the More screen: the current state, and the way to change it. */
export function usePushSetting() {
  const user = useSignedInUser();
  const [permission, setPermission] = useState<PushPermission | null>(null);
  useEffect(() => {
    void pushPermission().then(setPermission);
  }, []);
  const change = async () => {
    // Once denied, only the system Settings app can turn it back on.
    if (permission === "denied") return Linking.openSettings();
    const result = await requestPushPermission();
    setPermission(result);
    if (result === "granted") await registerPush(user);
  };
  return { permission, change };
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  flex: { flex: 1 },
});
