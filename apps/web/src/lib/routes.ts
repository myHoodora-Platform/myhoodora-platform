/**
 * Single source of truth for app URLs. Structure mirrors Nextdoor's flat,
 * noun-based routes (/news_feed, /p/{id}, /for_sale_and_free, /g/{id}) —
 * see docs/product/nextdoor-research.md.
 */
export const ROUTES = {
  home: "/",
  login: "/login",
  register: "/register",
  onboarding: "/onboarding",
  confirmAge: "/confirm-age",
  welcomeBack: "/welcome-back",
  acceptTerms: "/accept-terms",

  newsFeed: "/news-feed",
  post: (id: string) => `/p/${id}`,
  forSale: "/for-sale",
  search: (q?: string, type?: string) => `/search${q ? `?q=${encodeURIComponent(q)}${type ? `&type=${type}` : ""}` : ""}`,
  listing: (id: string) => `/for-sale/${id}`,
  alerts: "/alerts",
  events: "/events",
  groups: "/groups",
  groupNew: "/groups/new",
  group: (id: string) => `/g/${id}`,
  groupManage: (id: string) => `/g/${id}/manage`,
  notifications: "/notifications",
  inbox: "/inbox",
  conversation: (id: string) => `/inbox/${id}`,
  support: "/inbox/support",
  supportThread: (id: string) => `/inbox/support/${id}`,
  profile: (uid: string) => `/profile/${uid}`,
  settings: "/settings",
  settingsProfile: "/settings/profile",
  settingsAccount: "/settings/account",
  settingsNeighbourhood: "/settings/neighbourhood",
  settingsNotifications: "/settings/notifications",
  settingsPrivacy: "/settings/privacy",
  settingsModeration: "/settings/moderation",
  leads: "/leads",
  invite: "/invite",
  inviteLink: (code: string) => `/i/${code}`,
  festive: "/festive",
  feedback: (id: string) => `/feedback/${id}`,
  help: "/help",
  guidelines: "/guidelines",

  admin: "/admin",
} as const;

/** Where a signed-in user lands by default (after login, from the logo, etc.). */
export const DEFAULT_APP_ROUTE = ROUTES.newsFeed;

/**
 * Pages anyone can open without signing in. Everything not listed here (and
 * not a guest-only auth page) is protected by src/proxy.ts — default-deny, so
 * a newly added app route can't accidentally ship publicly.
 */
export const PUBLIC_PATHS = [
  "/",
  "/about",
  "/how-it-works",
  "/safety",
  "/ai",
  "/careers",
  "/press",
  "/contact",
  "/guidelines",
  "/privacy",
  "/privacy/providers",
  "/terms",
  "/delete-account",
  "/child-safety",
  "/reset-password",
  "/verify-email",
  // From the emails themselves, signed in or not.
  "/unsubscribe",
] as const;
// "/business/claim" is under /business but needs a signed-in user; the page itself handles that.
// "/i/<code>": a neighbour's personal invite link (plan WP-E).
// "/.well-known": app-link files Android and iOS fetch (no extension on Apple's, so never treat it as a page).
export const PUBLIC_PREFIXES = ["/coming-soon", "/business", "/privacy/versions", "/terms/versions", "/shared", "/i", "/.well-known"] as const;

/**
 * A shared post opened by someone who isn't signed in: `/p/<id>` shows the public preview
 * (`/shared/p/<id>`, Nextdoor-style: full for Anyone posts, a teaser otherwise) instead of the login
 * page. The address bar keeps `/p/<id>`, so the same link works once they've joined. `/festive` works
 * the same way: the campaign in the app, its public page for everyone else.
 */
export function sharedPostRewrite(pathname: string): string | null {
  if (pathname === "/festive" || pathname === "/festive/") return "/shared/festive";
  const m = /^\/p\/([0-9a-f]{24})\/?$/i.exec(pathname);
  return m ? `/shared/p/${m[1]!.toLowerCase()}` : null;
}

/** Auth pages a signed-in user is bounced away from. */
export const GUEST_ONLY_PATHS = ["/login", "/register", "/forgot-password"] as const;

export function isPublicPath(pathname: string): boolean {
  return (
    (PUBLIC_PATHS as readonly string[]).includes(pathname) ||
    PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

export function isGuestOnlyPath(pathname: string): boolean {
  return (GUEST_ONLY_PATHS as readonly string[]).includes(pathname);
}

/**
 * Pages the proxy only serves to someone *with* a valid session cookie:
 * the signed-in app, onboarding and the admin. Being on one proves the
 * cookie exists.
 */
export function isSessionOnlyPath(pathname: string): boolean {
  return !isPublicPath(pathname) && !isGuestOnlyPath(pathname);
}

/**
 * Old /dashboard URLs → new routes, so links people already shared keep
 * working. `/dashboard?post=<id>` is handled separately (→ /p/<id>).
 */
export const LEGACY_REDIRECTS: Record<string, string> = {
  "/dashboard": ROUTES.newsFeed,
  "/dashboard/safety-watch": ROUTES.alerts,
  "/dashboard/marketplace": ROUTES.forSale,
  "/dashboard/events": ROUTES.events,
  "/dashboard/settings": ROUTES.settings,
  "/dashboard/settings/account": ROUTES.settingsAccount,
};

export function legacyRedirectFor(
  pathname: string,
  searchParams: URLSearchParams,
): string | null {
  if (pathname === "/dashboard") {
    const postId = searchParams.get("post");
    if (postId) return ROUTES.post(postId);
  }
  return LEGACY_REDIRECTS[pathname] ?? null;
}
