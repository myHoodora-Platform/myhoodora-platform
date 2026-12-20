/** `GET /admin/insights/engagement` (contract §51). */
export type ClientPlatform = "web" | "android" | "ios";

export interface EngagementDay {
  day: string;
  /** People who opened the app or website. Null: before counting began. */
  active: number | null;
  platforms: Record<ClientPlatform, number> | null;
  /** People who posted, commented, voted or answered an event. */
  tookPart: number;
  neighbourPosts: number;
  teamPosts: number;
  comments: number;
}

export interface PushFigures {
  devices: number;
  accepted: number;
  handedOver: number;
  opened: number;
}

export interface EngagementInsights {
  days: number;
  trackedSince: string | null;
  everyone: boolean;
  leftOut: { staff: number; test: number; demo: number };
  active: { today: number; yesterday: number; last7: number; previous7: number; last30: number };
  daily: EngagementDay[];
  team: { posts: number; answered: number; comments: number; reactions: number };
  retention: { week: string; joined: number; returned: (number | null)[] }[];
  verifiedBy: Record<"gps" | "pin" | "street" | "area" | "saved" | "unknown", number>;
  push: PushFigures & { byType: (PushFigures & { type: string })[] };
  email: { subscribed: number; couldSubscribe: number; sent: number; delivered: number; bounced: number; complained: number };
}
