/** Settings shared by the web and the app (contract §10). The API keeps its own copy with the merge rules. */

export type NotificationCategory = "urgent_alerts" | "alerts" | "comments" | "messages" | "events" | "for_sale" | "groups" | "streaks" | "away";

export interface ChannelPrefs {
  push: boolean;
  email: boolean;
}

export interface Preferences {
  notifications: Record<NotificationCategory, ChannelPrefs>;
  /** Email summary of neighbourhood activity. */
  digest: "daily" | "weekly" | "off";
  privacy: {
    /** Who can see your full profile (bio, neighbour since, posts). */
    profileVisibility: "neighbourhood" | "nearby";
    /** Who can start a private conversation with you. */
    messaging: "neighbourhood" | "contacts" | "nobody";
    showNeighbourSince: boolean;
  };
}

export const DEFAULT_PREFERENCES: Preferences = {
  notifications: {
    urgent_alerts: { push: true, email: true },
    alerts: { push: true, email: false },
    comments: { push: true, email: false },
    messages: { push: true, email: true },
    events: { push: false, email: false },
    for_sale: { push: false, email: false },
    groups: { push: true, email: false },
    streaks: { push: true, email: false },
    away: { push: true, email: false },
  },
  digest: "daily",
  privacy: { profileVisibility: "neighbourhood", messaging: "neighbourhood", showNeighbourSince: true },
};

/**
 * The categories shown in settings, in the web's and the app's words. Only what really happens is listed:
 * `email: true` only where the API actually sends that email, `pushLocked` where push can't be turned off
 * (urgent alerts, for safety: the API keeps it on). Comments and groups reach email through the digest.
 */
export const NOTIFICATION_CATEGORIES: { id: NotificationCategory; label: string; description: string; email: boolean; /** What the email covers, when it's less than the push. */ emailDescription?: string; pushLocked?: boolean }[] = [
  { id: "urgent_alerts", label: "Urgent alerts", description: "Break-ins, fires, flooding happening now. Always on, for your safety.", email: true, emailDescription: "Only if you haven't seen the alert in the app", pushLocked: true },
  { id: "alerts", label: "Other alerts", description: "Power, water, traffic and scam warnings", email: false },
  { id: "comments", label: "Comments and reactions", description: "On your posts, and on posts you follow", email: false },
  { id: "messages", label: "Messages", description: "New private messages and message requests", email: true, emailDescription: "Only if a message is still unread after 30 minutes and you haven't opened myHoodora. At most one a day per conversation." },
  { id: "events", label: "Events", description: "New events in your Hood (one a day at most), neighbours going to yours, and reminders", email: true, emailDescription: "Reminders for events you're going to, and who's coming to yours" },
  { id: "for_sale", label: "For Sale & Free", description: "Something free in your Hood, one a day at most", email: false },
  { id: "groups", label: "Groups", description: "Activity in groups you've joined", email: false },
  { id: "streaks", label: "Streak reminders", description: "One nudge at 6 pm if your streak of 3+ days would break today", email: false },
  { id: "away", label: "While you were away", description: "If you haven't opened myHoodora for a week and there's news in your Hood. At most once every two weeks.", email: false },
];

/** The neighbourhood digest email is built (contract §58). Whether it is being sent is an admin switch: `emails.digest` in app config. */
export const DIGEST_AVAILABLE = true;
export const DIGEST_DESCRIPTION = "One email from 7 am with your Hood's top posts, events coming up, free things, and comments or group activity you haven't seen. Weekly comes on Mondays. Never sent when there's nothing new.";

/** A category's setting, or its default (settings saved before the category existed don't have it). */
export function channelPrefs(prefs: Preferences, id: NotificationCategory): ChannelPrefs {
  return prefs.notifications[id] ?? DEFAULT_PREFERENCES.notifications[id];
}

/** Nextdoor's list, in the web's words (POST /users/me/deactivate). */
export const DEACTIVATION_REASONS = [
  { id: "moved", label: "I moved or am moving" },
  { id: "not_useful", label: "I didn't find it useful" },
  { id: "privacy", label: "Privacy concerns" },
  { id: "too_many_notifications", label: "Too many notifications" },
  { id: "negative", label: "Too many negative posts" },
  { id: "few_neighbours", label: "Not enough neighbours on myHoodora" },
  { id: "duplicate", label: "I have another account" },
  { id: "other", label: "Something else" },
] as const;

export type DeactivationReason = (typeof DEACTIVATION_REASONS)[number]["id"];

/**
 * The two ways to leave, as on Nextdoor (docs/api-contract.md, Deactivate). "deactivate": closed until
 * you reactivate, nothing deleted. "delete": closed now and deleted for good after DELETION_GRACE_DAYS,
 * unless you cancel by reactivating.
 */
export type CloseMode = "deactivate" | "delete";
export const DELETION_GRACE_DAYS = 7;

/** The API's profile limits (PATCH /users/me). */
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 60;
export const BIO_MAX = 160;
