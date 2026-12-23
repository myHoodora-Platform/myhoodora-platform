import AsyncStorage from "@react-native-async-storage/async-storage";
import { NO_ASKS, type AskMoment, type AskState } from "@myhoodora/api-contract/push";

/**
 * Good moments to ask for notifications (contract §60): right after someone posts, comments, sends a
 * message, RSVPs or joins a group. Features call `askForNotifications` after it worked; the sheet in
 * features/notifications decides whether to ask (rules in @myhoodora/api-contract/push).
 */
type Listener = (moment: AskMoment) => void;
const listeners = new Set<Listener>();

export function askForNotifications(moment: AskMoment): void {
  for (const l of listeners) l(moment);
}

/** For an API call's `.then`: once it worked, it's a good moment. Passes the result through. */
export function asked(moment: AskMoment) {
  return <T,>(result: T): T => {
    askForNotifications(moment);
    return result;
  };
}

export function onAskMoment(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const KEY = "push.ask.v1";
/** The feed card's "Not now" from before asking at moments: it counts as one ask. */
const OLD_DISMISSED_KEY = "push.prompt.dismissed";

export async function readAskState(): Promise<AskState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<AskState>;
      return { asks: Number(s.asks) || 0, lastAskAt: typeof s.lastAskAt === "number" ? s.lastAskAt : null };
    }
    return (await AsyncStorage.getItem(OLD_DISMISSED_KEY)) === "1" ? { asks: 1, lastAskAt: 0 } : NO_ASKS;
  } catch {
    return NO_ASKS;
  }
}

export async function saveAskState(state: AskState): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => undefined);
}
