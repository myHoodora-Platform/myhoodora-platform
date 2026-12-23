"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { firstLink, type LinkPreview } from "@myhoodora/api-contract/links";
import { getLinkPreview } from "@/lib/api/links";

/** Wait this long after typing stops before asking (a link is usually pasted whole, or typed then paused on). */
export const LINK_PREVIEW_DEBOUNCE_MS = 600;

export const siteName = (href: string) => {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return href;
  }
};

/**
 * The card the draft's first link will get, as Facebook's composer shows it: asked for once typing settles,
 * remembered per link, and gone for the rest of the draft once the author removes it (the post is then sent
 * with `linkPreview: false`). Off while `enabled` is false (photos attached, a poll).
 */
export function useLinkPreview(user: User | null, text: string, enabled: boolean) {
  const link = enabled ? firstLink(text) : null;
  const [removed, setRemoved] = useState(false);
  const [found, setFound] = useState<Record<string, LinkPreview | null>>({});
  const asked = useRef(new Set<string>());

  useEffect(() => {
    if (!link || removed || !user || asked.current.has(link)) return;
    const timer = setTimeout(() => {
      asked.current.add(link);
      getLinkPreview(user, link)
        .then((preview) => setFound((m) => ({ ...m, [link]: preview })))
        .catch(() => setFound((m) => ({ ...m, [link]: null })));
    }, LINK_PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [link, removed, user]);


  const preview = link && !removed ? found[link] : undefined;
  return {
    /** The card, null when the page has none, undefined while there's no link or it's still being asked for. */
    preview,
    loading: Boolean(link && !removed && !(link in found)),
    link,
    removed,
    remove: () => setRemoved(true),
  };
}
