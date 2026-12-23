import { posterQr } from "@/features/invites/poster-qr";
import { getPublicInvite } from "@/lib/api/invites";
import { SITE_URL } from "@/lib/site";
import { campaignNow, hoodmasCard, OG_SIZE, photoCard } from "@/lib/og/share-card";

/**
 * The picture in the chat when a neighbour shares their invite link, and the one "Save picture" saves: who's
 * asking, which Hood, and a QR of their link (`?src=qr`, as on the poster), so a saved or forwarded copy scans
 * straight to it. First name only. An unknown code gets the plain picture, with no QR.
 */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "An invitation to join your neighbours on myHoodora";

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [res, campaign] = await Promise.all([getPublicInvite(code), campaignNow()]);
  const win = !!campaign?.prize;
  const hoodmas = campaign?.chapter === "hoodmas";
  if (res.status !== "ok") return hoodmas ? hoodmasCard("Celebrate with your neighbours on myHoodora", win) : photoCard({ small: "The app for your neighbourhood", big: "Join your neighbours" });
  const { inviter, hood } = res.invite;
  const qr = await posterQr(`${SITE_URL}/i/${res.invite.code}`);
  if (hoodmas) return hoodmasCard(`${inviter.firstName} invited you to ${hood ? `celebrate with ${hood.name}` : "join your neighbours"}`, win, qr);
  return photoCard({ small: `${inviter.firstName} invited you`, big: hood ? `Join us in ${hood.name}` : "Join your neighbours", code: res.invite.code, qr });
}
