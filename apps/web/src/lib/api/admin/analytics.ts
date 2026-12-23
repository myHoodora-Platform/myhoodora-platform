import type { User } from "firebase/auth";
import type { AnalyticsBreakdown, AnalyticsChart, AnalyticsCohort, AnalyticsTaps, CohortRules, AnalyticsConsentPeople, AnalyticsConsentSummary, AnalyticsEventName, AnalyticsFindings, AnalyticsFlows, AnalyticsFunnel, AnalyticsOverview, AnalyticsRetention, AnalyticsScreens, AnalyticsTimeline, AnalyticsTrend } from "@myhoodora/api-contract/analytics";
import { ApiError, apiFetch } from "../client";
import { isLive } from "../config";
import { adminGet, adminSend } from "./http";

export type { AnalyticsBreakdown };

function requireLive(): void {
  if (!isLive("admin.analytics")) throw new ApiError("Analytics needs the live API. Turn off preview mode to see it.", 503, "server");
}
/** Who the figures cover: neighbours only (or everyone), and optionally one saved group. */
export interface Scope {
  everyone: boolean;
  cohort?: string;
}
const who = (s: Scope) => ({ ...(s.everyone && { everyone: "true" }), ...(s.cohort && { cohort: s.cohort }) });

/** live: GET /admin/analytics/overview (contract §59). */
export function getAnalyticsOverview(user: User, days: number, scope: Scope): Promise<AnalyticsOverview> {
  requireLive();
  return adminGet(user, "/analytics/overview", { days, ...who(scope) });
}

/** live: GET /admin/analytics/trend. */
export function getAnalyticsTrend(user: User, event: AnalyticsEventName, days: number, breakdown: AnalyticsBreakdown, scope: Scope): Promise<AnalyticsTrend> {
  requireLive();
  return adminGet(user, "/analytics/trend", { event, days, breakdown, ...who(scope) });
}

/** live: GET /admin/analytics/funnel. */
export function getAnalyticsFunnel(user: User, steps: AnalyticsEventName[], days: number, within: number, scope: Scope): Promise<AnalyticsFunnel> {
  requireLive();
  return adminGet(user, "/analytics/funnel", { steps: steps.join(","), days, within, ...who(scope) });
}

/** live: GET /admin/analytics/retention. */
export function getAnalyticsRetention(user: User, event: AnalyticsEventName, weeks: number, scope: Scope): Promise<AnalyticsRetention> {
  requireLive();
  return adminGet(user, "/analytics/retention", { event, weeks, ...who(scope) });
}

/** live: GET /admin/analytics/screens. */
export function getAnalyticsScreens(user: User, days: number, scope: Scope): Promise<AnalyticsScreens> {
  requireLive();
  return adminGet(user, "/analytics/screens", { days, ...who(scope) });
}

/** live: GET /admin/analytics/people/:uid. Owner and admins; the reason is kept in the audit log. Never retried. */
export function getAnalyticsTimeline(user: User, uid: string, reason: string, days: number): Promise<AnalyticsTimeline> {
  requireLive();
  return adminGet(user, `/analytics/people/${encodeURIComponent(uid)}`, { reason, days });
}

/** live: GET /admin/analytics/flows: paths between screens, and for one screen where people came from and went. */
export function getAnalyticsFlows(user: User, days: number, scope: Scope, screen?: string): Promise<AnalyticsFlows> {
  requireLive();
  return adminGet(user, "/analytics/flows", { days, ...(screen && { screen }), ...who(scope) });
}

/** live: GET /admin/analytics/findings: plain-words findings worked out from the figures. */
export function getAnalyticsFindings(user: User, days: number, scope: Scope): Promise<AnalyticsFindings> {
  requireLive();
  return adminGet(user, "/analytics/findings", { days, ...who(scope) });
}

/** live: GET /admin/analytics/consent: how many said yes or no to "Help improve myHoodora". */
export function getAnalyticsConsent(user: User, scope: Scope): Promise<AnalyticsConsentSummary> {
  requireLive();
  return adminGet(user, "/analytics/consent", who(scope));
}

/** live: GET /admin/analytics/consent/people: who said no (or yes). Owner and admins. */
export function getAnalyticsConsentPeople(user: User, choice: "granted" | "denied", page: number): Promise<AnalyticsConsentPeople> {
  requireLive();
  return adminGet(user, "/analytics/consent/people", { choice, page, pageSize: 25 });
}

/** live: GET /admin/analytics/taps: where people tap on each screen, rage and dead taps (after a yes only). */
export function getAnalyticsTaps(user: User, days: number, scope: Scope, screen?: string, view?: string): Promise<AnalyticsTaps> {
  requireLive();
  return adminGet(user, "/analytics/taps", { days, ...(screen && { screen }), ...(view && { view }), ...who(scope) });
}

/** live: GET /admin/analytics/cohorts: saved groups of people by traits. */
export function listCohorts(user: User): Promise<AnalyticsCohort[]> {
  requireLive();
  return adminGet(user, "/analytics/cohorts");
}

/** live: GET /admin/analytics/cohorts/hoods: open Hoods to pick from. */
export function listCohortHoods(user: User): Promise<{ id: string; name: string; city: string | null }[]> {
  requireLive();
  return adminGet(user, "/analytics/cohorts/hoods");
}

/** live: POST /admin/analytics/cohorts/preview: how many people the rules match now. */
export function previewCohort(user: User, rules: CohortRules): Promise<{ size: number }> {
  requireLive();
  return adminSend(user, "/analytics/cohorts/preview", { rules });
}

/** live: POST /admin/analytics/cohorts (audited). */
export function createCohort(user: User, name: string, rules: CohortRules): Promise<AnalyticsCohort & { size: number }> {
  requireLive();
  return adminSend(user, "/analytics/cohorts", { name, rules });
}

/** live: DELETE /admin/analytics/cohorts/:id (audited). */
export async function deleteCohort(user: User, id: string): Promise<void> {
  requireLive();
  await apiFetch<void>(user, `/admin/analytics/cohorts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** live: GET /admin/analytics/charts: the team's board. */
export function listCharts(user: User): Promise<AnalyticsChart[]> {
  requireLive();
  return adminGet(user, "/analytics/charts");
}

/** live: POST /admin/analytics/charts (audited). */
export function saveChart(user: User, chart: Pick<AnalyticsChart, "title" | "kind" | "params">): Promise<AnalyticsChart> {
  requireLive();
  return adminSend(user, "/analytics/charts", chart);
}

/** live: POST /admin/analytics/charts/:id/move → the board in its new order. */
export function moveChart(user: User, id: string, direction: "up" | "down"): Promise<AnalyticsChart[]> {
  requireLive();
  return adminSend(user, `/analytics/charts/${encodeURIComponent(id)}/move`, { direction });
}

/** live: DELETE /admin/analytics/charts/:id (audited). */
export async function deleteChart(user: User, id: string): Promise<void> {
  requireLive();
  await apiFetch<void>(user, `/admin/analytics/charts/${encodeURIComponent(id)}`, { method: "DELETE" });
}
