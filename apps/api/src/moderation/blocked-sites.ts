import { blockedSiteOf, firstBlockedLink, siteOf } from "../links/domain/find-links";

/** Most sites admins can block, as the word lists. */
export const MAX_BLOCKED_SITES = 500;

let sites: string[] = [];

/** Admins' blocked sites (PlatformSettingsService keeps this current on every instance). */
export function setBlockedSites(next: readonly string[]): void {
  sites = [...next];
}

export const blockedSites = (): readonly string[] => sites;

/** Whether a link may be shown as a preview card: false for a blocked site. */
export const linkAllowed = (href: string): boolean => !blockedSiteOf(href, sites);

/** The blocked site a text links to, or null: such text is refused like a blocked word (AllowedText). */
export function blockedSiteIn(text: string): string | null {
  const href = firstBlockedLink(text, sites);
  return href ? siteOf(href) : null;
}

export const blockedSiteMessage = (site: string) => `Links to ${site} aren't allowed on myHoodora. Please remove the link.`;
