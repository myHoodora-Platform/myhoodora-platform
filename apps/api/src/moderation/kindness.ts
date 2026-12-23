/**
 * Kindness Reminder check (contract §12): a gentle nudge shown before
 * posting, not moderation. Nextdoor found about a third of prompted
 * neighbours edit or withhold. Pure and stateless: the text isn't stored.
 *
 * Two tiers, as Nextdoor, Facebook and Instagram do it: words that are refused outright (content-filter.ts,
 * Admin → Blocked words) and words that only prompt a second thought (these, plus Admin → Nudge words).
 */
import { compileTerms, firstMatch, matchesTerms, type CompiledTerms } from "./content-filter";

export const KINDNESS_REASONS = ["insult", "threat", "shouting"] as const;
export type KindnessReason = (typeof KINDNESS_REASONS)[number];

export interface KindnessResult {
  flagged: boolean;
  reasons: KindnessReason[];
}

/** Name-calling, English and common Nigerian (Pidgin, Yoruba, Igbo) terms. */
const INSULTS = [
  "idiot",
  "stupid",
  "fool",
  "foolish",
  "useless",
  "shut up",
  "nonsense",
  "senseless",
  "moron",
  "dumb",
  "bastard",
  "mumu",
  "werey",
  "ode",
  "olodo",
  "ashawo",
  "ewu",
  "oloshi",
  "ofe mmanu",
  "onye nzuzu",
  "ashewo",
  "olosho",
  "mugu",
];

/** First-person threats ("I will deal with you"), not reports of crime ("robbers threatened to kill"). */
const THREAT = /\b(i|we)\s*(will|'ll|go|dey go)\s+(kill|beat|deal with|finish|burn|slap|stab|shoot)\b/i;
const INSULT = new RegExp(`\\b(${INSULTS.map((w) => w.replace(/ /g, "\\s+")).join("|")})\\b`, "i");

/** Mostly capital letters over a meaningful length reads as shouting. */
function isShouting(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, "");
  if (letters.length < 20) return false;
  const upper = letters.replace(/[^A-Z]/g, "").length;
  return upper / letters.length > 0.8;
}

let adminNudge: string[] = [];
let adminCompiled: CompiledTerms = { pattern: null };

/** Admins' extra nudge words (PlatformSettingsService keeps this current). Matched like blocked words: folded, whole words, "word*". */
export function setAdminNudgeTerms(terms: readonly string[]): void {
  const next = terms.map((t) => t.trim()).filter(Boolean);
  if (next.length === adminNudge.length && next.every((t, i) => t === adminNudge[i])) return;
  adminNudge = next;
  adminCompiled = compileTerms(adminNudge);
}

/** The admin's nudge word that matched (saved, or a draft), for the "try a sentence" check. */
export const nudgeTermIn = (text: string, admins: readonly string[] = adminNudge): string | null => firstMatch(text, admins);

/** `draft`: the admin's unsaved nudge words in place of the saved ones (the "try a sentence" check). */
export function checkKindness(text: string, draft?: readonly string[]): KindnessResult {
  const reasons: KindnessReason[] = [];
  if (INSULT.test(text) || matchesTerms(text, draft ? compileTerms(draft) : adminCompiled)) reasons.push("insult");
  if (THREAT.test(text)) reasons.push("threat");
  if (isShouting(text)) reasons.push("shouting");
  return { flagged: reasons.length > 0, reasons };
}
