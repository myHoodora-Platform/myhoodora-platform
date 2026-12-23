import { campaignNow, hoodmasCard, OG_SIZE, photoCard } from "@/lib/og/share-card";

/** The picture in the chat when someone shares /festive. */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Celebrate with your neighbours on myHoodora";

export default async function Image() {
  const campaign = await campaignNow();
  if (campaign?.chapter === "hoodmas") return hoodmasCard("Celebrate with your neighbours on myHoodora", !!campaign.prize);
  return campaign ? photoCard({ small: campaign.tagline, big: campaign.title, newYear: true }) : photoCard({ small: "The app for your neighbourhood", big: "Join your neighbours" });
}
