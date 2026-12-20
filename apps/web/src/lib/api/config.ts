import { versionedApiUrl } from "@myhoodora/api-contract/api-version";

/** `NEXT_PUBLIC_API_URL` (the API, including `/api`), plus the version this build speaks: ".../api/v1". */
export const API_BASE_URL = versionedApiUrl(process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api");

/**
 * `NEXT_PUBLIC_USE_MOCKS=true` runs the whole app — including endpoints that
 * already exist (feed, profile) — against the in-browser mock store, so the
 * frontend can be developed and demoed with no API/DB running.
 */
export const USE_MOCKS = process.env.NEXT_PUBLIC_USE_MOCKS === "true";

/**
 * Which backend endpoints exist today. Services call the real API for
 * "live" ones and the mock store for "planned" ones (docs/api-contract.md
 * has the same table). When the backend ships
 * an endpoint, flip it here — the request/response shapes are already
 * defined in lib/api/types.ts and documented in docs/api-contract.md.
 */
export const ENDPOINTS = {
  "posts.list": "live",
  // Conversation starters from the Hood Team's content bank (contract §37).
  "hoodContent.starters": "live",
  "posts.create": "live",
  "posts.like": "live",
  "posts.delete": "live",
  "auth.emailVerification": "live",
  "support": "live",
  "support.threads": "live",
  "telemetry": "live",
  "moderation.leads": "live",
  "moderation.appeals": "live",
  "business.claim": "live",
  "posts.get": "live",
  "posts.reaction": "live",
  "polls": "live",
  "alerts": "live",
  "comments": "live",
  "users.publicProfile": "live",
  "listings": "live",
  "groups": "live",
  "events.rsvp": "live",
  "chat": "live",
  "notifications": "live",
  "reports": "live",
  "settings": "live",
  // Join a nearby Hood when the address is outside every Hood (contract §16).
  "users.hoodRequest": "live",
  // Photo/video uploads through the API's storage layer (contract §20).
  "media": "live",
  // Browser → storage uploads for videos. Off: the API route streams to disk and on in chunks instead, and direct
  // completion costs a Cloudinary Admin API call (hourly quota on the free plan). Flip with STORAGE_DIRECT_UPLOADS=true.
  "media.direct": "planned",
  // Kindness Reminder check before posting/commenting (contract §12).
  "moderation.check": "live",
  // Header search → /search (contract §12).
  "search": "live",
  "feedback": "live",
  "business": "live",
  "ai.pilot": "live",
  "contact": "live",
  "careers": "live",
  // Admin operations platform (contract §13)
  "admin.session": "live",
  "admin.overview": "live",
  "admin.moderation": "live",
  "admin.neighbours": "live",
  "admin.verification": "live",
  "admin.hoods": "live",
  "admin.content": "live",
  "admin.businesses": "live",
  "admin.marketplace": "live",
  "admin.groups": "live",
  "admin.hoodRequests": "live",
  "admin.signups": "live",
  "admin.inbox": "live",
  "admin.broadcasts": "live",
  "admin.insights": "live",
  // Admin → Analytics: first-party product analytics (contract §59). Live only.
  "admin.analytics": "live",
  "admin.team": "live",
  "admin.settings": "live",
  // Sponsored items in the feed (contract §32). No preview data: the pages say the live API is needed.
  "admin.ads": "live",
  // Feedback prompts and store-review rules (contract §33). Live only, like ads.
  "admin.prompts": "live",
  // The Hood Team's content bank, official posts, activation plans and daily prompts. Live only.
  "admin.hoodContent": "live",
  // Invite codes, "Who invited you?" and the challenge leaderboard (contract §40). Live only.
  "invites": "live",
} as const satisfies Record<string, "live" | "planned">;

export type EndpointKey = keyof typeof ENDPOINTS;

export function isLive(key: EndpointKey): boolean {
  return !USE_MOCKS && ENDPOINTS[key] === "live";
}
