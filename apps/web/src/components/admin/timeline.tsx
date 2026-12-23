import { Ban, CheckCircle2, CircleDot, Eye, Flag, MailCheck, Megaphone, MessageSquarePlus, ShieldAlert, ShieldCheck, Trash2, Undo2, UserCog } from "lucide-react";
import type { AuditAction, AuditEvent } from "@/lib/api/admin/types";
import { dateTimeLabel, timeAgo } from "./format";

const VERB: Partial<Record<AuditAction, string>> = {
  keep: "kept (no violation)",
  remove_content: "removed",
  restore_content: "restored",
  warn_author: "warned the author of",
  restrict_author: "restricted",
  suspend_author: "suspended",
  escalate: "escalated",
  verify: "verified",
  reject_verification: "rejected verification for",
  change_hood: "moved",
  warn: "warned",
  restrict: "restricted",
  suspend: "suspended",
  reinstate: "reinstated",
  hood_create: "created the Hood",
  hood_update: "updated the Hood",
  hood_archive: "archived the Hood",
  business_approve: "approved",
  business_request_info: "asked for more info from",
  business_reject: "rejected",
  business_suspend: "suspended the page",
  broadcast_send: "sent the broadcast",
  role_change: "changed the role of",
  alert_end: "ended the alert",
  alert_downgrade: "downgraded the urgent alert",
  inbox_reply: "replied to",
  inbox_start: "started a conversation:",
  claim: "started reviewing",
  settings_update: "updated",
  lead_appoint: "made a Hood Lead in",
  lead_remove: "removed a Hood Lead from",
  appeal_filed: "appealed the decision on",
  appeal_upheld: "upheld the decision on",
  appeal_overturned: "overturned the decision on",
  business_claim: "claimed the Business Page",
  hood_request: "asked to join",
  hood_request_cancel: "withdrew their request to join",
  hood_self_change: "moved themselves to",
  account_closed_under_age: "closed an under-18 account:",
  analytics_chart_removed: "removed the chart",
  analytics_chart_saved: "saved the chart",
  analytics_cohort_created: "created the group",
  analytics_cohort_deleted: "deleted the group",
  analytics_timeline_view: "looked at the activity of",
  engagement_settings: "changed the challenge settings for",
  flag_created: "created the flag",
  flag_updated: "changed the flag",
  flag_deleted: "deleted the flag",
  greeting_create: "created the greeting",
  greeting_delete: "deleted the greeting",
  greeting_on: "switched on the greeting",
  greeting_off: "switched off the greeting",
  greeting_update: "changed the greeting",
  campaign_on: "switched on the campaign",
  campaign_off: "switched off the campaign",
  campaign_update: "changed the campaign",
  hood_assignment: "changed the Hoods looked after by",
  hood_content_activation: "sent",
  hood_content_cancel: "cancelled",
  hood_content_compose: "scheduled",
  hood_content_daily: "changed the daily prompt:",
  hood_content_import: "imported",
  hood_content_item_create: "added",
  hood_content_item_delete: "deleted",
  hood_content_item_update: "changed",
  hood_request_decline: "declined the request from",
  invite_reassign: "reassigned the invite of",
  invite_reviewed: "reviewed the invite of",
  invite_void: "voided the invite of",
  rewards_claims_export: "downloaded the",
  rewards_lock: "locked the prizes in",
  rewards_unlock_request: "asked to unlock the prizes in",
  rewards_outcome: "changed the prize",
  rewards_play_review: "reviewed a play in",
  rewards_settings: "changed the settings of",
  season_create: "created the season",
  season_delete: "deleted the season",
  season_update: "changed the season",
  secondary_hood_add: "added a second Hood:",
  secondary_hood_remove: "removed a second Hood:",
  post_pin: "pinned",
  post_unpin: "unpinned",
  achievement_grant: "gave a badge to",
  achievement_revoke: "took a badge from",
  builder_grant: "made a Hood Builder:",
  builder_revoke: "removed the Hood Builder badge from",
  test_account_on: "marked as a test account:",
  test_account_off: "unmarked as a test account:",
};

const ICON: Partial<Record<AuditAction, React.ComponentType<{ className?: string }>>> = {
  remove_content: Trash2,
  restore_content: Undo2,
  keep: CheckCircle2,
  verify: ShieldCheck,
  restrict: ShieldAlert,
  restrict_author: ShieldAlert,
  suspend: Ban,
  suspend_author: Ban,
  escalate: Flag,
  claim: Eye,
  broadcast_send: Megaphone,
  role_change: UserCog,
  inbox_reply: MailCheck,
  inbox_start: MessageSquarePlus,
};

/** Their notes are written by the API in plain words ("Weight 2 · Stock 20"), not typed by staff: no quotes. */
const SETTINGS_ACTIONS = new Set(["rewards_settings", "rewards_outcome", "engagement_settings", "campaign_on", "campaign_off", "campaign_update", "greeting_on", "greeting_off", "greeting_update"]);

export function auditSentence(e: AuditEvent) {
  return `${e.actor.displayName} ${VERB[e.action] ?? e.action.replace(/_/g, " ")} ${e.target.label}`;
}

/** What already happened here, newest first. */
export function Timeline({ events, empty = "Nothing has happened here yet." }: { events: AuditEvent[]; empty?: string }) {
  if (!events.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-border">
      {events.map((e) => {
        const Icon = ICON[e.action] ?? CircleDot;
        return (
          <li key={e.id} className="relative flex gap-3">
            <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
              <Icon className="size-3.5" />
            </span>
            <div className="min-w-0 text-sm break-words">
              <p>
                <span className="font-semibold">{e.actor.displayName}</span> {VERB[e.action] ?? e.action.replace(/_/g, " ")}{" "}
                <span className="font-medium">{e.target.label}</span>
              </p>
              {(e.reason || e.note) && (
                <p className="mt-0.5 text-muted-foreground">
                  {e.reason}
                  {e.note ? (SETTINGS_ACTIONS.has(e.action) ? `${e.reason ? " · " : ""}${e.note}` : ` · “${e.note}”`) : ""}
                </p>
              )}
              <p className="mt-0.5 text-xs text-muted-foreground" title={dateTimeLabel(e.at)}>
                {timeAgo(e.at)} · {e.actor.role}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
