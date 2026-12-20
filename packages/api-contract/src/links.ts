/**
 * Links in what people write (posts, comments, messages, listings), found the same way on the web and in
 * the app, as Facebook and WhatsApp do: `https://…`, `www.…` and bare names like `lagosfoods.ng`. Only
 * http(s) links are ever made; the rest of the text stays text.
 */

export interface TextPart {
  text: string;
  /** Set on a link: where it goes (always http or https). */
  href?: string;
}

/** Endings people use, so `lagosfoods.ng` is a link but `e.g.` or `1.5` never is. */
const TLDS = [
  "com", "ng", "org", "net", "co", "io", "app", "gov", "edu", "info", "biz", "me", "tv", "store", "shop", "africa",
  "uk", "us", "dev", "ai", "xyz", "online", "site", "tech", "blog", "news", "link", "ly", "gl", "be", "so", "to", "gh", "ke", "za",
].join("|");

const LINK = new RegExp(
  String.raw`(https?:\/\/[^\s<>"'\`]+|www\.[^\s<>"'\`]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:${TLDS})(?![a-z0-9-])(?:[/?#][^\s<>"'\`]*)?)`,
  "gi",
);

/** A link doesn't end in the sentence's punctuation, or a bracket it didn't open. */
function trimEnd(raw: string): string {
  let s = raw;
  for (;;) {
    const last = s.at(-1);
    if (!last) return s;
    if (".,!?;:'\"…".includes(last)) s = s.slice(0, -1);
    else if (last === ")" && count(s, "(") < count(s, ")")) s = s.slice(0, -1);
    else if (last === "]" && count(s, "[") < count(s, "]")) s = s.slice(0, -1);
    else return s;
  }
}
const count = (s: string, c: string) => s.split(c).length - 1;

/** The URL parser every platform has (browser, React Native, Node); the contract assumes no platform types. */
const WebURL = (globalThis as unknown as { URL: new (href: string) => { protocol: string; hostname: string; username: string; password: string; href: string } }).URL;

/** Where a found link goes, or null if it isn't a proper web address. */
export function linkHref(found: string): string | null {
  const withScheme = /^https?:\/\//i.test(found) ? found : `https://${found}`;
  try {
    const u = new WebURL(withScheme);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname.includes(".") || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

/** The text in order, links marked. Joining every `text` gives back the original exactly. */
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  LINK.lastIndex = 0;
  for (let m = LINK.exec(text); m; m = LINK.exec(text)) {
    const before = text[m.index - 1];
    // Part of an email address or a longer word ("ade@gmail.com", "x.lagos.ng" mid-word): not a link.
    if (before && /[\w@.\-/]/.test(before)) continue;
    const found = trimEnd(m[0]);
    const href = found.length > 3 ? linkHref(found) : null;
    if (!href) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({ text: found, href });
    at = m.index + found.length;
    LINK.lastIndex = at;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/**
 * A link's preview card (contract §1, "Link preview cards"), as the API sends it on a post (`linkPreview`) and
 * from `GET /links/preview`. Fetched by the server, never by the reader's phone. The site is always shown,
 * so people see where a link goes before they tap it.
 */
export interface LinkPreview {
  /** The link as written in the post. */
  url: string;
  /** The site it's on: `jumia.com.ng`. */
  site: string;
  /** What the site calls itself, when it says ("Jumia Nigeria"). */
  siteName?: string;
  title: string;
  description?: string;
  /** https only. */
  image?: string;
}

/** The first link, for a preview card. */
export function firstLink(text: string): string | null {
  return linkParts(text).find((p) => p.href)?.href ?? null;
}

/**
 * The first `max` characters, for "see more". A link is never cut in half (it would go somewhere else):
 * it's kept whole or left out. `clipped` says whether anything was dropped.
 */
export function clampParts(parts: TextPart[], max: number): { parts: TextPart[]; clipped: boolean } {
  const out: TextPart[] = [];
  let used = 0;
  for (const p of parts) {
    if (used + p.text.length <= max) {
      out.push(p);
      used += p.text.length;
      continue;
    }
    if (!p.href && max - used > 0) out.push({ text: p.text.slice(0, max - used) });
    // No space left before the "…" the caller adds.
    const last = out.at(-1);
    if (last && !last.href) last.text = last.text.trimEnd();
    return { parts: out, clipped: true };
  }
  return { parts: out, clipped: false };
}
