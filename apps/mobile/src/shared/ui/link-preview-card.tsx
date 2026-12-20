import type { LinkPreview } from "@myhoodora/api-contract/links";
import { Image } from "expo-image";
import { Globe, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { openLink } from "./linked-text";
import { Text } from "./text";

/**
 * A link's preview card, as Facebook and WhatsApp show one: the page's picture, the site it's on (always,
 * so people see where it goes), its title and a line of description. Tapping it opens the link in the
 * in-app browser, as the link in the text does. No usable picture: a compact card with a globe.
 * With `onRemove` (the composer) a ✕ takes the card off.
 */
export function LinkPreviewCard({ preview, onRemove, style }: { preview: LinkPreview; onRemove?: () => void; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const image = preview.image && !imageFailed ? preview.image : null;
  const words = (
    <View style={styles.words}>
      <Text variant="caption" tone="muted" numberOfLines={1} style={styles.site}>
        {preview.site.toUpperCase()}
      </Text>
      <Text numberOfLines={2} style={[styles.title, { fontFamily: t.fonts.semibold }]}>
        {preview.title}
      </Text>
      {preview.description ? (
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {preview.description}
        </Text>
      ) : null}
    </View>
  );
  return (
    <View style={style}>
      <Pressable
        onPress={() => openLink(preview.url)}
        accessibilityRole="link"
        accessibilityLabel={`${preview.title}, on ${preview.site}`}
        accessibilityHint="Opens in the browser"
        style={({ pressed }) => [styles.card, { borderColor: t.colors.border, backgroundColor: pressed ? t.colors.accent : t.colors.muted }]}
      >
        {image ? (
          <>
            <View style={[styles.imageFrame, { backgroundColor: t.colors.border, borderBottomColor: t.colors.border }]}>
              <Image source={{ uri: image }} onError={() => setImageFailed(true)} contentFit="cover" transition={150} accessibilityIgnoresInvertColors style={styles.image} />
            </View>
            {words}
          </>
        ) : (
          <View style={styles.row}>
            <View style={[styles.tile, { backgroundColor: t.colors.accent, borderRightColor: t.colors.border }]}>
              <Globe size={22} color={t.colors.primary} />
            </View>
            {words}
          </View>
        )}
      </Pressable>
      {onRemove ? (
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel="Remove link preview" hitSlop={(MIN_TOUCH - 32) / 2} style={styles.remove}>
          <X size={16} color="#fff" strokeWidth={2.5} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** While the composer asks for a card. */
export function LinkPreviewLoading({ site }: { site: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={`Getting a preview of ${site}`} style={[styles.loading, { borderColor: t.colors.border }]}>
      <Globe size={16} color={t.colors.mutedForeground} />
      <Text variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>
        Getting a preview of {site}…
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: "hidden" },
  imageFrame: { width: "100%", aspectRatio: 1.91, borderBottomWidth: StyleSheet.hairlineWidth },
  image: { width: "100%", height: "100%" },
  row: { flexDirection: "row", alignItems: "stretch" },
  tile: { width: 60, alignItems: "center", justifyContent: "center", borderRightWidth: StyleSheet.hairlineWidth },
  words: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  site: { fontSize: 12, letterSpacing: 0.4 },
  title: { fontSize: 15, lineHeight: 20 },
  remove: { position: "absolute", top: 8, right: 8, width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.6)" },
  loading: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderStyle: "dashed", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 },
  flex: { flex: 1 },
});
