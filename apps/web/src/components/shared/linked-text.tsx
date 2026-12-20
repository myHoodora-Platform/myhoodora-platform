import { Fragment } from "react";
import { linkParts, type TextPart } from "@myhoodora/api-contract/links";

/**
 * What a neighbour wrote, with its links made tappable (found as in the app: `@myhoodora/api-contract/links`).
 * Links open in a new tab, never pass on who sent you, and are marked as user content for search engines.
 * A long link wraps rather than pushing the page sideways.
 */
export function LinkedText({ text, parts, onColour = false }: { text?: string; parts?: TextPart[]; /** On a coloured bubble: links in the text's own colour. */ onColour?: boolean }) {
  const list = parts ?? linkParts(text ?? "");
  return (
    <>
      {list.map((p, i) =>
        p.href ? (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            onClick={(e) => e.stopPropagation()}
            className={
              onColour
                ? "font-medium underline underline-offset-2 [overflow-wrap:anywhere]"
                : "font-medium text-primary underline decoration-primary/40 underline-offset-2 [overflow-wrap:anywhere] hover:decoration-primary"
            }
          >
            {p.text}
          </a>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}
