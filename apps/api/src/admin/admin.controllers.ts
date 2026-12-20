import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, Logger, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Connection } from "mongoose";
import { AuditService } from "../audit/audit.service";
import { CreateHoodDto, UpdateHoodDto } from "../hoods/dto/hood.dto";
import { HoodsService } from "../hoods/hoods.service";
import { HoodLeadsService } from "../moderation/hood-leads.service";
import { ModerationRegistry } from "../moderation/moderation-registry";
import { ModerationService } from "../moderation/moderation.service";
import { checkWords } from "../moderation/words-check";
import { ALERT_CATEGORIES, APP_PLATFORMS, compareVersions } from "../platform/platform-settings.schema";
import { normaliseBlockedTerms, PlatformSettingsService } from "../platform/platform-settings.service";
import { AppVersionWatcherService } from "../platform/app-version-watcher.service";
import { PostsService } from "../posts/posts.service";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { withTransaction } from "../shared/db/transaction";
import { Can } from "../shared/authz/can.decorator";
import { ParseObjectIdPipe } from "../shared/http/pagination";
import { StaffUsersService } from "../users/staff-users.service";
import {
  AdminPostQuery,
  AdminReportQuery,
  AiOperatorDto,
  AlertActionDto,
  AlertQueryDto,
  AuditQueryDto,
  BroadcastDto,
  BroadcastTestDto,
  BulkNeighbourDto,
  ContentActionDto,
  DecisionDto,
  EstimateDto,
  HoodQueryDto,
  HoodsNearQuery,
  NeighbourActionDto,
  NeighbourQueryDto,
  SettingsDto,
  TeamRoleDto,
  VerificationQueryDto,
  WordsCheckDto,
} from "./admin.dto";
import { AdminReadService } from "./admin-read.service";
import { BroadcastsService, type Audience } from "./broadcasts.service";
import { ContentActionsService } from "./content-actions.service";
import { AiOperatorService } from "../oauth/ai-operator.service";
import { ApiNotFound, ApiStandardErrors } from "../shared/http/api-docs";

/** §13.1 capability names exposed to the web (owner-only ones omitted). */
const CONTRACT_CAPABILITIES = ["moderation.act", "moderation.suspend", "verification.review", "hoods.manage", "businesses.review", "broadcasts.send", "team.manage", "settings.manage", "ads.manage", "feedback.manage", "content.manage", "engagement.manage", "team.manage.admins", "rewards.unlock", "analytics.person"];

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("admin.access")
@Controller("admin")
export class AdminController {
  private readonly logger = new Logger(AdminController.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly read: AdminReadService,
    private readonly moderation: ModerationService,
    private readonly audit: AuditService,
    private readonly staffUsers: StaffUsersService,
    private readonly hoods: HoodsService,
    private readonly posts: PostsService,
    private readonly registry: ModerationRegistry,
    private readonly settings: PlatformSettingsService,
    private readonly storeWatcher: AppVersionWatcherService,
    private readonly broadcasts: BroadcastsService,
    private readonly leads: HoodLeadsService,
    private readonly contentActions: ContentActionsService,
    private readonly aiOperator: AiOperatorService,
  ) {}

  // ── 13.1 Session & overview ────────────────────────────────────────────────

  @Get("me")
  @ApiOperation({ summary: "Your staff session: role and capabilities (403 for non-staff)" })
  me(@CurrentViewer() v: Viewer) {
    return { uid: v.uid, displayName: v.displayName ?? "Staff", role: v.role, can: v.capabilities.filter((c) => CONTRACT_CAPABILITIES.includes(c)) };
  }

  @Get("overview")
  @ApiOperation({ summary: "What needs attention + weekly pulse + recent staff actions" })
  overview(@Query("everyone") everyone?: string) {
    return this.read.overview(everyone === "true");
  }

  // ── 13.2 Moderation ────────────────────────────────────────────────────────

  @Get("reports")
  @Can("moderation.act")
  @ApiOperation({ summary: "Report queue (one row per reported item), most severe and oldest first" })
  async reports(@Query() q: AdminReportQuery) {
    await this.leads.escalateStale();
    return this.moderation.list(q);
  }

  @Get("reports/:id")
  @Can("moderation.act")
  @ApiOperation({ summary: "Report detail: content, author, reporters (staff only), related, timeline, Lead votes" })
  @ApiOkResponse()
  @ApiNotFound("Report")
  async report(@Param("id", ParseObjectIdPipe) id: string) {
    const [detail, votes] = await Promise.all([this.moderation.detail(id), this.leads.votesFor(id)]);
    return { ...detail, leadVotes: detail.route === "leads" || votes.total ? votes : undefined };
  }

  @Post("reports/:id/claim")
  @ApiOperation({ summary: "Claim a report so no one else works on it (409 if taken)" })
  @Can("moderation.act")
  claim(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string) {
    return this.moderation.setClaim(v, id, true);
  }

  @Post("reports/:id/release")
  @ApiOperation({ summary: "Release your claim on a report" })
  @Can("moderation.act")
  release(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string) {
    return this.moderation.setClaim(v, id, false);
  }

  @Post("reports/:id/actions")
  @ApiOperation({ summary: "Decide: keep · remove_content · warn/restrict/suspend author · escalate" })
  @Can("moderation.act")
  decide(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: DecisionDto) {
    return this.moderation.decide(v, id, body);
  }

  @Get("audit")
  @ApiOperation({ summary: "Moderation history (append-only)" })
  @Can("moderation.act")
  auditLog(@Query() q: AuditQueryDto) {
    return this.audit.list(q);
  }

  // ── 13.3 Neighbours ────────────────────────────────────────────────────────

  @Get("neighbours")
  @ApiOperation({ summary: "Neighbours with filters" })
  async neighbours(@Query() q: NeighbourQueryDto) {
    const page = await this.staffUsers.list(q);
    const items = await Promise.all(page.items.map(async (n) => ({ ...n, counts: await this.read.neighbourCounts(n.uid) })));
    return { ...page, items };
  }

  @Get("neighbours/:uid")
  @ApiOperation({ summary: "Neighbour detail (address for admins only)" })
  @ApiOkResponse()
  @ApiNotFound("Neighbour")
  async neighbour(@CurrentViewer() v: Viewer, @Param("uid") uid: string) {
    const u = await this.staffUsers.get(uid);
    const [row] = await this.staffUsers.toRows([u]);
    // Where someone lives: admins only (contract §13.3). Moderators review address checks from
    // `verificationAttempts` below and from the verification queue.
    const mayReadAddress = v.capabilities.includes("neighbours.address");
    return {
      ...row!,
      // Left out of Insights: ours, or a tester's (PUT /admin/insights/test-accounts/:uid).
      testAccount: u.testAccount === true,
      counts: await this.read.neighbourCounts(uid),
      location: mayReadAddress && u.location?.address ? { address: u.location.address, lat: u.location.lat ?? 0, lng: u.location.lng ?? 0 } : undefined,
      verificationAttempts: (u.verificationAttempts ?? []).map((a) => ({ at: a.at.toISOString(), address: a.address ?? "", point: { lat: a.lat, lng: a.lng }, ...(a.source && { source: a.source }), result: a.result })),
      // Read-and-alerts neighbourhoods besides home (contract §31); staff can remove them.
      secondaryHoods: (u.secondaryHoods ?? []).map((h) => ({ id: h.id, name: h.name, city: h.city, since: new Date(h.since).toISOString() })),
      timeline: await this.audit.forTarget("user", uid),
      // The myHoodoraAI operator role (myhoodora-ai.md §5.4): whether it's granted, and whether it still can be.
      aiOperator: await this.aiOperator.status(uid),
    };
  }

  @Post("neighbours/:uid/ai-operator")
  @ApiOperation({ summary: "Grant or revoke the myHoodoraAI operator role (only before their first sign-in there)" })
  @Can("team.manage")
  async setAiOperator(@CurrentViewer() v: Viewer, @Param("uid") uid: string, @Body() body: AiOperatorDto) {
    return this.aiOperator.set(v, uid, body.grant, body.reason, body.note);
  }

  @Get("neighbours/:uid/posts")
  @ApiOperation({ summary: "A neighbour's posts" })
  neighbourPosts(@Param("uid") uid: string, @Query() q: AdminPostQuery) {
    return this.read.listPosts({ ...q, authorUid: uid, reported: q.reported === "true" });
  }

  @Get("neighbours/:uid/reports")
  @ApiOperation({ summary: "Reports about a neighbour's content" })
  neighbourReports(@Param("uid") uid: string, @Query() q: AdminReportQuery) {
    return this.moderation.list({ ...q, authorUid: uid, status: q.status ?? "all" });
  }

  @Post("neighbours/bulk")
  @ApiOperation({
    summary: "Bulk verify / restrict (max 100)",
    description:
      "Each neighbour is handled on their own: one that can't be changed (unknown, your own account, staff at or above your role) doesn't stop the rest. Returns `{ updated, results: [{ uid, ok, message? }] }` in the order sent. 403 only when you may not take this action on anyone.",
  })
  async bulk(@CurrentViewer() v: Viewer, @Body() body: BulkNeighbourDto) {
    this.assertNeighbourCapability(v, body.action);
    const { uids, ...input } = body;
    // What this person may not do to anyone is refused once, before anything changes.
    this.staffUsers.assertMayTake(v, input);
    const results: { uid: string; ok: boolean; message?: string }[] = [];
    for (const uid of [...new Set(uids)]) {
      try {
        await this.staffUsers.act(v, uid, input);
        results.push({ uid, ok: true });
      } catch (err) {
        // Each action is its own transaction (and its own email), so the ones already done stand.
        // The caller is told exactly which were not, instead of an error that hides the ones that were.
        if (!(err instanceof HttpException)) this.logger.error(`Bulk ${input.action} failed for one neighbour`, err instanceof Error ? err.stack : String(err));
        results.push({ uid, ok: false, message: err instanceof HttpException ? err.message : "Something went wrong on our side." });
      }
    }
    return { updated: results.filter((r) => r.ok).length, results };
  }

  @Post("neighbours/:uid/actions")
  @ApiOperation({ summary: "verify · reject_verification · change_hood · warn · restrict · suspend · reinstate" })
  async act(@CurrentViewer() v: Viewer, @Param("uid") uid: string, @Body() body: NeighbourActionDto) {
    this.assertNeighbourCapability(v, body.action);
    await this.staffUsers.act(v, uid, body);
    return this.neighbour(v, uid);
  }

  private assertNeighbourCapability(v: Viewer, action: NeighbourActionDto["action"]) {
    const needs = action === "verify" || action === "reject_verification" || action === "change_hood" ? "verification.review" : "moderation.act";
    if (!v.capabilities.includes(needs)) throw new ForbiddenException("You don't have access to this.");
  }

  // ── 13.4 Verification queue ────────────────────────────────────────────────

  @Get("verification")
  @ApiOperation({ summary: "Address verification queue (pending review + failed attempts)" })
  @Can("verification.review")
  verification(@Query() q: VerificationQueryDto) {
    return this.staffUsers.verificationQueue(q);
  }

  // ── 13.5 Hoods ─────────────────────────────────────────────────────────────

  @Get("hoods")
  @ApiOperation({ summary: "Hoods with stats" })
  hoodsList(@Query() q: HoodQueryDto) {
    return this.read.listHoods(q);
  }

  // Before hoods/:id, which would otherwise take "places" for an id.
  @Get("hoods/places")
  @ApiOperation({ summary: "Every state and city with a Hood that isn't archived, and how many Hoods each has" })
  hoodPlaces() {
    return this.hoods.placesInUse();
  }

  // Before hoods/:id, which would otherwise take "near" for an id.
  @Get("hoods/near")
  @ApiOperation({ summary: "Every Hood a Hood centred at this point could overlap, nearest first (admin map)" })
  hoodsNear(@Query() q: HoodsNearQuery) {
    return this.hoods.around({ lat: q.lat, lng: q.lng });
  }

  @Get("hoods/:id")
  @ApiOperation({ summary: "Hood detail, 7-day members series and timeline" })
  hood(@Param("id", ParseObjectIdPipe) id: string) {
    return this.read.hoodDetail(id);
  }

  @Get("hoods/:id/members")
  @ApiOperation({ summary: "Members of a Hood" })
  hoodMembers(@Param("id", ParseObjectIdPipe) id: string, @Query() q: NeighbourQueryDto) {
    return this.staffUsers.list({ ...q, hoodId: id });
  }

  @Get("hoods/:id/posts")
  @ApiOperation({ summary: "Posts in a Hood" })
  hoodPosts(@Param("id", ParseObjectIdPipe) id: string, @Query() q: AdminPostQuery) {
    return this.read.listPosts({ ...q, hoodId: id, reported: q.reported === "true" });
  }

  @Get("hoods/:id/reports")
  @ApiOperation({ summary: "Reports in a Hood" })
  hoodReports(@Param("id", ParseObjectIdPipe) id: string, @Query() q: AdminReportQuery) {
    return this.moderation.list({ ...q, hoodId: id, status: q.status ?? "active" });
  }

  @Post("hoods")
  @ApiOperation({ summary: "Create a Hood (409 if it would sit over another Hood's centre; overlapping is allowed)" })
  @Can("hoods.manage")
  async createHood(@CurrentViewer() v: Viewer, @Body() body: CreateHoodDto) {
    const hood = await this.hoods.createAudited(v, body);
    return this.read.hoodDetail(hood.id as string);
  }

  @Patch("hoods/:id")
  @ApiOperation({ summary: "Rename, move, resize, pause or archive a Hood" })
  @Can("hoods.manage")
  async updateHood(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: UpdateHoodDto) {
    const { reason, ...patch } = body;
    await this.hoods.updateAudited(v, id, patch, reason);
    return this.read.hoodDetail(id);
  }

  // ── 13.6 Content ───────────────────────────────────────────────────────────

  @Get("posts")
  @ApiOperation({ summary: "Posts across Hoods (filters incl. reported/removed)" })
  postsList(@Query() q: AdminPostQuery) {
    return this.read.listPosts({ ...q, reported: q.reported === "true" });
  }

  @Get("posts/:id")
  @ApiOperation({ summary: "Post with comments (incl. removed), reports and timeline" })
  post(@Param("id", ParseObjectIdPipe) id: string) {
    return this.read.postDetail(id);
  }

  @Post("posts/:id/actions")
  @ApiOperation({ summary: "Remove or restore a post" })
  @Can("moderation.act")
  postAction(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: ContentActionDto) {
    return this.contentActions.act(v, "post", id, body);
  }

  @Post("comments/:id/actions")
  @ApiOperation({ summary: "Remove or restore a comment" })
  @Can("moderation.act")
  commentAction(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: ContentActionDto) {
    return this.contentActions.act(v, "comment", id, body);
  }

  @Get("alerts")
  @ApiOperation({ summary: "Safety alerts by level (live, urgent, active, resolved, ended)" })
  alerts(@Query() q: AlertQueryDto) {
    return this.read.listAlerts(q);
  }

  @Post("alerts/:id/actions")
  @ApiOperation({ summary: "End, downgrade or remove an alert" })
  @Can("moderation.act")
  async alertAction(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: AlertActionDto) {
    const snap = await this.registry.get("post")!.load(id);
    if (!snap) throw new NotFoundException("Alert not found.");
    const action = body.action === "end" ? "alert_end" : body.action === "downgrade" ? "alert_downgrade" : "remove_content";
    // The change and its audit record together: a staff action with no record of who took it must not exist.
    await withTransaction(this.connection, async (session) => {
      if (body.action === "remove") await this.registry.get("post")!.setRemoved(id, true, v.uid, session);
      else await this.posts.staffAlertAction(id, body.action, v.uid, session);
      await this.audit.record(v, action, { type: "post", id, label: `“${snap.preview.slice(0, 60)}”` }, { reason: body.reason }, session);
    });
    // Open screens hear about it once it is real.
    await this.registry.announce("post", id);
    return { ok: true };
  }

  // ── 13.8 Broadcasts ────────────────────────────────────────────────────────

  @Get("broadcasts")
  @ApiOperation({ summary: "Sent broadcasts" })
  @Can("broadcasts.send")
  broadcastList() {
    return this.broadcasts.list();
  }

  @Post("broadcasts/estimate")
  @ApiOperation({ summary: "Estimated reach for an audience" })
  @Can("broadcasts.send")
  async estimate(@Body() body: EstimateDto) {
    const audience = toAudience(body.audience);
    const [estimatedReach, estimatedEmails] = await Promise.all([this.broadcasts.estimate(audience), this.broadcasts.estimateEmails(audience)]);
    return { estimatedReach, estimatedEmails };
  }

  @Post("broadcasts/test-email")
  @ApiOperation({ summary: "Email this broadcast to yourself first" })
  @Can("broadcasts.send")
  @HttpCode(HttpStatus.NO_CONTENT)
  async testBroadcastEmail(@CurrentViewer() v: Viewer, @Body() body: BroadcastTestDto) {
    await this.broadcasts.sendTest(v, body);
  }

  @Post("broadcasts")
  @ApiOperation({ summary: "Send a broadcast: in-app and push, email to people who said yes to news, or both. 'Everyone' is admin only" })
  @Can("broadcasts.send")
  send(@CurrentViewer() v: Viewer, @Body() body: BroadcastDto) {
    return this.broadcasts.send(v, { title: body.title, body: body.body, audience: toAudience(body.audience), channels: body.channels, href: body.href });
  }

  @Post("broadcasts/:id/retry")
  @ApiOperation({ summary: "Retry a failed broadcast (nobody is notified twice)" })
  @ApiNotFound("Broadcast")
  @Can("broadcasts.send")
  retryBroadcast(@CurrentViewer() v: Viewer, @Param("id", ParseObjectIdPipe) id: string) {
    return this.broadcasts.retry(v, id);
  }

  // ── 13.9 Insights, team, settings ──────────────────────────────────────────

  @Get("insights")
  @ApiOperation({ summary: "30-day insights: sign-ups, verification funnel, activity, reports, kindness reminders" })
  insights(@Query("everyone") everyone?: string) {
    return this.read.insights(everyone === "true");
  }

  @Get("team")
  @ApiOperation({ summary: "Staff list" })
  @Can("team.manage")
  async team() {
    return this.staffUsers.team();
  }

  @Patch("team/:uid")
  @ApiOperation({ summary: "Change a staff role (admin/owner changes need an owner)" })
  @Can("team.manage")
  async setRole(@CurrentViewer() v: Viewer, @Param("uid") uid: string, @Body() body: TeamRoleDto) {
    if (uid === v.uid) throw new BadRequestException("You can't change your own role.");
    await this.staffUsers.setRole(v, uid, body.role);
    return this.staffUsers.team();
  }

  @Get("settings")
  @ApiOperation({ summary: "Platform settings: report reasons, alert windows, analytics re-ask, myHoodora AI link, app store versions, coverage" })
  @Can("settings.manage")
  async getSettings() {
    const [settings, coverageCities] = await Promise.all([this.settings.get(), this.hoods.coverageCities()]);
    return { ...settings, coverageCities };
  }

  @Patch("settings")
  @ApiOperation({ summary: "Update report reasons, alert windows, the analytics re-ask interval, where myHoodora AI links go and the app store versions" })
  @Can("settings.manage")
  async updateSettings(@CurrentViewer() v: Viewer, @Body() body: SettingsDto) {
    for (const [k, hours] of Object.entries(body.alertWindows ?? {})) {
      if (!(ALERT_CATEGORIES as readonly string[]).includes(k) || typeof hours !== "number" || hours < 1 || hours > 24 * 30) {
        throw new BadRequestException("Alert windows must be between 1 hour and 30 days.");
      }
    }
    for (const p of APP_PLATFORMS) {
      const r = body.appUpdates?.[p];
      if (r && compareVersions(r.minimum, r.latest) > 0) throw new BadRequestException("The minimum app version can't be newer than the latest.");
    }
    const next = await this.settings.update({
      alertWindows: body.alertWindows,
      reportReasons: body.reportReasons?.map(({ id, severity, staffOnly }) => ({ id, severity, staffOnly })),
      analyticsReaskDays: body.analyticsReaskDays,
      hoodoraAi: body.hoodoraAi,
      appUpdates: body.appUpdates,
      appUpdatesAuto: body.appUpdatesAuto,
      blockedTerms: body.blockedTerms,
      nudgeTerms: body.nudgeTerms,
      blockedSites: body.blockedSites,
      digestOn: body.digestOn,
      appPrompts: body.appPrompts,
    });
    await this.audit.record(v, "settings_update", { type: "settings", id: "platform", label: "Platform settings" });
    return { ...next, coverageCities: await this.hoods.coverageCities() };
  }

  @Post("settings/words/check")
  @HttpCode(200)
  @ApiOperation({
    summary: "Try a sentence against the word lists: refused, a kindness nudge, or fine, and which of your words did it",
    description: "Uses the saved lists (built-in and admins'), or the unsaved `blockedTerms` / `nudgeTerms` sent with it. Nothing is stored. Built-in words aren't named, so the list isn't published.",
  })
  @ApiOkResponse({ schema: { example: { verdict: "blocked", source: "admin", term: "olosho*", nudge: null } } })
  @Can("settings.manage")
  async checkWords(@Body() body: WordsCheckDto) {
    await this.settings.get();
    return checkWords(body.text, { blockedTerms: body.blockedTerms && normaliseBlockedTerms(body.blockedTerms), nudgeTerms: body.nudgeTerms && normaliseBlockedTerms(body.nudgeTerms) });
  }

  @Post("settings/app-updates/check")
  @ApiOperation({ summary: "Check the App Store and Google Play now and move the app versions as the automatic check would" })
  @Can("settings.manage")
  async checkStores() {
    await this.storeWatcher.check();
    const [settings, coverageCities] = await Promise.all([this.settings.get(), this.hoods.coverageCities()]);
    return { ...settings, coverageCities };
  }
}

function toAudience(a: { type: Audience["type"]; hoodIds?: string[]; uids?: string[] }): Audience {
  if (a.type === "hood") return { type: "hood", hoodIds: a.hoodIds ?? [] };
  if (a.type === "user") return { type: "user", uids: a.uids ?? [] };
  return { type: a.type };
}
