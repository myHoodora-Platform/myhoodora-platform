/**
 * Achievements on profiles (contract §53): earned once, kept for good. Nothing here depends on a
 * campaign being on, or on the launch challenge's "Badges" switch.
 */
export const ACHIEVEMENT_KEYS = ["hoodmas_starter", "festive_contributor", "neighbourhood_connector", "community_voice", "new_year_trailblazer", "hoodmas_champion"] as const;
export type AchievementKey = (typeof ACHIEVEMENT_KEYS)[number];

export interface AchievementInfo {
  name: string;
  /** How it's earned, in the words the campaign screen uses. */
  how: string;
  /** Background and symbol colours, the same on web and mobile. */
  colours: [background: string, symbol: string];
}

export const ACHIEVEMENTS: Record<AchievementKey, AchievementInfo> = {
  hoodmas_starter: { name: "Hoodmas Starter", how: "Share a Hoodmas post with your Hood", colours: ["#b3261e", "#fff4dc"] },
  festive_contributor: { name: "Festive Contributor", how: "Take part 5 times: post, reply, react, vote or RSVP", colours: ["#14532d", "#f6d58b"] },
  neighbourhood_connector: { name: "Neighbourhood Connector", how: "Invite a neighbour who verifies their address", colours: ["#147c73", "#ffffff"] },
  community_voice: { name: "Community Voice", how: "Vote in polls or answer events 3 times", colours: ["#7a4a10", "#ffe7b8"] },
  new_year_trailblazer: { name: "New Year Trailblazer", how: "Take part in the first two weeks of January", colours: ["#14213d", "#f2c14e"] },
  hoodmas_champion: { name: "Hoodmas Champion", how: "Complete every challenge", colours: ["#8a6508", "#fffaf0"] },
};

/** On profiles: `GET /users/:uid/public` and `GET /users/me` → `achievements`, newest first. Missing from older APIs. */
export interface Achievement {
  key: string;
  name: string;
  earnedAt: string;
}

export function isAchievementKey(key: string): key is AchievementKey {
  return (ACHIEVEMENT_KEYS as readonly string[]).includes(key);
}
