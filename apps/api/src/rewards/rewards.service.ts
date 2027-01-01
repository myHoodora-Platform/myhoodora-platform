import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { changeNote } from "../audit/domain/audit-notes";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { randomInt } from "node:crypto";
import type { Connection, QueryFilter, Model } from "mongoose";
import { AuditService } from "../audit/audit.service";
import { CampaignsService } from "../campaigns/campaigns.module";
import { lagosDay } from "../engagement/domain/streak";
import { FunnelService } from "../funnel/funnel.module";
import { HOOD_TEAM_UID } from "../hood-content/domain/hood-team";
import { EngagementService } from "../engagement/engagement.service";
import { InvitesService } from "../invites/invites.service";
import { withTransaction } from "../shared/db/transaction";
import { searchRegex, type Page } from "../shared/http/pagination";
import type { Viewer } from "../shared/auth/viewer";
import { User } from "../users/schemas/user.schema";
import {
  CLIENT_ID,
  effectiveWeights,
  formatFor,
  normalPhone,
  oddsTable,
  PHONE_PRIZES,
  ACCOUNT_EMAIL_PRIZES,
  ACTIVE_WINDOW_DAYS,
  pick,
  REWARD_FORMATS,
  SEED_OUTCOMES,
  unlockMissing,
  type ClaimStatus,
  type OutcomeRule,
  type PlayContext,
  type RewardFormat,
} from "./domain/rewards";
import type { ClaimDecisionDto, ClaimFormDto, ClaimListQuery, LockDto, OutcomeUpdateDto, PlayDto, PlayReviewDto, RewardSettingsDto, UnlockDto } from "./rewards.dto";
import { RewardClaim, RewardOutcome, RewardPlay, RewardSettings } from "./rewards.schemas";

const SETTINGS = "rewards";
/** This many accounts playing from one network in a day is a cluster for staff to look at. */
export const CLUSTER_AT = 4;
const SWEEP_EVERY_MS = 15 * 60 * 1000;
const DAY_MS = 86_400_000;

type PlayRow = RewardPlay & { _id: unknown; createdAt: Date };
type ClaimRow = RewardClaim & { _id: unknown; createdAt: Date };
type SettingsRow = RewardSettings & { _id: unknown };

/** The words they agree to on the claim form; kept with the claim. */
export const consentText = (retentionDays: number) =>
  `I agree that myHoodora may use my name and, for airtime or data, my phone number (for the myHoodora AI trial, my account's email) only to check and deliver this prize. They are deleted ${retentionDays} days after the claim closes.`;

/** The only way a play is shown: the catalogue as it was when played. */
function outcomeOf(p: Pick<RewardPlay, "outcomeKey" | "label" | "description" | "kind" | "prizeType" | "valueNaira">) {
  return { key: p.outcomeKey, label: p.label, description: p.description, kind: p.kind, ...(p.kind === "prize" && { prizeType: p.prizeType, valueNaira: p.valueNaira }) };
}

/** Thrown inside the play transaction when a prize's stock, daily cap or the budget ran out meanwhile. */
class Exhausted extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

@Injectable()
export class RewardsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Rewards");
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectModel(RewardOutcome.name) private readonly outcomes: Model<RewardOutcome>,
    @InjectModel(RewardPlay.name) private readonly plays: Model<RewardPlay>,
    @InjectModel(RewardClaim.name) private readonly claims: Model<RewardClaim>,
    @InjectModel(RewardSettings.name) private readonly settings: Model<RewardSettings>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectConnection() private readonly connection: Connection,
    private readonly campaigns: CampaignsService,
    private readonly invites: InvitesService,
    private readonly audit: AuditService,
    private readonly engagement: EngagementService,
    private readonly funnel: FunnelService,
  ) {}

  async onModuleInit() {
    await this.seed();
    if (process.env.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.sweep().catch((err) => this.logger.warn(`Sweep failed: ${String(err)}`)), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Missing outcomes and the settings record are added; nothing staff changed is overwritten. */
  async seed(): Promise<void> {
    for (const o of SEED_OUTCOMES) {
      const { key, ...rest } = o;
      await this.outcomes.updateOne({ key }, { $setOnInsert: { key, ...rest, issuedOn: {} } }, { upsert: true }).exec();
    }
    await this.settings
      .updateOne(
        { key: SETTINGS },
        {
          $setOnInsert: {
            key: SETTINGS,
            content: { rules: "", noPurchase: "No purchase or payment is necessary to take part or to win.", sponsorDisclaimer: "Apple and Google are not sponsors of this promotion and are not involved in it in any way.", permitRef: "" },
          },
        },
        { upsert: true },
      )
      .exec();
  }

  private async loadSettings(): Promise<SettingsRow> {
    const s = await this.settings.findOne({ key: SETTINGS }).lean<SettingsRow>().exec();
    if (s) return s;
    await this.seed();
    return (await this.settings.findOne({ key: SETTINGS }).lean<SettingsRow>().exec())!;
  }

  private async catalogue(): Promise<OutcomeRule[]> {
    return this.outcomes.find().sort({ order: 1 }).lean<OutcomeRule[]>().exec();
  }

  /** Prizes can be returned right now: every unlock condition holds. */
  private async openNow(now: Date, s?: SettingsRow): Promise<{ open: boolean; missing: string[]; settings: SettingsRow; window: Awaited<ReturnType<CampaignsService["playWindow"]>> }> {
    const settings = s ?? (await this.loadSettings());
    const window = await this.campaigns.playWindow(now);
    const missing = unlockMissing(settings, window.live, now);
    return { open: missing.length === 0, missing, settings, window };
  }

  // ── Neighbours ───────────────────────────────────────────────────────────

  /** Why they can't play at all (who they are), or null. Staff, the Hood Team, suspended and unverified accounts can't. */
  private ineligible(viewer: Viewer): string | null {
    if (viewer.capabilities.includes("admin.access")) return "Staff accounts can't take part.";
    if (viewer.uid === HOOD_TEAM_UID) return "The Hood Team account can't take part.";
    if (viewer.accountStatus === "suspended") return "This account can't take part.";
    if (viewer.verificationStatus !== "verified") return "Verify your address to take part.";
    return null;
  }

  private formatsOf(s: SettingsRow): RewardFormat[] {
    const on = REWARD_FORMATS.filter((f) => s.formats?.[f] !== false);
    return on.length ? on : ["wheel"];
  }

  private async playView(p: PlayRow): Promise<object> {
    const claim = p.kind === "prize" ? await this.claims.findOne({ playId: String(p._id) }).lean<ClaimRow>().exec() : null;
    return {
      id: String(p._id),
      format: p.format,
      day: p.day,
      outcome: outcomeOf(p),
      playedAt: (p.createdAt ?? new Date()).toISOString(),
      ...(claim && { claim: this.claimView(claim) }),
    };
  }

  private claimView(c: ClaimRow) {
    return { id: String(c._id), status: c.status, expiresAt: c.expiresAt.toISOString(), submitted: Boolean(c.submittedAt), needsPhone: PHONE_PRIZES.includes(c.prizeType), toAccountEmail: ACCOUNT_EMAIL_PRIZES.includes(c.prizeType), detailsDeleteAt: c.detailsDeleteAt.toISOString() };
  }

  /** `GET /campaigns/rewards`: whether they can open one now, what it could be, and their earlier ones. */
  async view(viewer: Viewer, now = new Date()) {
    const { open, settings, window } = await this.openNow(now);
    const day = lagosDay(now);
    const all = await this.catalogue();
    const shown = all.filter((o) => o.enabled && o.weight > 0 && (o.kind === "no_prize" || open));
    const mine = await this.plays.find({ uid: viewer.uid, campaignKey: window.key }).sort({ createdAt: -1 }).limit(60).lean<PlayRow[]>().exec();
    // While locked, nothing about prizes leaves the API: not even an earlier prize from a previous unlock.
    const visible = mine.filter((p) => p.kind === "no_prize" || open);
    const todayRow = mine.find((p) => p.day === day) ?? null;
    let reason: string | null = null;
    if (!window.live) reason = "closed";
    else if (this.ineligible(viewer)) reason = "not_eligible";
    else if (todayRow) reason = "played_today";
    else if (!(await this.campaigns.steppedToday(viewer.uid, now))) reason = "no_challenge_today";
    return {
      available: reason === null,
      reason,
      formats: this.formatsOf(settings),
      // The system, not the neighbour, picks how today's opens: at random, the same all day (§57).
      format: todayRow?.format ?? formatFor(this.formatsOf(settings), viewer.uid, day, window.key),
      outcomes: shown.map((o) => ({ key: o.key, label: o.label, description: o.description, kind: o.kind, ...(o.kind === "prize" && { prizeType: o.prizeType, valueNaira: o.valueNaira }) })),
      today: todayRow && (todayRow.kind === "no_prize" || open) ? await this.playView(todayRow) : null,
      history: await Promise.all(visible.filter((p) => p !== todayRow).map((p) => this.playView(p))),
      terms: open ? this.terms(settings) : null,
    };
  }

  private terms(s: SettingsRow) {
    return { rules: s.content?.rules ?? "", noPurchase: s.content?.noPurchase ?? "", sponsorDisclaimer: s.content?.sponsorDisclaimer ?? "", permitRef: s.content?.permitRef ?? s.clearanceRef ?? "", oddsPath: "/shared/festive/odds" };
  }

  /** `GET /campaigns/rewards/odds`: published only while prizes are unlocked. */
  async odds(now = new Date()) {
    const { open, settings } = await this.openNow(now);
    if (!open) throw new NotFoundException("Not published.");
    return this.oddsOf(await this.catalogue(), true, settings);
  }

  private oddsOf(outcomes: OutcomeRule[], open: boolean, s: SettingsRow) {
    return {
      outcomes: oddsTable(outcomes, open),
      note: `Each reveal is picked by myHoodora's server with these chances. The wheel, scratch card and gift box only show the result; which one you get doesn't change it. When a prize runs out, or a day's prize budget is used, its share goes to "${outcomes.find((o) => o.key === s.fallbackKey)?.label ?? "a no-prize outcome"}".${
        oddsTable(outcomes, open).some((o) => o.minActiveDays)
          ? ` A prize marked "very active neighbours" can only land for someone active on myHoodora (posting, replying, voting or saying they're going) on at least that many of the last ${ACTIVE_WINDOW_DAYS} days; for anyone else its share goes there too.`
          : ""
      }`,
      updatedAt: new Date().toISOString(),
    };
  }

  /** Why this play mustn't win (reviewed by staff), from the device, the invite checks and the network. */
  private async flagsFor(uid: string, campaignKey: string, day: string, deviceHash?: string, ipHash?: string): Promise<string[]> {
    const reasons: string[] = [];
    if (deviceHash && (await this.plays.exists({ campaignKey, deviceHash, uid: { $ne: uid } }))) reasons.push("shared_device");
    reasons.push(...(await this.invites.flagReasonsFor(uid)).map((r) => `invite_${r}`));
    if (ipHash) {
      const others = await this.plays.distinct("uid", { day, ipHash, uid: { $ne: uid } });
      if (others.length + 1 >= CLUSTER_AT) reasons.push("network_cluster");
    }
    return [...new Set(reasons)];
  }

  /**
   * `POST /campaigns/play`. The server picks, saves, and only then answers: the format is how it's shown.
   * Once per person per Lagos day per campaign, after a challenge step that day. A retry with the same
   * `clientId` gets the same play back; anything else that day (another device) is refused.
   */
  async play(viewer: Viewer, dto: PlayDto, ip: string | undefined, now = new Date()) {
    if (!CLIENT_ID.test(dto.clientId)) throw new BadRequestException("clientId isn't valid.");
    const { open, settings, window } = await this.openNow(now);
    const day = lagosDay(now);
    const playKey = `${window.key}|${viewer.uid}|${day}`;
    const before = await this.plays.findOne({ playKey }).lean<PlayRow>().exec();
    if (before) return this.replay(before, dto, open);
    if (!window.live) throw new ForbiddenException("The festive surprises aren't open right now.");
    const why = this.ineligible(viewer);
    if (why) throw new ForbiddenException(why);
    if (!this.formatsOf(settings).includes(dto.format)) throw new BadRequestException("That way of opening it is switched off.");
    // The neighbour doesn't choose: only today's way, as `GET /campaigns/rewards` gave it, opens it.
    if (dto.format !== formatFor(this.formatsOf(settings), viewer.uid, day, window.key)) throw new ConflictException("Today's surprise opens a different way now. Close it and open it again.");
    if (!(await this.campaigns.steppedToday(viewer.uid, now))) throw new ForbiddenException("Take a step on one of today's challenges first.");

    const deviceHash = this.invites.fingerprint("device", dto.device);
    const ipHash = this.invites.fingerprint("ip", ip);
    const reasons = await this.flagsFor(viewer.uid, window.key, day, deviceHash, ipHash);
    const flagged = reasons.length > 0;
    // Only worth counting when a prize could be given: some prizes (the AI trial) are for very active neighbours only.
    const activeDays = open ? (await this.engagement.activeDays(viewer.uid, new Date(now.getTime() - ACTIVE_WINDOW_DAYS * DAY_MS), now)).size : 0;
    const exhausted = new Set<string>();
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        const row = await withTransaction(this.connection, async (session) => {
          const s = (await this.settings.findOne({ key: SETTINGS }).session(session).lean<SettingsRow>().exec())!;
          const outcomes = await this.outcomes.find().sort({ order: 1 }).session(session).lean<(OutcomeRule & { issuedOn?: Record<string, number> })[]>().exec();
          // Every prize they've had (claims outlive plays), except ones staff rejected.
          const lifetime = await this.claims.aggregate<{ v: number }>([{ $match: { uid: viewer.uid, status: { $ne: "rejected" } } }, { $group: { _id: null, v: { $sum: "$valueNaira" } } }]).session(session).exec();
          const isOpen = open && unlockMissing(s, window.live, now).length === 0;
          const ctx: PlayContext = {
            open: isOpen,
            flagged,
            day: { issued: Object.fromEntries(outcomes.map((o) => [o.key, o.issuedOn?.[day] ?? 0])), spentNaira: s.spentOn?.[day] ?? 0 },
            dailyBudgetNaira: s.dailyBudgetNaira,
            lifetimeNaira: lifetime[0]?.v ?? 0,
            lifetimeCapNaira: s.lifetimeCapNaira,
            fallbackKey: s.fallbackKey,
            activeDays,
          };
          // A prize that ran out while we were deciding counts as blocked: its weight goes to the fallback.
          const usable = outcomes.map((o) => (exhausted.has(o.key) ? { ...o, stock: 0 } : o));
          const key = pick(effectiveWeights(usable, ctx), randomInt(0, 2 ** 32) / 2 ** 32);
          const o = outcomes.find((x) => x.key === key);
          if (!o) throw new ConflictException("Nothing to reveal just now. Try again later.");
          // Belt and braces: whatever the weights say, no prize leaves while locked or to a flagged account.
          if (o.kind === "prize" && (!isOpen || flagged)) throw new Error("A locked or flagged prize was picked.");
          const value = o.kind === "prize" ? (o.valueNaira ?? 0) : 0;
          if (o.kind === "prize") {
            const issued = `issuedOn.${day}`;
            const stockOk = await this.outcomes
              .updateOne(
                {
                  key: o.key,
                  enabled: true,
                  $and: [{ $or: [{ stock: null }, { stock: { $gt: 0 } }] }, { $expr: { $lt: [{ $ifNull: [`$${issued}`, 0] }, { $ifNull: ["$dailyCap", Number.MAX_SAFE_INTEGER] }] } }],
                },
                { $inc: { [issued]: 1, ...(o.stock !== null && { stock: -1 }) } },
                { session },
              )
              .exec();
            if (!stockOk.modifiedCount) throw new Exhausted(o.key);
            const budgetOk = await this.settings
              .updateOne({ key: SETTINGS, $expr: { $lte: [{ $add: [{ $ifNull: [`$spentOn.${day}`, 0] }, value] }, "$dailyBudgetNaira"] } }, { $inc: { [`spentOn.${day}`]: value } }, { session })
              .exec();
            if (!budgetOk.modifiedCount) throw new Exhausted(o.key);
          }
          const [created] = await this.plays.create(
            [
              {
                playKey,
                uid: viewer.uid,
                campaignKey: window.key,
                day,
                clientId: dto.clientId,
                format: dto.format,
                outcomeKey: o.key,
                kind: o.kind,
                label: o.label,
                description: o.description,
                prizeType: o.prizeType,
                valueNaira: value,
                deviceHash,
                ipHash,
                flagged,
                flagReasons: reasons,
                ...(flagged && { review: { status: "pending" } }),
              },
            ],
            { session },
          );
          if (o.kind === "prize") {
            const expiresAt = new Date(now.getTime() + s.claimDays * DAY_MS);
            await this.claims.create(
              [{ playId: String(created!._id), uid: viewer.uid, outcomeKey: o.key, prize: o.label, prizeType: o.prizeType, valueNaira: value, status: "pending", expiresAt, detailsDeleteAt: new Date(expiresAt.getTime() + s.retentionDays * DAY_MS) }],
              { session },
            );
          }
          return created!.toObject() as PlayRow;
        });
        await this.funnel.count("reward_play", now).catch(() => undefined);
        return { play: await this.playView(row) };
      } catch (err) {
        if (err instanceof Exhausted) {
          exhausted.add(err.key);
          continue;
        }
        // Two devices at once: the other one saved first.
        if ((err as { code?: number }).code === 11000) {
          const other = await this.plays.findOne({ playKey }).lean<PlayRow>().exec();
          if (other) return this.replay(other, dto, open);
        }
        throw err;
      }
    }
    throw new ConflictException("Too busy just now. Try again in a moment.");
  }

  /** Today's play again: the same result for the same press (clientId); refused for any other. */
  private async replay(p: PlayRow, dto: PlayDto, open: boolean) {
    if (p.clientId !== dto.clientId) throw new ConflictException("You've opened today's surprise already. Come back tomorrow.");
    if (p.kind === "prize" && !open) throw new ConflictException("You've opened today's surprise already. Come back tomorrow.");
    return { play: await this.playView(p) };
  }

  /** `POST /campaigns/rewards/claims/:id`: the winner's form, while prizes are unlocked and before it expires. */
  async submitClaim(viewer: Viewer, id: string, dto: ClaimFormDto, now = new Date()) {
    const { open, settings } = await this.openNow(now);
    const claim = open ? await this.claims.findOne({ _id: id, uid: viewer.uid }).lean<ClaimRow>().exec() : null;
    if (!claim) throw new NotFoundException("Claim not found.");
    if (claim.status !== "pending" || claim.submittedAt) throw new ConflictException("This claim has been sent already.");
    if (claim.expiresAt <= now) throw new ConflictException("The time to claim this has passed.");
    if (dto.consent !== true) throw new BadRequestException("Please agree to how your details are used.");
    let phone: string | undefined;
    if (PHONE_PRIZES.includes(claim.prizeType)) {
      phone = normalPhone(dto.phone ?? "") ?? undefined;
      if (!phone) throw new BadRequestException("Enter a Nigerian mobile number, like 0803 123 4567.");
    }
    // The AI trial is set up on the account's email: a copy goes with the form, deleted with the rest of it.
    let email: string | undefined;
    if (ACCOUNT_EMAIL_PRIZES.includes(claim.prizeType)) {
      email = (await this.users.findOne({ uid: viewer.uid }).select({ email: 1 }).lean<{ email?: string }>().exec())?.email?.trim() || undefined;
      if (!email) throw new BadRequestException("Add an email address to your account first, then send this.");
    }
    await this.claims
      .updateOne(
        { _id: id, status: "pending", submittedAt: null },
        { $set: { details: { fullName: dto.fullName.trim(), ...(phone && { phone }), ...(email && { email }) }, consentAt: now, consentText: consentText(settings.retentionDays), submittedAt: now } },
      )
      .exec();
    await this.funnel.count("reward_claim", now).catch(() => undefined);
    return { claim: this.claimView((await this.claims.findById(id).lean<ClaimRow>().exec())!) };
  }

  // ── Staff ────────────────────────────────────────────────────────────────

  private unlockState(s: SettingsRow, open: boolean, missing: string[]) {
    return {
      open,
      prizesUnlocked: s.prizesUnlocked,
      clearanceRef: s.clearanceRef,
      expiresAt: s.unlockExpiresAt?.toISOString() ?? null,
      note: s.unlockNote,
      requestedBy: s.unlockRequestedBy ? { uid: s.unlockRequestedBy, name: s.unlockRequestedByName ?? "Owner" } : null,
      missing,
    };
  }

  private settingsView(s: SettingsRow) {
    return {
      formats: { wheel: s.formats?.wheel !== false, scratch: s.formats?.scratch !== false, box: s.formats?.box !== false },
      fallbackKey: s.fallbackKey,
      lifetimeCapNaira: s.lifetimeCapNaira,
      dailyBudgetNaira: s.dailyBudgetNaira,
      claimDays: s.claimDays,
      retentionDays: s.retentionDays,
      content: { rules: s.content?.rules ?? "", noPurchase: s.content?.noPurchase ?? "", sponsorDisclaimer: s.content?.sponsorDisclaimer ?? "", permitRef: s.content?.permitRef ?? "" },
    };
  }

  /** `GET /admin/rewards`: the catalogue, the settings, the unlock and today's figures. */
  async adminView(now = new Date()) {
    const { open, missing, settings } = await this.openNow(now);
    const day = lagosDay(now);
    const outcomes = await this.catalogue();
    // Counted from the day's plays, so no-prize outcomes (which keep no daily tally) show too.
    const today = await this.plays.aggregate<{ _id: { kind: string; format: string; key: string }; n: number }>([{ $match: { day } }, { $group: { _id: { kind: "$kind", format: "$format", key: "$outcomeKey" }, n: { $sum: 1 } } }]).exec();
    const sum = (f: (r: (typeof today)[number]) => boolean) => today.filter(f).reduce((s, r) => s + r.n, 0);
    return {
      settings: this.settingsView(settings),
      unlock: this.unlockState(settings, open, missing),
      outcomes: outcomes.map((o) => ({
        key: o.key,
        label: o.label,
        description: o.description,
        kind: o.kind,
        ...(o.kind === "prize" && { prizeType: o.prizeType, valueNaira: o.valueNaira }),
        minActiveDays: o.kind === "prize" ? (o.minActiveDays ?? null) : null,
        weight: o.weight,
        stock: o.stock,
        dailyCap: o.dailyCap,
        enabled: o.enabled,
        today: sum((r) => r._id.key === o.key),
      })),
      live: {
        day,
        playsToday: sum(() => true),
        noPrizeToday: sum((r) => r._id.kind === "no_prize"),
        prizesToday: sum((r) => r._id.kind === "prize"),
        budgetUsedNaira: settings.spentOn?.[day] ?? 0,
        flaggedPending: await this.plays.countDocuments({ flagged: true, "review.status": "pending" }).exec(),
        byFormat: Object.fromEntries(REWARD_FORMATS.map((f) => [f, sum((r) => r._id.format === f)])),
      },
      odds: this.oddsOf(outcomes, open, settings),
    };
  }

  /** `PATCH /admin/rewards/settings`: formats, limits and the words. The unlock has its own steps. */
  async updateSettings(actor: Viewer, dto: RewardSettingsDto) {
    const s = await this.loadSettings();
    const $set: Record<string, unknown> = {};
    if (dto.formats) for (const f of REWARD_FORMATS) if (dto.formats[f] !== undefined) $set[`formats.${f}`] = dto.formats[f];
    const formats = { ...s.formats, ...dto.formats };
    if (!REWARD_FORMATS.some((f) => formats[f] !== false)) throw new BadRequestException("Keep at least one way of opening it switched on.");
    if (dto.fallbackKey) {
      const f = await this.outcomes.findOne({ key: dto.fallbackKey }).lean<OutcomeRule>().exec();
      if (!f || f.kind !== "no_prize") throw new BadRequestException("The fallback has to be a no-prize outcome.");
      $set.fallbackKey = dto.fallbackKey;
    }
    for (const k of ["lifetimeCapNaira", "dailyBudgetNaira", "claimDays", "retentionDays"] as const) if (dto[k] !== undefined) $set[k] = dto[k];
    if (dto.content) for (const [k, v] of Object.entries(dto.content)) if (v !== undefined) $set[`content.${k}`] = v.trim();
    if (Object.keys($set).length) {
      await this.settings.updateOne({ key: SETTINGS }, { $set }).exec();
      await this.audit.record(actor, "rewards_settings", { type: "rewards", id: SETTINGS, label: "Festive rewards" }, { note: changeNote($set, s) });
    }
    return this.adminView();
  }

  /** `PUT /admin/rewards/outcomes/:key`. Prize rows can be prepared while locked; they still can't be returned. */
  async updateOutcome(actor: Viewer, key: string, dto: OutcomeUpdateDto) {
    const o = await this.outcomes.findOne({ key }).lean<OutcomeRule>().exec();
    if (!o) throw new NotFoundException("Outcome not found.");
    if (o.kind === "no_prize" && dto.valueNaira !== undefined) throw new BadRequestException("No-prize outcomes have no value.");
    if (o.kind === "no_prize" && dto.minActiveDays) throw new BadRequestException("Only prizes can be kept for active neighbours.");
    // null means "no limit" for stock and the daily cap only.
    const $set = Object.fromEntries(Object.entries(dto).filter(([k, v]) => v !== undefined && (v !== null || k === "stock" || k === "dailyCap" || k === "minActiveDays")));
    if (o.kind === "no_prize" && dto.enabled === false) {
      const s = await this.loadSettings();
      if (s.fallbackKey === key) throw new BadRequestException("This is the fallback: choose another fallback before switching it off.");
    }
    await this.outcomes.updateOne({ key }, { $set }).exec();
    await this.audit.record(actor, "rewards_outcome", { type: "reward_outcome", id: key, label: o.label }, { note: changeNote($set, o) });
    return this.adminView();
  }

  /**
   * The owner unlocks prizes, with counsel's clearance reference, an expiry date and a note. Prizes open
   * at once (while the campaign is live and before the expiry). No second approval: the owner decides.
   */
  async requestUnlock(actor: Viewer, dto: UnlockDto, now = new Date()) {
    if (!actor.capabilities.includes("rewards.unlock")) throw new ForbiddenException("Only the owner can unlock prizes.");
    const expires = new Date(dto.expiresAt);
    if (!(expires > now)) throw new BadRequestException("The expiry date has to be in the future.");
    await this.settings
      .updateOne(
        { key: SETTINGS },
        {
          $set: {
            prizesUnlocked: true,
            clearanceRef: dto.clearanceRef.trim(),
            unlockExpiresAt: expires,
            unlockNote: dto.note.trim(),
            unlockRequestedBy: actor.uid,
            unlockRequestedByName: actor.displayName ?? "Owner",
          },
        },
      )
      .exec();
    await this.audit.record(actor, "rewards_unlock_request", { type: "rewards", id: SETTINGS, label: "Festive rewards" }, { reason: dto.clearanceRef.trim(), note: `Until ${expires.toISOString()}. ${dto.note.trim()}` });
    return this.adminView(now);
  }

  /** The kill switch: prizes stop at once. Any admin, any time. */
  async lock(actor: Viewer, dto: LockDto) {
    await this.settings.updateOne({ key: SETTINGS }, { $set: { prizesUnlocked: false } }).exec();
    await this.audit.record(actor, "rewards_lock", { type: "rewards", id: SETTINGS, label: "Festive rewards" }, { reason: dto.reason.trim() });
    return this.adminView();
  }

  /** `GET /admin/rewards/plays`: flagged plays for staff to look at. */
  async flaggedPlays(review: "pending" | "cleared" | "confirmed" = "pending") {
    const rows = await this.plays.find({ flagged: true, "review.status": review }).sort({ createdAt: -1 }).limit(200).lean<PlayRow[]>().exec();
    const names = await this.names(rows.map((r) => r.uid));
    return rows.map((r) => ({ id: String(r._id), uid: r.uid, displayName: names.get(r.uid) ?? "Neighbour", day: r.day, format: r.format, outcome: r.label, reasons: r.flagReasons, review: r.review?.status ?? "pending" }));
  }

  /** Staff looked: fine (cleared) or not (confirmed). Neither changes the play; a cleared account plays normally from tomorrow. */
  async reviewPlay(actor: Viewer, id: string, dto: PlayReviewDto) {
    const p = await this.plays.findOne({ _id: id, flagged: true }).lean<PlayRow>().exec();
    if (!p) throw new NotFoundException("Flagged play not found.");
    await this.plays.updateOne({ _id: id }, { $set: { review: { status: dto.decision, by: actor.uid, reason: dto.reason.trim(), at: new Date() } } }).exec();
    await this.audit.record(actor, "rewards_play_review", { type: "reward_play", id, label: p.label }, { reason: dto.reason.trim(), note: dto.decision });
    return { ok: true };
  }

  private async names(uids: string[]): Promise<Map<string, string>> {
    const rows = await this.users.find({ uid: { $in: [...new Set(uids)] } }).select({ uid: 1, displayName: 1 }).lean<{ uid: string; displayName?: string }[]>().exec();
    return new Map(rows.map((u) => [u.uid, u.displayName ?? "Neighbour"]));
  }

  private claimAdmin(c: ClaimRow, names: Map<string, string>) {
    return {
      id: String(c._id),
      uid: c.uid,
      displayName: names.get(c.uid) ?? "Former neighbour",
      prize: c.prize,
      prizeType: c.prizeType,
      valueNaira: c.valueNaira,
      status: c.status,
      wonAt: (c.createdAt ?? new Date()).toISOString(),
      expiresAt: c.expiresAt.toISOString(),
      submittedAt: c.submittedAt?.toISOString() ?? null,
      details: c.details ? { fullName: c.details.fullName, phone: c.details.phone ?? null, email: c.details.email ?? null } : null,
      detailsDeleteAt: c.detailsDeleteAt.toISOString(),
      detailsDeleted: Boolean(c.detailsDeletedAt),
      decisions: (c.decisions ?? []).map((d) => ({ status: d.status, reason: d.reason, by: d.byName, at: new Date(d.at).toISOString() })),
    };
  }

  private async claimFilter(q: ClaimListQuery): Promise<QueryFilter<RewardClaim>> {
    const filter: QueryFilter<RewardClaim> = {};
    if (q.status) filter.status = q.status;
    if (q.prizeType) filter.prizeType = q.prizeType;
    const re = searchRegex(q.q);
    if (re) {
      const uids = await this.users.find({ displayName: re }).select({ uid: 1 }).limit(200).lean<{ uid: string }[]>().exec();
      filter.$or = [{ uid: { $in: uids.map((u) => u.uid) } }, { prize: re }];
    }
    return filter;
  }

  /** `GET /admin/rewards/claims`: the winners queue. */
  async listClaims(q: ClaimListQuery): Promise<Page<ReturnType<RewardsService["claimAdmin"]>>> {
    const filter = await this.claimFilter(q);
    const [rows, total] = await Promise.all([
      this.claims
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean<ClaimRow[]>()
        .exec(),
      this.claims.countDocuments(filter).exec(),
    ]);
    const names = await this.names(rows.map((r) => r.uid));
    return { items: rows.map((r) => this.claimAdmin(r, names)), page: q.page, pageSize: q.pageSize, total };
  }

  private static readonly NEXT: Record<ClaimStatus, ClaimStatus[]> = { pending: ["approved", "rejected", "expired"], approved: ["fulfilled", "rejected"], rejected: [], fulfilled: [], expired: [] };

  /** Staff decide, with a reason each time. Nothing is paid by code: "fulfilled" means staff delivered it. */
  async decideClaim(actor: Viewer, id: string, dto: ClaimDecisionDto, now = new Date()) {
    const c = await this.claims.findById(id).lean<ClaimRow>().exec();
    if (!c) throw new NotFoundException("Claim not found.");
    if (!RewardsService.NEXT[c.status].includes(dto.status)) throw new ConflictException(`A ${c.status} claim can't become ${dto.status}.`);
    if (dto.status === "approved" && !c.submittedAt) throw new ConflictException("Wait for the winner's form before approving.");
    const settings = await this.loadSettings();
    const closes = ["rejected", "fulfilled", "expired"].includes(dto.status);
    const deleteAt = closes ? new Date(Math.min(c.detailsDeleteAt.getTime(), now.getTime() + settings.retentionDays * DAY_MS)) : c.detailsDeleteAt;
    const res = await this.claims
      .updateOne(
        { _id: id, status: c.status },
        { $set: { status: dto.status, detailsDeleteAt: deleteAt }, $push: { decisions: { status: dto.status, reason: dto.reason.trim(), by: actor.uid, byName: actor.displayName ?? "Staff", at: now } } },
      )
      .exec();
    if (!res.modifiedCount) throw new ConflictException("This claim changed meanwhile. Look again.");
    await this.audit.record(actor, `rewards_claim_${dto.status}`, { type: "reward_claim", id, label: c.prize }, { reason: dto.reason.trim() });
    const names = await this.names([c.uid]);
    return this.claimAdmin((await this.claims.findById(id).lean<ClaimRow>().exec())!, names);
  }

  /** `GET /admin/rewards/claims.csv`, audited: the export is itself a use of winners' details. */
  async exportClaims(actor: Viewer, q: ClaimListQuery): Promise<string> {
    const filter = await this.claimFilter(q);
    const rows = await this.claims.find(filter).sort({ createdAt: -1 }).limit(5000).lean<ClaimRow[]>().exec();
    const names = await this.names(rows.map((r) => r.uid));
    const cell = (v: unknown) => {
      const t = String(v ?? "");
      // A leading =, +, - or @ would run as a formula in a spreadsheet.
      const safe = /^[=+\-@]/.test(t) ? `'${t}` : t;
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [
      ["Claim", "Neighbour", "Prize", "Value (NGN)", "Status", "Won", "Claim by", "Sent", "Full name", "Phone", "Email", "Details deleted on"],
      ...rows.map((c) => [String(c._id), names.get(c.uid) ?? "", c.prize, c.valueNaira, c.status, c.createdAt?.toISOString(), c.expiresAt.toISOString(), c.submittedAt?.toISOString() ?? "", c.details?.fullName ?? "", c.details?.phone ?? "", c.details?.email ?? "", c.detailsDeleteAt.toISOString()]),
    ];
    await this.audit.record(actor, "rewards_claims_export", { type: "rewards", id: SETTINGS, label: "Winners export" }, { note: `${rows.length} claims${q.status ? `, ${q.status}` : ""}` });
    return lines.map((l) => l.map(cell).join(",")).join("\n");
  }

  /** Claims past their time expire; details are deleted on the date promised. Runs every 15 minutes. */
  async sweep(now = new Date()): Promise<{ expired: number; deleted: number }> {
    const expired = await this.claims
      .updateMany({ status: "pending", expiresAt: { $lte: now } }, { $set: { status: "expired" }, $push: { decisions: { status: "expired", reason: "Not claimed in time.", by: "system", byName: "Automatic", at: now } } })
      .exec();
    const deleted = await this.claims.updateMany({ detailsDeleteAt: { $lte: now }, detailsDeletedAt: null }, { $unset: { details: 1, consentText: 1 }, $set: { detailsDeletedAt: now } }).exec();
    if (expired.modifiedCount || deleted.modifiedCount) this.logger.log(`Claims expired ${expired.modifiedCount}, details deleted ${deleted.modifiedCount}`);
    return { expired: expired.modifiedCount, deleted: deleted.modifiedCount };
  }
}
