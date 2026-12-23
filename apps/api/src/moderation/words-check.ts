import { explainBlocked } from "./content-filter";
import { checkKindness, nudgeTermIn, type KindnessReason } from "./kindness";

export interface WordsCheck {
  /** blocked: refused with "Please rephrase". nudge: the Kindness Reminder asks them to think again. fine: neither. */
  verdict: "blocked" | "nudge" | "fine";
  /** What refused it: a built-in word, one of the admins' words, or a threat to kill. */
  source: "built_in" | "admin" | "threat" | null;
  /** The admins' blocked word that matched (built-in words aren't named). */
  term: string | null;
  /** The Kindness Reminder's reasons and the admins' nudge word that matched, when it would show. */
  nudge: { reasons: KindnessReason[]; term: string | null } | null;
}

/** The admin's "try a sentence" check, with the saved lists or drafts of them. Nothing is stored. */
export function checkWords(text: string, draft: { blockedTerms?: readonly string[]; nudgeTerms?: readonly string[] } = {}): WordsCheck {
  const kind = checkKindness(text, draft.nudgeTerms);
  const nudge = kind.flagged ? { reasons: kind.reasons, term: nudgeTermIn(text, draft.nudgeTerms) } : null;
  const b = explainBlocked(text, draft.blockedTerms);
  if (b.blocked) return { verdict: "blocked", source: b.source, term: b.term, nudge };
  return { verdict: nudge ? "nudge" : "fine", source: null, term: null, nudge };
}
