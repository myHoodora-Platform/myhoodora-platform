import { Check, Search, ShieldCheck, X } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { MIN_TOUCH, tint, useTheme } from "@/shared/theme/theme";
import { Avatar } from "@/shared/ui/avatar";
import { EmptyState, ErrorState } from "@/shared/ui/states";
import { Text } from "@/shared/ui/text";
import { useNeighbourRows } from "./use-neighbour-rows";

export interface PickedPerson {
  uid: string;
  displayName: string;
  photoURL?: string;
}

/**
 * Choose several neighbours (a new group, or people to add to one): people you've talked to
 * lately, then everyone in your Hood; or search by name. The chosen show as chips above; `exclude` (already in the group)
 * can't be chosen. Up to `max`.
 */
export function PeoplePicker({
  picked,
  onChange,
  max,
  exclude = [],
  header,
  paddingBottom = 24,
}: {
  picked: PickedPerson[];
  onChange: (p: PickedPerson[]) => void;
  max: number;
  exclude?: string[];
  header?: React.ReactNode;
  paddingBottom?: number;
}) {
  const t = useTheme();
  const [text, setText] = useState("");
  const list = useNeighbourRows(text, 5, exclude);
  const isPicked = (uid: string) => picked.some((p) => p.uid === uid);
  const toggle = (p: PickedPerson) => {
    if (isPicked(p.uid)) onChange(picked.filter((x) => x.uid !== p.uid));
    else if (picked.length < max) onChange([...picked, { uid: p.uid, displayName: p.displayName, photoURL: p.photoURL }]);
  };

  return (
    <>
      <View style={styles.top}>
        {header}
        {picked.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
            {picked.map((p) => (
              <Pressable key={p.uid} onPress={() => toggle(p)} accessibilityRole="button" accessibilityLabel={`Remove ${p.displayName}`} style={[styles.chip, { backgroundColor: tint(t.colors.primary, 0.1) }]}>
                <Avatar name={p.displayName} photoURL={p.photoURL} size={24} />
                <Text variant="caption" numberOfLines={1} style={styles.chipName}>
                  {p.displayName.split(" ")[0]}
                </Text>
                <X size={14} color={t.colors.mutedForeground} />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <View style={[styles.box, { backgroundColor: t.colors.muted }]}>
          <Search size={18} color={t.colors.mutedForeground} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Search neighbours by name"
            placeholderTextColor={t.colors.mutedForeground}
            autoCorrect={false}
            accessibilityLabel="Search neighbours by name"
            style={[styles.input, { color: t.colors.foreground, fontFamily: t.fonts.regular }]}
          />
          {list.fetching ? <ActivityIndicator size="small" color={t.colors.primary} /> : null}
        </View>
        {picked.length >= max ? (
          <Text variant="caption" tone="muted">
            {`That's the most for one group (${max})`}
          </Text>
        ) : null}
      </View>
      <FlatList
        data={list.rows}
        keyExtractor={(r) => r.key}
        onEndReached={list.more}
        onEndReachedThreshold={0.6}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={styles.flex}
        contentContainerStyle={[styles.grow, { paddingBottom }]}
        renderItem={({ item: row }) => {
          if ("heading" in row)
            return (
              <Text variant="caption" tone="muted" style={styles.section} accessibilityRole="header">
                {row.heading}
              </Text>
            );
          const item = row.person;
          const on = isPicked(item.uid);
          return (
            <Pressable
              onPress={() => toggle(item)}
              disabled={!on && picked.length >= max}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={item.displayName}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.colors.muted : "transparent", opacity: !on && picked.length >= max ? 0.5 : 1 }]}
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
              <View style={[styles.tick, { borderColor: on ? t.colors.primary : t.colors.border, backgroundColor: on ? t.colors.primary : "transparent" }]}>
                {on ? <Check size={14} color={t.colors.primaryForeground} /> : null}
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          list.failed ? (
            <ErrorState error={list.failed} onRetry={list.retry} title="Couldn't load your neighbours" />
          ) : !list.settled ? null : list.searching ? (
            <EmptyState title={`No neighbours called “${list.q}”`} body="You can add neighbours who accept messages from you." />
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
  top: { paddingHorizontal: 16, gap: 10, marginBottom: 4 },
  chips: { gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingLeft: 4, paddingRight: 10, paddingVertical: 4, maxWidth: 160 },
  chipName: { flexShrink: 1 },
  box: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, paddingHorizontal: 14, minHeight: MIN_TOUCH },
  input: { flex: 1, fontSize: 16, paddingVertical: 8 },
  section: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, fontWeight: "600" },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: MIN_TOUCH + 16 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
