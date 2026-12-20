import type { CampaignChapter, ChallengeKey } from "./campaigns";

/**
 * The campaign's progress picture: a street at night, a house per challenge, whose windows light up as each is
 * done. Two pictures per chapter, every window dark and every window lit; web and mobile show the dark one
 * and lay each finished house's strip of the lit one over it. Our own render (apps/web/scripts/greetings),
 * so nothing is licensed.
 */
export const STREET_PICTURE = { width: 1440, height: 544 } as const;

/** Where each house stands, left to right, as fractions of the picture's width. */
export const STREET: readonly { key: ChallengeKey; from: number; to: number }[] = [
  { key: "celebrate", from: 0, to: 0.172 },
  { key: "warmth", from: 0.172, to: 0.357 },
  { key: "connect", from: 0.357, to: 0.518 },
  { key: "join_in", from: 0.518, to: 0.668 },
  { key: "goal", from: 0.668, to: 0.856 },
  { key: "face", from: 0.856, to: 1 },
];

/**
 * The wide picture at the head of each chapter. Hoodmas's has the campaign's name drawn in it, so nothing
 * repeats it beside the picture; New Year's isn't, so the name goes under it. Ours (apps/web/scripts/greetings).
 */
export const CHAPTER_ART = {
  width: 1440,
  height: 756,
  hoodmas: { label: "12 Days of Hoodmas: four friends laughing at a phone among presents", named: true },
  goals: { label: "Happy New Year! Welcome to 2027. A crowd watches fireworks over the Lekki-Ikoyi bridge", named: false },
} as const;
export const artFor = (chapter: CampaignChapter): "hoodmas" | "goals" => (chapter === "hoodmas" ? "hoodmas" : "goals");

export interface StreetPalette {
  /** The top of the picture's sky, so it runs on into the card behind it. */
  sky: string;
  /** Words on the sky, quieter ones, and the ones to notice. */
  text: string;
  quiet: string;
  lit: string;
}

const HOODMAS: StreetPalette = { sky: "#7a060d", text: "#fff4df", quiet: "#f6d3c8", lit: "#f7b82d" };
const GOALS: StreetPalette = { sky: "#070f45", text: "#ffffff", quiet: "#cbd5ee", lit: "#f7b82d" };

/** Christmas red until Hoodmas ends, then New Year's midnight blue. */
export const paletteFor = (chapter: CampaignChapter): StreetPalette => (chapter === "hoodmas" ? HOODMAS : GOALS);

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "long" }).format(new Date(iso));
/** "1 January". */
export const campaignDay = day;
/** The last day something runs, for a moment it ends at: "18 January" when it ends as the 19th begins. */
export const campaignLastDay = (endsAt: string) => day(new Date(Date.parse(endsAt) - 1).toISOString());

/**
 * The one line the sign-in and sign-up pages carry while the campaign is on, over its picture. Never the
 * prize: nobody is promised anything before they've read what it is and how winners are chosen.
 */
export const signInGreeting = (chapter: CampaignChapter, title: string): string =>
  chapter === "hoodmas" ? `${title} is on` : chapter === "between" ? "Season's greetings from myHoodora" : "Happy New Year from myHoodora";
