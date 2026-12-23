/**
 * Links in what people write, found exactly as the web and the app find them. Mirrors
 * packages/api-contract/src/links.ts (the API doesn't import the contract package): change both together.
 */

const TLDS = [
  "com", "ng", "org", "net", "co", "io", "app", "gov", "edu", "info", "biz", "me", "tv", "store", "shop", "africa",
  "uk", "us", "dev", "ai", "xyz", "online", "site", "tech", "blog", "news", "link", "ly", "gl", "be", "so", "to", "gh", "ke", "za",
].join("|");

const LINK = new RegExp(
  String.raw`(https?:\/\/[^\s<>"'\`]+|www\.[^\s<>"'\`]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:${TLDS})(?![a-z0-9-])(?:[/?#][^\s<>"'\`]*)?)`,
  "gi",
);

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

function linkHref(found: string): string | null {
  const withScheme = /^https?:\/\//i.test(found) ? found : `https://${found}`;
  try {
    const u = new URL(withScheme);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname.includes(".") || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

/** Every link in the text, in order (where each goes). */
export function findLinks(text: string): string[] {
  const out: string[] = [];
  LINK.lastIndex = 0;
  for (let m = LINK.exec(text); m; m = LINK.exec(text)) {
    const before = text[m.index - 1];
    if (before && /[\w@.\-/]/.test(before)) continue;
    const found = trimEnd(m[0]);
    const href = found.length > 3 ? linkHref(found) : null;
    if (!href) continue;
    out.push(href);
    LINK.lastIndex = m.index + found.length;
  }
  return out;
}

/** The first link, the one a post's preview card is for. */
export const firstLink = (text: string): string | null => findLinks(text)[0] ?? null;

/** The site a link is on, as people say it: `https://www.Jumia.com.ng/x` → `jumia.com.ng`. */
export function siteOf(href: string): string {
  try {
    return new URL(href).hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return "";
  }
}

/**
 * An admin's entry for the blocked-sites list, as a bare site: `https://www.scam.ng/win`, `*.scam.ng` and
 * `scam.ng` are all `scam.ng`. Null when it isn't a site name.
 */
export function normaliseSite(entry: string): string | null {
  const raw = entry.trim().toLowerCase().replace(/^\*\./, "");
  if (!raw) return null;
  const site = siteOf(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`);
  return /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(site) ? site : null;
}

/** The blocked site a link is on (the site itself or any address under it), or null. */
export function blockedSiteOf(href: string, sites: readonly string[]): string | null {
  const host = siteOf(href);
  if (!host) return null;
  return sites.find((s) => host === s || host.endsWith(`.${s}`)) ?? null;
}

/** The first link in the text that goes to a blocked site, or null. */
export function firstBlockedLink(text: string, sites: readonly string[]): string | null {
  if (!sites.length || !text) return null;
  for (const href of findLinks(text)) if (blockedSiteOf(href, sites)) return href;
  return null;
}
