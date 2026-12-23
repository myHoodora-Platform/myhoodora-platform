/** The festive reveal's words and wheel maths live in the contract (§57), shared with the app. */
export { ACCOUNT_EMAIL_NOTE, activeGateLine, CLAIM_STATUS_WORDS, claimConsentExtra, claimLine, entryCopy, resultHeadline, wheelLabels, wheelTurn, type EntryCopy } from "@myhoodora/api-contract/rewards";

/** One id per attempt: a retry after a dropped connection sends the same id and gets the same result. */
export function newClientId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
