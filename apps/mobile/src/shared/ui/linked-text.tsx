import { linkParts, type TextPart } from "@myhoodora/api-contract/links";
import * as WebBrowser from "expo-web-browser";
import { Fragment } from "react";
import { Linking } from "react-native";
import { useTheme } from "@/shared/theme/theme";
import { Text } from "./text";

/** Opens a link from what a neighbour wrote in the in-app browser (the system browser if that fails). */
export function openLink(href: string) {
  WebBrowser.openBrowserAsync(href).catch(() => Linking.openURL(href).catch(() => undefined));
}

/**
 * What a neighbour wrote, with its links tappable: found as on the web (`@myhoodora/api-contract/links`).
 * Goes inside a `<Text>`: links are nested text, so lines wrap as one paragraph. `colour`: the links'
 * colour on a coloured bubble (they're underlined either way).
 */
export function LinkedParts({ text, parts, colour }: { text?: string; parts?: TextPart[]; colour?: string }) {
  const t = useTheme();
  const list = parts ?? linkParts(text ?? "");
  return (
    <>
      {list.map((p, i) =>
        p.href ? (
          <Text
            key={i}
            onPress={() => openLink(p.href!)}
            accessibilityRole="link"
            accessibilityHint="Opens in the browser"
            suppressHighlighting={false}
            style={{ color: colour ?? t.colors.primary, textDecorationLine: "underline", fontFamily: t.fonts.semibold }}
          >
            {p.text}
          </Text>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}
