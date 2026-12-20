/**
 * Content filter (App Store guideline 1.2: "a method for filtering objectionable material from being
 * posted"). Unlike the kindness reminder (a nudge the person can ignore), text that matches here is
 * refused by the API on every route where people write something others will see (`@AllowedText()`).
 *
 * Matching works on whole words, after the text and the terms are folded the same way: lower case, no
 * accents, common look-alike characters ("p0rn", "$hit"), letters repeated three or more times ("fuuuck"), and letters
 * spelled out with dots or spaces ("f.u.c.k"). Whole words keep innocent words that merely contain a
 * term ("Scunthorpe", "Essex") out of it. A term ending in "*" also matches longer words that start
 * with it ("fuck*" → "fucking"). A term with no letters or digits (an emoji such as 🍆, or a symbol run) is
 * matched as written anywhere in the text, ignoring skin tones and the emoji presentation mark.
 *
 * The built-in list is deliberately short and high-confidence: sexual content, slurs and the most
 * offensive swear words. Everyday swearing, local insults and anything Hood-specific are for admins to
 * add (Admin → Settings → Platform → Blocked words), with reports and moderation catching the rest.
 */

/** Refused everywhere, whatever admins add. */
export const BUILT_IN_BLOCKED_TERMS: readonly string[] = [
  // Sexual content and solicitation
  "porn*",
  "xxx",
  "nudes",
  "send nudes",
  "sex video*",
  "sextape*",
  "sex tape*",
  "blowjob*",
  "handjob*",
  "hookup for cash",
  "pay for sex",
  // The most offensive swear words
  "cunt*",
  "motherfuck*",
  // Slurs
  "nigger*",
  "nigga*",
  "faggot*",
  "fag",
  "fags",
  "retard",
  "retards",
  "tranny",
  "trannies",
];

/** First-person threats to kill or maim someone ("I go kill you"), never reports of crime. */
// Not "shoot" or "burn": "I'll shoot you a message", "I'll burn you a copy".
const KILL_THREAT = /\b(i|we)\s*(will|'?ll|go|dey go|gonna)\s+(kill|stab|butcher)\s+(you|u|una|am|him|her|them)\b/i;

export const MAX_BLOCKED_TERMS = 500;
export const MAX_BLOCKED_TERM_LENGTH = 60;

const LOOK_ALIKES: Record<string, string> = { "0": "o", "1": "i", "!": "i", "|": "i", "3": "e", "4": "a", "@": "a", "5": "s", $: "s", "7": "t", "8": "b" };

/** Lower case, no accents, look-alikes replaced, repeated letters collapsed, everything else a space. */
export function foldText(text: string): string {
  let s = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Look-alikes only inside words ("p0rn", "$hit"), so prices and dates stay what they are.
  // "!" and "|" count only between other characters ("sh!t"), never as punctuation ("porn!!!").
  s = s.replace(/[a-z0-9@$]+(?:[!|]+[a-z0-9@$]+)*/g, (word) => (/[a-z]/.test(word) ? word.replace(/[01!|3457@$8]/g, (c) => LOOK_ALIKES[c] ?? c) : word));
  // "f.u.c.k" / "f u c k" → "fuck": three or more single letters separated by a dot, dash, star or space.
  s = s.replace(/\b[a-z](?:[\s.*_-][a-z]\b){2,}/g, (m) => m.replace(/[\s.*_-]/g, ""));
  s = s.replace(/[^a-z0-9]+/g, " ");
  // Three or more of a letter ("fuuuck") become one. Doubles stay: "nigger" must never fold into "niger"
  // and match Niger or Nigeria.
  s = s.replace(/([a-z])\1{2,}/g, "$1");
  return ` ${s.trim()} `;
}

export interface CompiledTerms {
  pattern: RegExp | null;
  /** Emoji and symbol terms, matched as written (see `foldSymbols`). */
  symbols?: readonly string[];
}

/** Emoji compared as written, but a thumbs-up is a thumbs-up whatever its skin tone or presentation mark. */
export function foldSymbols(text: string): string {
  return text.normalize("NFC").replace(/[\u{1F3FB}-\u{1F3FF}\uFE0E\uFE0F]/gu, "");
}

/**
 * A term with no letters or digits in any script, and at least one character beyond plain ASCII (an emoji):
 * matched as written, not as a word. Plain punctuation ("*", "!!") is never a term: it would block too much.
 */
export const isSymbolTerm = (term: string) => !/[\p{L}\p{N}]/u.test(term) && /[^\x00-\x7F]/.test(foldSymbols(term));

/** One pattern for a list of terms (built-in plus admins'), each folded the same way as the text. */
export function compileTerms(terms: readonly string[]): CompiledTerms {
  const parts = new Set<string>();
  const symbols = new Set<string>();
  for (const raw of terms) {
    if (isSymbolTerm(raw)) {
      symbols.add(foldSymbols(raw).trim());
      continue;
    }
    const prefix = raw.trim().endsWith("*");
    const folded = foldText(raw.replace(/\*+$/, "")).trim();
    if (folded.length < 2) continue;
    const escaped = folded.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, " +");
    parts.add(prefix ? `${escaped}[a-z]*` : escaped);
  }
  return { pattern: parts.size ? new RegExp(` (?:${[...parts].join("|")}) `) : null, symbols: [...symbols] };
}

/** Whether a compiled list matches this text (no threat check: that's `isAllowedText`'s). */
export function matchesTerms(text: string, terms: CompiledTerms): boolean {
  if (!text) return false;
  if (terms.symbols?.length) {
    const raw = foldSymbols(text);
    if (terms.symbols.some((t) => raw.includes(t))) return true;
  }
  // Overlapping matches: the folded text has a space at each end, and every match needs one on both sides.
  return terms.pattern ? terms.pattern.test(foldText(text).replace(/ /g, "  ")) : false;
}

/** The first term in a list that matches, for the admin's "try a sentence" check. Slow (one at a time): never on the write path. */
export function firstMatch(text: string, terms: readonly string[]): string | null {
  for (const term of terms) if (matchesTerms(text, compileTerms([term]))) return term;
  return null;
}

let adminTerms: string[] = [];
let compiled = compileTerms(BUILT_IN_BLOCKED_TERMS);

/** Admins' extra terms (PlatformSettingsService keeps this current). */
export function setAdminBlockedTerms(terms: readonly string[]): void {
  const next = terms.map((t) => t.trim()).filter(Boolean);
  if (next.length === adminTerms.length && next.every((t, i) => t === adminTerms[i])) return;
  adminTerms = next;
  compiled = compileTerms([...BUILT_IN_BLOCKED_TERMS, ...adminTerms]);
}

/** Whether people may post this text. Empty text is always allowed (length rules are elsewhere). */
export function isAllowedText(text: string, terms: CompiledTerms = compiled): boolean {
  if (!text) return true;
  if (KILL_THREAT.test(text)) return false;
  return !matchesTerms(text, terms);
}

export interface BlockedCheck {
  blocked: boolean;
  /** What did it: a built-in term, an admin's term, or a threat to kill. */
  source: "built_in" | "admin" | "threat" | null;
  /** The admin's own term that matched. Built-in terms aren't shown (the list isn't published). */
  term: string | null;
}

/** Why a text would be refused, for the admin's check: with the saved admin words, or a draft of them. */
export function explainBlocked(text: string, admins: readonly string[] = adminTerms): BlockedCheck {
  if (KILL_THREAT.test(text)) return { blocked: true, source: "threat", term: null };
  const admin = firstMatch(text, admins);
  if (admin) return { blocked: true, source: "admin", term: admin };
  if (matchesTerms(text, compileTerms(BUILT_IN_BLOCKED_TERMS))) return { blocked: true, source: "built_in", term: null };
  return { blocked: false, source: null, term: null };
}

export const BLOCKED_TEXT_MESSAGE = "Please rephrase: this contains words that aren't allowed on myHoodora. See the Community Guidelines.";
