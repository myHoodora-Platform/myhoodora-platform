import type { AppStoreStatus, AppUpdatesAuto, AppUpdatesDraft } from "@/lib/app-updates";
import type { SupportAttachment } from "@myhoodora/api-contract/support";
/**
 * Admin API types — mirror docs/api-contract.md §13 exactly. When the
 * backend ships an endpoint, these shapes are what it must return.
 */
import type { ReportReason } from "../types";

// ── Shared ──────────────────────────────────────────────────────────────────

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ListQuery {
  q?: string;
  page?: number;
  pageSize?: number;
  /** "field:asc" | "field:desc" */
  sort?: string;
}

/** Owners are admins who can also appoint admins (and other owners). */
export type AdminRole = "moderator" | "admin" | "owner";

export type Capability =
  | "moderation.act"
  | "moderation.suspend"
  | "verification.review"
  | "hoods.manage"
  | "businesses.review"
  | "broadcasts.send"
  | "team.manage"
  | "settings.manage"
  /** Sponsored items in the feed. */
  | "ads.manage"
  /** Feedback prompts, their answers, and store-review rules. */
  | "feedback.manage"
  | "content.manage"
  | "engagement.manage"
  /** Owner only: unlock the festive prize tier. */
  | "rewards.unlock"
  /** Owner only: grant or revoke admin/owner. */
  | "team.manage.admins"
  /** Owner and admins: one person's activity timeline in Admin → Analytics, with a reason (audited). */
  | "analytics.person";

export interface AdminSession {
  uid: string;
  displayName: string;
  role: AdminRole;
  can: Capability[];
  /** Mock mode only: the role is a local preview, not a real permission. */
  preview?: boolean;
}

export interface Trend {
  value: number;
  previous: number;
}

// ── Audit ───────────────────────────────────────────────────────────────────

export type ModerationAction = "keep" | "remove_content" | "warn_author" | "restrict_author" | "suspend_author" | "escalate";

export type AuditAction =
  | ModerationAction
  | "restore_content"
  | "verify"
  | "reject_verification"
  | "change_hood"
  | "warn"
  | "restrict"
  | "suspend"
  | "reinstate"
  | "hood_create"
  | "hood_update"
  | "hood_archive"
  | "business_approve"
  | "business_request_info"
  | "business_reject"
  | "business_suspend"
  | "broadcast_send"
  | "role_change"
  | "alert_end"
  | "alert_downgrade"
  | "inbox_reply"
  | "inbox_start"
  | "claim"
  | "settings_update"
  | "lead_appoint"
  | "lead_remove"
  | "appeal_filed"
  | "appeal_upheld"
  | "appeal_overturned"
  | "business_claim"
  | "hood_request"
  | "hood_request_cancel"
  | "hood_self_change"
  | "account_closed_under_age"
  | "analytics_chart_removed"
  | "analytics_chart_saved"
  | "analytics_cohort_created"
  | "analytics_cohort_deleted"
  | "analytics_timeline_view"
  | "engagement_settings"
  | "flag_created"
  | "flag_updated"
  | "flag_deleted"
  | "greeting_create"
  | "greeting_delete"
  | "greeting_on"
  | "greeting_off"
  | "greeting_update"
  | "campaign_on"
  | "campaign_off"
  | "campaign_update"
  | "hood_assignment"
  | "hood_content_activation"
  | "hood_content_cancel"
  | "hood_content_compose"
  | "hood_content_daily"
  | "hood_content_import"
  | "hood_content_item_create"
  | "hood_content_item_delete"
  | "hood_content_item_update"
  | "hood_request_decline"
  | "invite_reassign"
  | "invite_reviewed"
  | "invite_void"
  | "rewards_claims_export"
  | "rewards_lock"
  | "rewards_unlock_request"
  | "rewards_outcome"
  | "rewards_play_review"
  | "rewards_settings"
  | "season_create"
  | "season_delete"
  | "season_update"
  | "secondary_hood_add"
  | "secondary_hood_remove"
  | "post_pin"
  | "post_unpin"
  | "achievement_grant"
  | "achievement_revoke"
  | "builder_grant"
  | "builder_revoke"
  | "test_account_on"
  | "test_account_off";

export interface AuditEvent {
  id: string;
  at: string;
  actor: { uid: string; displayName: string; role: string };
  action: AuditAction;
  target: { type: string; id: string; label: string };
  reason?: string;
  note?: string;
}

// ── Moderation ──────────────────────────────────────────────────────────────

export type ReportStatus = "open" | "under_review" | "escalated" | "resolved" | "dismissed";
export type ReportSeverity = "high" | "medium" | "low";
export type ReportTargetType = "post" | "comment" | "listing" | "message" | "user" | "group" | "business";

export interface AdminReport {
  id: string;
  target: { type: ReportTargetType; id: string; preview: string; authorUid?: string; hoodId?: string };
  reasons: { reason: ReportReason; count: number }[];
  reporterCount: number;
  firstReportedAt: string;
  lastReportedAt: string;
  severity: ReportSeverity;
  status: ReportStatus;
  assignee?: { uid: string; displayName: string };
  resolution?: { action: ModerationAction; reason: string; note?: string; by: string; at: string };
  /** "leads" while volunteer Hood Leads are voting on it (staff can still decide). */
  route?: "staff" | "leads";
}

export interface ReportDetail extends AdminReport {
  content: ReportedContent;
  /** Hood Lead votes so far (the split is only shown to staff). */
  leadVotes?: { total: number; remove: number; maybe_remove: number; keep: number };
  author?: NeighbourSummary & { priorActions: AuditEvent[] };
  hood?: { id: string; name: string; city: string };
  reports: { reason: ReportReason; details?: string; reporter: { uid: string; displayName: string }; at: string }[];
  related: AdminReport[];
  timeline: AuditEvent[];
}

export type ReportedContent =
  | { kind: "post"; message: string; category: string; createdAt: string; media: string[]; urgent?: boolean; removed: boolean }
  | { kind: "comment"; message: string; createdAt: string; onPost: { id: string; message: string }; removed: boolean }
  | { kind: "listing"; title: string; description: string; priceNaira: number | null; createdAt: string; removed: boolean }
  | { kind: "user"; displayName: string; bio?: string }
  | { kind: "other"; label: string };

export interface ModerationActionInput {
  action: ModerationAction;
  reason: string;
  note?: string;
  restrictDays?: number;
}

// ── Neighbours ──────────────────────────────────────────────────────────────

export type VerificationStatus = "unverified" | "pending_review" | "verified" | "rejected";
export type AccountStatus = "active" | "restricted" | "suspended";

export interface NeighbourSummary {
  uid: string;
  displayName: string;
  role: "member" | AdminRole;
  hood?: { id: string; name: string };
  verificationStatus: VerificationStatus;
  accountStatus: AccountStatus;
}

export interface AdminNeighbour extends NeighbourSummary {
  email: string;
  photoURL?: string;
  restrictedUntil?: string;
  joinedAt: string;
  lastActiveAt?: string;
  /** Left out of insights and the campaign's scores. */
  testAccount?: boolean;
  counts: { posts: number; reportsAgainst: number; reportsFiled: number };
}

export interface VerificationAttempt {
  at: string;
  address: string;
  point: { lat: number; lng: number };
  /** How the point was found (contract §47). Missing on older attempts and from builds that don't send it. */
  source?: "gps" | "pin" | "street" | "area" | "saved";
  result: "matched" | "outside_coverage" | "low_accuracy" | "mismatch";
}

export interface NeighbourDetail extends AdminNeighbour {
  location?: { address: string; lat: number; lng: number };
  /** Neighbourhoods they read and hear alerts from besides home (contract §31). */
  secondaryHoods?: { id: string; name: string; city?: string; since: string }[];
  verificationAttempts: VerificationAttempt[];
  timeline: AuditEvent[];
  /** The myHoodoraAI operator role (docs/integrations/myhoodora-ai.md §5.4). */
  aiOperator?: AiOperatorStatus;
}

export interface AiOperatorStatus {
  granted: boolean;
  /** Signed in to myHoodoraAI already, so the role can no longer be granted. */
  signedIn: boolean;
}

export type NeighbourAction = "verify" | "reject_verification" | "change_hood" | "warn" | "restrict" | "suspend" | "reinstate";

export interface NeighbourActionInput {
  action: NeighbourAction;
  hoodId?: string;
  days?: number;
  reason: string;
  note?: string;
}

export interface VerificationCase {
  uid: string;
  displayName: string;
  submittedAt: string;
  address: string;
  point: { lat: number; lng: number };
  nearestHoods: { id: string; name: string; distanceMeters: number }[];
  attempts: number;
  lastError?: "outside_coverage" | "low_accuracy" | "mismatch";
  status: "pending_review" | "failed";
  /** The nearby Hood they asked to join (contract §16); approve into this one. */
  requestedHood?: { id: string; name: string };
  /** Who invited them (contract §40). Invited by a verified neighbour: listed first. */
  invitedBy?: { uid: string; displayName: string; verified: boolean; hoodName?: string };
}

// ── Hoods ───────────────────────────────────────────────────────────────────

export type HoodStatus = "active" | "paused" | "archived";

/** Where a Hood is: GET /admin/hoods/near, for drawing the Hoods around a point. */
export interface HoodFootprint {
  id: string;
  name: string;
  city: string;
  status: HoodStatus;
  center: { lat: number; lng: number };
  radiusMeters: number;
}

export interface AdminHood {
  id: string;
  name: string;
  city: string;
  /** The state the city is in. Null on an older Hood until its state is set. */
  state: string | null;
  country: string;
  description?: string;
  center: { lat: number; lng: number };
  radiusMeters: number;
  status: HoodStatus;
  stats: { members: number; verifiedPct: number; posts7d: number; openReports: number; growth7d: number };
  createdAt: string;
}

/** A state and city with Hoods that aren't archived (GET /admin/hoods/places). */
export interface HoodPlace {
  state: string | null;
  city: string;
  hoods: number;
}

export interface HoodDetail extends AdminHood {
  members7d: { day: string; members: number }[];
  timeline: AuditEvent[];
}

export interface CreateHoodInput {
  name: string;
  city: string;
  state: string;
  country: string;
  center: { lat: number; lng: number };
  radiusMeters: number;
  description?: string;
}

// ── Content ─────────────────────────────────────────────────────────────────

export interface AdminPost {
  id: string;
  message: string;
  category: string;
  urgent?: boolean;
  author: { uid: string; displayName: string };
  hood?: { id: string; name: string };
  createdAt: string;
  status: "visible" | "removed";
  reactions: number;
  comments: number;
  openReports: number;
}

export interface AdminComment {
  id: string;
  message: string;
  author: { uid: string; displayName: string };
  createdAt: string;
  status: "visible" | "removed";
}

export interface PostDetail extends AdminPost {
  media: string[];
  commentsList: AdminComment[];
  reports: AdminReport[];
  timeline: AuditEvent[];
  alertCategory?: string;
}

export interface AdminListing {
  id: string;
  title: string;
  priceNaira: number | null;
  category: string;
  seller: { uid: string; displayName: string };
  hood?: { id: string; name: string };
  createdAt: string;
  status: "active" | "sold" | "removed";
  openReports: number;
}

export interface AdminGroup {
  id: string;
  name: string;
  privacy: string;
  category: string;
  members: number;
  official: boolean;
  hood?: { id: string; name: string };
  createdAt: string;
  status: "active" | "archived";
  openReports: number;
}

// ── Businesses ──────────────────────────────────────────────────────────────

export type BusinessStatus = "applied" | "info_requested" | "verified" | "rejected" | "suspended";

export interface AdminBusiness {
  id: string;
  name: string;
  category: string;
  owner: { name: string; email: string; phone: string };
  areasServed: string[];
  status: BusinessStatus;
  cacNumber?: string;
  appliedAt: string;
  openReports: number;
}

export interface BusinessDetail extends AdminBusiness {
  description: string;
  address?: string;
  checks: { phone: "verified" | "pending" | "failed"; cac: "matched" | "not_provided" | "pending" | "mismatch" };
  wantsAdsUpdates: boolean;
  timeline: AuditEvent[];
}

// ── Inbox & broadcasts ──────────────────────────────────────────────────────

export type InboxStatus = "open" | "waiting" | "resolved";

export interface InboxThread {
  id: string;
  /** "staff": a conversation a team member started with a neighbour. */
  source: "in_app" | "contact_form" | "feedback" | "staff";
  topic: string;
  subject: string;
  from: { uid?: string; name: string; email: string };
  status: InboxStatus;
  priority: "low" | "normal" | "high";
  assignee?: { uid: string; displayName: string };
  messages: { from: "user" | "staff"; body: string; at: string; by?: string; attachments?: SupportAttachment[] }[];
  createdAt: string;
  updatedAt: string;
}

export type BroadcastAudience = { type: "all" } | { type: "unverified" } | { type: "hood"; hoodIds: string[] } | { type: "user"; uids: string[] };

export interface Broadcast {
  id: string;
  title: string;
  body: string;
  audience: BroadcastAudience;
  audienceLabel: string;
  reach: number;
  sentAt: string;
  sentBy: string;
  /** Delivery runs after the request, in batches. Absent (older rows, preview) means sent. */
  status?: "sending" | "sent" | "failed";
  /** Notifications written so far (equals `reach` once sent). */
  delivered?: number;
  channels?: BroadcastChannel[];
  href?: string;
  /** Opened in someone's notifications list. */
  read?: number;
  push?: { devices: number; handedOver: number; opened: number };
  email?: {
    /** Stays "sending" when the day's email limit is reached: the rest go the next morning. */
    status: "sending" | "sent";
    reach: number;
    sent: number;
    delivered: number;
    bounced: number;
    complained: number;
    failed: number;
  } | null;
}

/** "app": the notifications list and a push. "email": only people who said yes to news by email. */
export type BroadcastChannel = "app" | "email";

// ── Insights, team, settings ────────────────────────────────────────────────

export interface Insights {
  signups: { day: string; count: number }[];
  verifiedFunnel: { started: number; verified: number; failed: number };
  activeByHood: { hood: string; members: number; posts7d: number }[];
  reportsByReason: { reason: string; count: number }[];
  medianResolveHours: number | null;
  kindnessPrompts: number | null;
}

export interface AdminOverview {
  attention: {
    openReports: number;
    urgentReports: number;
    oldestOpenReportAt: string | null;
    pendingVerifications: number;
    businessApplications: number;
    unansweredInbox: number;
    liveUrgentAlerts: number;
    /** Appeals waiting for a reviewer. */
    openAppeals?: number;
    /** Requests to follow another neighbourhood or to move, waiting for staff (contract §31). */
    pendingHoodRequests?: number;
  };
  pulse: { newNeighbours: Trend; posts: Trend; activeHoods: Trend; medianResolveHours: Trend };
  recentActions: AuditEvent[];
}

export interface PlatformSettings {
  reportReasons: { id: string; label: string; severity: ReportSeverity; staffOnly: boolean }[];
  coverageCities: { state?: string | null; city: string; hoods: number }[];
  /** Days before the app asks again someone who said no to usage analytics; 0 never asks again. */
  analyticsReaskDays: number;
  /** Where "myHoodora AI" links go: our /ai page, or the AI Studio site (studioUrl is kept while the page is chosen). */
  hoodoraAi: { target: "page" | "studio"; studioUrl: string };
  /** Latest and minimum app store versions per platform, and each store page ("" while not in that store). */
  appUpdates: AppUpdatesDraft;
  /** Latest follows the stores; Minimum follows Latest after this many days (0: only by hand). */
  appUpdatesAuto: AppUpdatesAuto;
  /** Read-only: what each store showed at the API's last check. */
  appStoreStatus: Record<"android" | "ios", AppStoreStatus>;
  /** Admins' extra words and phrases the content filter refuses (the built-in ones aren't listed). "word*" also covers longer words starting with it. */
  blockedTerms: string[];
  /** Admins' extra Kindness Reminder words: the writer is asked to think again and can still post. */
  nudgeTerms: string[];
  /** Sites people can't link to: posts, comments and messages linking there are refused, and they get no preview card. Bare names; each covers its subdomains. */
  blockedSites?: string[];
  /** The neighbourhood digest email is being sent (contract §58). */
  digestOn?: boolean;
  /** "Get the app" prompts on the mobile website (contract §43). */
  appPrompts?: import("@myhoodora/api-contract/app-config").AppPrompts;
}

export interface SignupEntry {
  id: string;
  type: "ai_pilot" | "talent";
  name: string;
  email: string;
  detail: string;
  at: string;
}

// ── Hood Leads & appeals ────────────────────────────────────────────────────

export interface HoodLead {
  uid: string;
  displayName: string;
  photoURL?: string;
  since: string;
}

export type AppealStatus = "open" | "upheld" | "overturned";

export interface AdminAppeal {
  id: string;
  caseId: string;
  /** "author": about their own content/account · "reporter": we kept something they reported. */
  party: "author" | "reporter";
  by: { uid: string; displayName: string };
  reason: string;
  decision: { action: ModerationAction; reason: string; byUid: string; at: string };
  target: { type: string; id: string; preview: string };
  status: AppealStatus;
  outcome?: { reason: string; by: string; at: string };
  createdAt: string;
}

/** What the address lookup found (contract §49): `GET /admin/lookup-outcomes`. */
export type LookupOutcome = "street" | "area" | "city" | "not_found" | "timeout" | "error";

export interface LookupOutcomeReport {
  days: number;
  /** The first Lagos day counted. */
  since: string;
  totals: Record<LookupOutcome, number>;
  /** Neither the street nor the area found, most first (top 50). `hood`: a Hood has exactly this name. */
  notFound: { city: string; area: string; n: number; hood: { id: string; name: string; city: string } | null }[];
  /** Of the not-found lookups, how many were for a Hood's name. */
  notFoundHoodNames: number;
  /** The area was found but not the street, most first (top 20). */
  streetMissed: { city: string; area: string; n: number }[];
}

/** One state's or city's open Hoods and neighbours (contract §50). */
export interface PlaceSpread {
  hoods: number;
  withNeighbours: number;
  neighbours: number;
}

/** `GET /admin/insights/spread`: where neighbours are now (contract §50). */
export interface HoodSpread {
  hoods: { open: number; withNeighbours: number; empty: number; activated: number };
  /** Neighbours a Hood needs to count as activated (the activation dashboard's bar). */
  activatedAt: number;
  neighbours: { verified: number; inClosedHoods: number; withoutHood: number };
  /** Everyone signed up and not closed, by where they are with verification. */
  people: { total: number; verified: number; pendingReview: number; failed: number; neverTried: number; rejected: number };
  /** Join requests staff haven't answered, by the Hood asked for (top 20). */
  joinRequests: { total: number; byHood: { id: string; name: string; city: string; requests: number }[] };
  concentration: { top5Share: number; medianPerHood: number };
  buckets: { label: string; hoods: number }[];
  byState: (PlaceSpread & { state: string })[];
  byCity: (PlaceSpread & { city: string; state: string })[];
  topHoods: { id: string; name: string; city: string; neighbours: number }[];
  emptyHoods: { id: string; name: string; city: string; state: string }[];
}


/** `POST /admin/settings/words/check`: what a sentence would meet. */
export interface WordsCheck {
  verdict: "blocked" | "nudge" | "fine";
  source: "built_in" | "admin" | "threat" | null;
  /** The admin's blocked word that matched (built-in words aren't named). */
  term: string | null;
  nudge: { reasons: ("insult" | "threat" | "shouting")[]; term: string | null } | null;
}
