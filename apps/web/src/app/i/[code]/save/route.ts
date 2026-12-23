import { getPublicInvite } from "@/lib/api/invites";
import { attachment, savedPictureName } from "@/features/invites/picture-name";
import inviteImage from "../opengraph-image";
import badgeImage from "../badge/opengraph-image";

/**
 * "Save picture" and "Save image" on the Invite page: the same picture as the link preview, sent as a
 * download with a name people can find ("myHoodora invite - Igando - QAQQC.jpg"). The browser's own
 * `download` attribute was ignored by some, which saved it under a random id with no extension.
 * `?kind=badge` for the badge card.
 */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const kind = new URL(request.url).searchParams.get("kind") === "badge" ? "badge" : "invite";
  const [picture, res] = await Promise.all([(kind === "badge" ? badgeImage : inviteImage)({ params: Promise.resolve({ code }) }), getPublicInvite(code)]);
  if (!picture.ok) return new Response("Couldn't make the picture.", { status: 502 });
  return new Response(picture.body, {
    headers: {
      "Content-Type": picture.headers.get("Content-Type") ?? (kind === "badge" ? "image/png" : "image/jpeg"),
      "Content-Disposition": attachment(savedPictureName(kind, code, res.status === "ok" ? res.invite : null)),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
