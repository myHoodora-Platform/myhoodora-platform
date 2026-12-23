import { errorMessage } from "@myhoodora/api-contract/errors";
import { Search, ShieldCheck, Users, X } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { useRouter } from "@/core/navigation/use-router";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { AppScreen, useScreenInsets } from "@/shared/ui/app-screen";
import { Avatar } from "@/shared/ui/avatar";
import { EmptyState, ErrorState } from "@/shared/ui/states";
import { Text } from "@/shared/ui/text";
import { useToast } from "@/shared/ui/toast";
import { startConversation } from "./chat-api";
import { type NeighbourRow, useNeighbourRows } from "./use-neighbour-rows";

/**
 * `/inbox/new`: write to any neighbour. The people you've talked to lately, then everyone in
 * your Hood, A to Z; type a name to search. Opens your existing chat with them if there is one.
 */
export function NewMessageScreen() {
  return (
    <AppScreen title="New message" fallback="/inbox" canvas={false}>
      <NewMessage />
    </AppScreen>
  );
}

/** Inside AppScreen, so it can read how far to clear the header (useScreenInsets). */
function NewMessage() {
  const t = useTheme();
  const insets = useScreenInsets();
  const user = useSignedInUser();
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const list = useNeighbourRows(text, 5);

  const open = async (p: NeighbourRow) => {
    if (opening) return;
    setOpening(p.uid);
    try {
      const convo = await startConversation(user, p.uid);
      // Back from the chat comes to Messages, not here.
      router.replace(`/inbox/${convo._id}`);
    } catch (err) {
      toast(errorMessage(err), "error");
      setOpening(null);
    }
  };

  return (
    <>
      {/* The "To:" box stays put above the results; only the results scroll. */}
      <View style={{ paddingTop: insets.top + 12 }}>
        <View style={styles.header}>
            <View style={[styles.box, { backgroundColor: t.colors.muted }]}>
              <Text variant="label" tone="muted">
                To:
              </Text>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="A neighbour's name"
                placeholderTextColor={t.colors.mutedForeground}
                autoCorrect={false}
                accessibilityLabel="Who to message: a neighbour's name"
                style={[styles.input, { color: t.colors.foreground, fontFamily: t.fonts.regular }]}
              />
              {list.fetching ? <ActivityIndicator size="small" color={t.colors.primary} /> : text ? (
                <Pressable onPress={() => setText("")} accessibilityRole="button" accessibilityLabel="Clear" hitSlop={10}>
                  <X size={18} color={t.colors.mutedForeground} />
                </Pressable>
              ) : (
                <Search size={18} color={t.colors.mutedForeground} />
              )}
            </View>
            {!list.searching ? (
              <Pressable onPress={() => router.push("/inbox/new-group")} accessibilityRole="button" style={({ pressed }) => [styles.newGroup, { backgroundColor: pressed ? t.colors.muted : "transparent" }]}>
                <View style={[styles.newGroupIcon, { backgroundColor: t.colors.primary }]}>
                  <Users size={20} color={t.colors.primaryForeground} />
                </View>
                <Text variant="label">New group</Text>
              </Pressable>
            ) : null}
          </View>
      </View>
      <FlatList
        data={list.rows}
        keyExtractor={(r) => r.key}
        onEndReached={list.more}
        onEndReachedThreshold={0.6}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={styles.flex}
        contentContainerStyle={[styles.grow, { paddingBottom: insets.bottom + 24 }]}
        renderItem={({ item: row }) => {
          if ("heading" in row)
            return (
              <Text variant="caption" tone="muted" style={styles.section} accessibilityRole="header">
                {row.heading}
              </Text>
            );
          const item = row.person;
          return (
          <Pressable
            onPress={() => void open(item)}
            disabled={!!opening}
            accessibilityRole="button"
            accessibilityLabel={`Message ${item.displayName}`}
            style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.colors.muted : "transparent", opacity: opening && opening !== item.uid ? 0.5 : 1 }]}
          >
            <Avatar name={item.displayName} photoURL={item.photoURL} size={44} />
            <View style={styles.flex}>
              <View style={styles.inline}>
                <Text variant="label" numberOfLines={1} style={styles.shrink}>
                  {item.displayName}
                </Text>
                {item.verified ? <ShieldCheck size={15} color={t.colors.success} accessibilityLabel="Verified neighbour" /> : null}
              </View>
              {item.line ? (
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {item.line}
                </Text>
              ) : null}
            </View>
            {opening === item.uid ? <ActivityIndicator color={t.colors.primary} /> : null}
          </Pressable>
          );
        }}
        ListEmptyComponent={
          list.failed ? (
            <ErrorState error={list.failed} onRetry={list.retry} title="Couldn't load your neighbours" />
          ) : !list.settled ? null : list.searching ? (
            <EmptyState title={`No neighbours called “${list.q}”`} body="You can message verified neighbours in your neighbourhood, and sellers from their listing." />
          ) : (
            <EmptyState title="Nobody here yet" body="Neighbours in your Hood appear here once they've verified their address." />
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  grow: { flexGrow: 1 },
  header: { paddingHorizontal: 16, gap: 10, marginBottom: 4 },
  box: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, paddingHorizontal: 14, minHeight: MIN_TOUCH },
  input: { flex: 1, fontSize: 16, paddingVertical: 8 },
  section: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, fontWeight: "600" },
  newGroup: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6, borderRadius: 12, minHeight: MIN_TOUCH + 8 },
  newGroupIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: MIN_TOUCH + 16 },
});
