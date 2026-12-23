/**
 * Announcements (contract §54; "greetings" in the API, where they began as festive greetings): a pop-up, a
 * sheet or a strip in the apps and on the website, with an optional push, for whoever staff choose, as often
 * as they choose within the caps below. Official (from myHoodora) or sponsored. Our festive pictures are in
 * apps/web/public/greetings; staff can upload their own, or have none.
 */
export const GREETING_ARTS = ["hoodmas", "win", "join-in", "christmas", "boxing-day", "new-year", "celebrate", "none"] as const;
export type GreetingArt = (typeof GREETING_ARTS)[number];

/** `text` is drawn in the picture, so the pop-up's own title can say something else. */
export const GREETING_ART: Record<GreetingArt, { name: string; text: string }> = {
  hoodmas: { name: "12 Days of Hoodmas", text: "12 Days of Hoodmas" },
  win: { name: "Stand a chance to win", text: "Stand a chance to win" },
  "join-in": { name: "Don't just watch, join in", text: "Don't just watch, join in" },
  christmas: { name: "Merry Christmas", text: "Merry Christmas" },
  "boxing-day": { name: "Boxing Day", text: "Boxing Day. Share it!" },
  "new-year": { name: "Happy New Year", text: "Happy New Year! Welcome to 2027" },
  celebrate: { name: "Happy holidays", text: "Happy holidays, neighbour" },
  none: { name: "No picture", text: "" },
};

/** The pop-up's picture, 4 by 5. Its foot goes under the rounded top of the words, so nothing that matters is there. */
export const GREETING_PICTURE = { width: 1080, height: 1350, overlap: 28 } as const;
/** The button, the same green on every greeting in light and dark. */
export const GREETING_GREEN = "#0b7a3b";

/** The website's files: the pop-up's, the push's wide one, and a tall poster to share by hand. */
export const greetingPicture = (art: Exclude<GreetingArt, "none">, shape: "popup" | "wide" | "poster"): string =>
  shape === "popup" ? `/greetings/${art}.webp` : shape === "wide" ? `/greetings/${art}-push.jpg` : `/greetings/${art}-poster.jpg`;

/**
 * How a greeting, or the campaign's banner, is shown: a pop-up over the page (as always), a strip at the
 * top of the feed that can be closed, or a sheet from the bottom of the screen.
 */
export const GREETING_LAYOUTS = ["popup", "strip", "sheet"] as const;
export type GreetingLayout = (typeof GREETING_LAYOUTS)[number];
/** Missing (an older API) or unknown (a newer one): the pop-up, as before. */
export const layoutOf = (value: unknown): GreetingLayout => ((GREETING_LAYOUTS as readonly unknown[]).includes(value) ? (value as GreetingLayout) : "popup");

export const ANNOUNCEMENT_KINDS = ["official", "sponsored"] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];
export const ANNOUNCEMENT_PLATFORMS = ["web", "app"] as const;
export type AnnouncementPlatform = (typeof ANNOUNCEMENT_PLATFORMS)[number];
/** "all" is every verified neighbour; "unverified" those who signed up but aren't in a Hood yet. */
export type AnnouncementAudience = { type: "all" } | { type: "hood"; hoodIds: string[] } | { type: "unverified" };

/** The colours around one: a ring of three, and its button (white words on it, 4.5:1 or better). The same in light and dark. */
export const ANNOUNCEMENT_ACCENTS = ["festive", "brand", "gold", "calm"] as const;
export type AnnouncementAccent = (typeof ANNOUNCEMENT_ACCENTS)[number];
export const ACCENT: Record<AnnouncementAccent, { name: string; ring: [string, string, string]; button: string; link: { light: string; dark: string } }> = {
  festive: { name: "Festive", ring: ["#c62828", "#f4b400", "#0b7a3b"], button: GREETING_GREEN, link: { light: GREETING_GREEN, dark: "#5fd38d" } },
  brand: { name: "myHoodora", ring: ["#11706a", "#3ebdb0", "#11706a"], button: "#11706a", link: { light: "#11706a", dark: "#3ebdb0" } },
  gold: { name: "Gold", ring: ["#b45309", "#f59e0b", "#fcd34d"], button: "#a14a08", link: { light: "#a14a08", dark: "#fbbf24" } },
  calm: { name: "Calm", ring: ["#1e3a8a", "#3b82f6", "#93c5fd"], button: "#1d4ed8", link: { light: "#1d4ed8", dark: "#93c5fd" } },
};
/** Missing (an older API) or unknown: our own colours. */
export const accentOf = (value: unknown): AnnouncementAccent => ((ANNOUNCEMENT_ACCENTS as readonly unknown[]).includes(value) ? (value as AnnouncementAccent) : "brand");
export const ringGradient = (a: AnnouncementAccent) => `linear-gradient(135deg, ${ACCENT[a].ring.join(", ")})`;

/** What the API holds anyone to, whatever staff switch on (mirrors apps/api/src/greetings/greeting-rules.ts). */
export const ANNOUNCEMENT_CAPS = { perDay: 1, perWeek: 3, sponsoredPerWeek: 1, newAccountHours: 24, maxTimes: 5, maxGapDays: 30, quietFrom: 21, quietUntil: 8 } as const;

/** The small line above the title: who it's from. Always shown on a sponsored one. */
export const announcementBadge = (g: { kind?: AnnouncementKind; sponsor?: { name: string } | null }): string => (g.kind === "sponsored" ? `Sponsored · ${g.sponsor?.name ?? "a local business"}` : "From myHoodora");

/** The query a client that knows announcements adds to `GET /greetings/current`. */
export const announcementQuery = (platform: AnnouncementPlatform) => `?v=2&platform=${platform}`;

/** `GET /greetings/current` → `{ greeting: Greeting | null }`: the one to show now, or null. */
export interface Greeting {
  key: string;
  title: string;
  body: string;
  button: string;
  /** Where the button goes: a path both apps have. */
  href: string;
  /** The tall picture (4:5), or null when it has none (only clients sending `v=2` ever get null). */
  image: string | null;
  /** What the picture says, for screen readers. */
  imageText: string;
  endsAt: string;
  /** Read it with `layoutOf`: missing or unknown means "popup". */
  layout?: GreetingLayout;
  // Only with `v=2`:
  /** The wide picture (2:1) for sheets, strips and wide screens; null when it has none. */
  wideImage?: string | null;
  kind?: AnnouncementKind;
  sponsor?: { name: string; logo: string | null } | null;
  accent?: AnnouncementAccent;
  /** Which showing this is (1 the first), for "seen" on the device. */
  showing?: number;
}

/** `GET /admin/greetings`. */
export interface AdminGreeting {
  key: string;
  /** For staff: "Christmas Day". */
  label: string;
  art: GreetingArt;
  /** A picture staff uploaded instead of one of ours. */
  imageUrl: string | null;
  title: string;
  body: string;
  button: string;
  href: string;
  enabled: boolean;
  push: boolean;
  startsAt: string;
  endsAt: string;
  layout: GreetingLayout;
  kind: AnnouncementKind;
  sponsor: { name: string; logoUrl: string | null } | null;
  audience: AnnouncementAudience;
  platforms: AnnouncementPlatform[];
  /** Times one person may see it (1 to 5), and days apart (1 to 30). */
  repeat: { times: number; gapDays: number };
  accent: AnnouncementAccent;
  /** A wide picture staff uploaded (2:1). */
  wideImageUrl: string | null;
  /** One staff added, which can be deleted. */
  custom: boolean;
  live: boolean;
  /** When its push went out. */
  pushedAt: string | null;
  stats: { seen: number; tapped: number; pushed: { devices: number; handedOver: number; opened: number } };
}

export type AdminGreetingInput = Partial<
  Pick<AdminGreeting, "label" | "art" | "imageUrl" | "wideImageUrl" | "title" | "body" | "button" | "href" | "enabled" | "push" | "startsAt" | "endsAt" | "layout" | "kind" | "audience" | "platforms" | "repeat" | "accent">
> & { sponsor?: { name: string; logoUrl?: string } | null };

/** A push goes out only this soon after its time: switching Christmas on in the evening shouldn't wake anyone. */
export const GREETING_PUSH_GRACE_HOURS = 3;
