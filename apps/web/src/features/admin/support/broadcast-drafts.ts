import { campaignLastDay } from "@myhoodora/api-contract/campaign-art";
import { GOALS_TAG, HOODMAS_TAG, type CampaignAdmin } from "@myhoodora/api-contract/campaigns";

export interface BroadcastDraft {
  key: string;
  /** For staff: what it is, and when to send it. */
  name: string;
  when: string;
  audience: "all" | "unverified";
  href: "/festive" | "/invite" | "/news-feed";
  title: string;
  body: string;
}

/**
 * The campaign's messages, already written. /admin/broadcasts?draft=<key> opens one in the form, to edit
 * before sending. Only a key travels in the link, so nobody can put their own words in an admin's form.
 * Each body fits a push (280 characters), and the dates are the campaign's own.
 */
export function broadcastDrafts(c: CampaignAdmin): BroadcastDraft[] {
  const until = campaignLastDay(c.challengesEndAt);
  return [
    {
      key: "launch",
      name: "Campaign launch",
      when: "The day it begins",
      audience: "all",
      href: "/festive",
      title: `${c.hoodmasTitle} is here`.slice(0, 60),
      body: `Show us how your street celebrates, answer a neighbour, or bring in the family next door. Small things light up your Hood, and earn badges that stay on your profile. Post with ${HOODMAS_TAG} and join in by ${until}.`,
    },
    {
      key: "verify",
      name: "Finish joining",
      when: "Once, any time",
      audience: "unverified",
      href: "/news-feed",
      title: "Your neighbours are waiting for you",
      body: "You signed up to myHoodora but haven't confirmed your address yet. Tap to finish joining, then celebrate the season with your Hood. We check your address, and never share it.",
    },
    {
      key: "invite",
      name: "Bring a neighbour",
      when: "The week before Christmas",
      audience: "all",
      href: "/invite",
      title: "Who's missing from your Hood?",
      body: "Think of one person on your street who should be here. Send them your invite link, or drop it in your estate's WhatsApp group. It counts once they confirm their address.",
    },
    {
      key: "christmas",
      name: "Christmas greeting",
      when: "25 December",
      audience: "all",
      href: "/news-feed",
      title: "Merry Christmas from myHoodora",
      body: "To everyone cooking, travelling, working or resting today: thank you for looking out for your neighbours this year. Say hello to your Hood, and check on the person next door.",
    },
    {
      key: "new-year",
      name: "New Year goals",
      when: "From 1 January",
      audience: "all",
      href: "/festive",
      title: c.goalsTitle,
      body: `Happy New Year! What's one thing you'd like your street to fix or start this year? Share it with ${GOALS_TAG}, and see what your neighbours want too. Open until ${until}.`,
    },
  ];
}
