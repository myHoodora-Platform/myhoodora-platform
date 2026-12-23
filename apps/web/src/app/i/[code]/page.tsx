import type { Metadata } from "next";
import { InviteLanding } from "@/features/invites/invite-landing";
import { getPublicInvite } from "@/lib/api/invites";

/**
 * A neighbour's personal invite link, myhoodora.com/i/<code> (plan WP-E, path 1; `?src=qr` from a
 * printed poster, path 5). Public; never indexed. The picture in the chat is opengraph-image.tsx beside this. Whoever opens it gets their code remembered until
 * they've signed up.
 */
type Props = { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const res = await getPublicInvite(code);
  const base: Metadata = { robots: { index: false, follow: false } };
  const words = { title: "Join your neighbours on myHoodora", description: "Safety alerts, artisans your neighbours trust, and things for sale near you. Free, for verified neighbours." };
  if (res.status !== "ok") return { ...base, ...words, openGraph: { ...words, siteName: "myHoodora", url: "/register" }, twitter: { card: "summary_large_image", ...words } };
  const { inviter, hood } = res.invite;
  const title = hood ? `${inviter.firstName} invited you to join ${hood.name} on myHoodora` : `${inviter.firstName} invited you to myHoodora`;
  const { description } = words;
  return { ...base, title, description, openGraph: { title, description, siteName: "myHoodora", url: `/i/${res.invite.code}` }, twitter: { card: "summary_large_image", title, description } };
}

export default async function Page({ params, searchParams }: Props) {
  const { code } = await params;
  const src = (await searchParams).src;
  const res = await getPublicInvite(code);
  return <InviteLanding invite={res.status === "ok" ? res.invite : null} code={code} fromPoster={src === "qr"} />;
}
