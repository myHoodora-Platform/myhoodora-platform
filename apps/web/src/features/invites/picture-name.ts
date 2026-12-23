import { badgeLabel } from "@myhoodora/api-contract/engagement";
import type { PublicInvite } from "@myhoodora/api-contract/invites";

/** Letters, digits, spaces and a few marks: safe in a file name on every phone and computer. */
const clean = (s: string) => s.normalize("NFKD").replace(/[^\p{L}\p{N} .'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60);

/**
 * What a saved picture is called, so it's easy to find in Downloads or Photos:
 * "myHoodora invite - Igando - QAQQC.jpg", "myHoodora Hood Builder badge - QAQQC.png".
 */
export function savedPictureName(kind: "invite" | "badge", code: string, invite: PublicInvite | null): string {
  const c = clean(code).toUpperCase() || "myHoodora";
  if (kind === "badge") {
    const title = clean(badgeLabel(invite?.badge)?.split(" · ")[0] ?? "");
    return `myHoodora ${title ? `${title} ` : ""}badge - ${c}.png`;
  }
  const hood = clean(invite?.hood?.name ?? "");
  return `myHoodora invite - ${hood ? `${hood} - ` : ""}${c}.jpg`;
}

/** `Content-Disposition` for a download: a plain-ASCII name for old browsers, the full one for the rest. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
