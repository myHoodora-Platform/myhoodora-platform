/** How a broadcast travels. "app": the notifications list, with a push. "email": only to people who said yes to news by email. */
export const BROADCAST_CHANNELS = ["app", "email"] as const;
export type BroadcastChannel = (typeof BROADCAST_CHANNELS)[number];

/**
 * Where tapping one goes: screens both the website and the app have. An app build too old to know one
 * opens the notifications list instead (push-routes.ts). The web's picker mirrors this list.
 */
export const BROADCAST_PLACES = ["/notifications", "/news-feed", "/festive", "/invite", "/events", "/groups", "/for-sale", "/alerts"] as const;
