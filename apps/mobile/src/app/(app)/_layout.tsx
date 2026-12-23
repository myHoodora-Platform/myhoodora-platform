import { Stack } from "expo-router";
import { PromptHost } from "@/features/feedback/prompt-host";
import { GreetingPopup } from "@/features/greetings/greeting-popup";
import { NotificationAskHost } from "@/features/notifications";
import { SeasonOverlay } from "@/features/season/season-overlay";
import { useLiveUpdates } from "@/features/live/use-live-updates";
import { TourProvider } from "@/features/tour/tour-provider";
import { useTheme } from "@/shared/theme/theme";
// Loaded with the signed-in app so logout always clears unsent chat drafts, even ones from an earlier visit.
import "@/features/chat/drafts";

/** Everything signed in: the tabs, and the screens opened from them (with a back button). */
export default function AppLayout() {
  const t = useTheme();
  // One live connection for everything signed in (contract §19).
  useLiveUpdates();
  return (
    <TourProvider>
    <Stack
      // Every screen draws its own header (AppScreen), so they all look and behave the same.
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.colors.canvas } }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="compose" options={{ presentation: "modal" }} />
      <Stack.Screen name="sell" options={{ presentation: "modal" }} />
      <Stack.Screen name="groups/new" options={{ presentation: "modal" }} />
      <Stack.Screen name="g/[id]/edit" options={{ presentation: "modal" }} />
      {/* Comments slide up over the screen that opened them; the sheet draws itself (shared/ui/bottom-sheet). */}
      <Stack.Screen name="p/[id]/comments" options={{ presentation: "transparentModal", animation: "none", contentStyle: { backgroundColor: "transparent" } }} />
    </Stack>
    {/* Feedback prompts admins send, shown over whatever is open (features/feedback). */}
    <PromptHost />
    {/* Christmas, New Year and other greetings staff schedule, once each (features/greetings). */}
    <GreetingPopup />
    {/* Christmas lights, sparkles or fireworks during a festive season (features/season); never blocks a tap. */}
    <SeasonOverlay />
    {/* "Turn on notifications?" right after a post, comment, message, RSVP or group join (features/notifications). */}
    <NotificationAskHost />
    </TourProvider>
  );
}
