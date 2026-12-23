import { BadRequestException, Body, Controller, Get, Global, Injectable, Logger, Module, Patch, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { changeNote } from "../audit/domain/audit-notes";
import { InjectConnection, InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, Length } from "class-validator";
import { GREETING_LAYOUTS, type GreetingLayout } from "../greetings/greeting-rules";
import { Connection, Model, Types } from "mongoose";
import { ACHIEVEMENT_KEYS, ACHIEVEMENT_NAMES, AchievementsService, type AchievementKey } from "../achievements/achievements.module";
import { AuditService } from "../audit/audit.service";
import { addDays, lagosDay } from "../engagement/domain/streak";
import { HOOD_TEAM_UID } from "../hood-content/domain/hood-team";
import { NotificationsService } from "../notifications/notifications.service";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { Can } from "../shared/authz/can.decorator";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { CHALLENGES, chapterAt, datesProblem, earned, GOALS_TAG, HOOD_POINTS, HOODMAS_TAG, progress, tagPattern, TRAILBLAZER_DAYS, type Chapter, type Facts } from "./domain/hoodmas";

const KEY = "hoodmas-2026";
/** Badges also arrive without opening the campaign screen: everyone who took part lately is looked at this often. */
const SWEEP_EVERY_MS = 60 * 60 * 1000;
const CACHE_MS = 60_000;
const lagosMidnight = (day: string) => new Date(`${day}T00:00:00+01:00`);

@Schema({ timestamps: true, collection: "campaigns" })
export class Campaign {
  @Prop({ required: true, unique: true }) key!: string;
  /** Off until staff turn it on (Admin → Festive hub). */
  @Prop({ default: false }) enabled!: boolean;
  @Prop({ required: true }) startsAt!: Date;
  @Prop({ required: true }) hoodmasEndsAt!: Date;
  @Prop({ required: true }) goalsStartAt!: Date;
  @Prop({ required: true }) challengesEndAt!: Date;
  @Prop({ required: true }) endsAt!: Date;
  @Prop({ required: true, maxlength: 60 }) hoodmasTitle!: string;
  @Prop({ required: true, maxlength: 140 }) hoodmasTagline!: string;
  @Prop({ required: true, maxlength: 60 }) goalsTitle!: string;
  @Prop({ required: true, maxlength: 140 }) goalsTagline!: string;
  /** What can be won, and how winners are chosen. Both or neither. */
  @Prop({ default: "", maxlength: 120 }) prize!: string;
  @Prop({ default: "", maxlength: 3000 }) prizeRules!: string;
  /** How the feed shows it: the card (as always), a strip, or a bottom sheet once per chapter. */
  @Prop({ type: String, enum: GREETING_LAYOUTS, default: "popup" }) layout!: GreetingLayout;
  @Prop() updatedBy?: string;
}
export const CampaignSchema = SchemaFactory.createForClass(Campaign);

const DEFAULTS: Omit<Campaign, "updatedBy"> = {
  key: KEY,
  enabled: false,
  startsAt: lagosMidnight("2026-12-20"),
  // Twelve days, with the Christmas look: 20 to 31 December, then straight into the New Year goals.
  hoodmasEndsAt: lagosMidnight("2027-01-01"),
  goalsStartAt: lagosMidnight("2027-01-01"),
  challengesEndAt: lagosMidnight("2027-01-19"),
  endsAt: lagosMidnight("2027-01-26"),
  hoodmasTitle: "12 Days of Hoodmas",
  hoodmasTagline: "Celebrate your Hood. Small things, done by neighbours.",
  goalsTitle: "New Year, New Hood Goals",
  goalsTagline: "Start 2027 connected. What should your street do first?",
  prize: "",
  prizeRules: "",
  layout: "popup",
};

class CampaignSettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @IsDateString() hoodmasEndsAt?: string;
  @IsOptional() @IsDateString() goalsStartAt?: string;
  @IsOptional() @IsDateString() challengesEndAt?: string;
  @IsOptional() @IsDateString() endsAt?: string;
  @IsOptional() @IsString() @Length(3, 60) hoodmasTitle?: string;
  @IsOptional() @IsString() @Length(3, 140) hoodmasTagline?: string;
  @IsOptional() @IsString() @Length(3, 60) goalsTitle?: string;
  @IsOptional() @IsString() @Length(3, 140) goalsTagline?: string;
  @IsOptional() @IsString() @Length(0, 120) prize?: string;
  @IsOptional() @IsString() @Length(0, 3000) prizeRules?: string;
  @IsOptional() @IsIn(GREETING_LAYOUTS) layout?: GreetingLayout;
}
const DATE_KEYS = ["startsAt", "hoodmasEndsAt", "goalsStartAt", "challengesEndAt", "endsAt"] as const;

type HoodScore = { id: string; name: string; city?: string; points: number; neighbours: number };

/**
 * The festive campaign: temporary, and one switch. Progress is worked out from what people already did,
 * so turning it off leaves nothing behind but the badges they earned (achievements.module.ts).
 */
@Injectable()
export class CampaignsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Campaign");
  private timer?: NodeJS.Timeout;
  private first?: NodeJS.Timeout;
  /** Asked by every app start. */
  private cache: { at: number; value: Campaign } | null = null;
  private scores = new Map<string, { at: number; value: Promise<HoodScore[]> }>();

  constructor(
    @InjectModel(Campaign.name) private readonly campaigns: Model<Campaign>,
    @InjectConnection() private readonly connection: Connection,
    private readonly achievements: AchievementsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit() {
    await this.campaigns.updateOne({ key: KEY }, { $setOnInsert: DEFAULTS }, { upsert: true }).exec().catch(() => undefined);
    this.timer = setInterval(() => void this.sweep().catch((err: Error) => this.logger.warn(`Badge sweep failed: ${err.message}`)), SWEEP_EVERY_MS);
    this.timer.unref();
    // And soon after a start, so a day of deploys can't keep putting it off.
    this.first = setTimeout(() => void this.sweep().catch(() => undefined), 60_000);
    this.first.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    clearTimeout(this.first);
  }

  private async load(now = new Date()): Promise<Campaign> {
    if (this.cache && now.getTime() - this.cache.at < CACHE_MS && now.getTime() >= this.cache.at) return this.cache.value;
    const value = (await this.campaigns.findOne({ key: KEY }).lean<Campaign>().exec()) ?? DEFAULTS;
    this.cache = { at: now.getTime(), value };
    return value;
  }

  private words(c: Campaign, chapter: Chapter) {
    return chapter === "hoodmas" || chapter === "between" ? { title: c.hoodmasTitle, tagline: c.hoodmasTagline } : { title: c.goalsTitle, tagline: c.goalsTagline };
  }

  private prizeOf(c: Campaign) {
    return c.prize && c.prizeRules ? { what: c.prize, rules: c.prizeRules } : null;
  }

  /** What can be won, or null while staff haven't said: nothing may promise a win without it. */
  async prize(now = new Date()) {
    return this.prizeOf(await this.load(now));
  }

  /** For `GET /app-config`: the banner, or null while it's off, before it starts and once it's over. */
  async forApps(now = new Date()) {
    const c = await this.load(now);
    const chapter = c.enabled ? chapterAt(c, now) : null;
    return chapter ? { key: c.key, chapter, ...this.words(c, chapter), endsAt: c.endsAt.toISOString(), prize: this.prizeOf(c), layout: c.layout ?? "popup" } : null;
  }

  async current(viewer: Viewer, now = new Date()) {
    const c = await this.load(now);
    const chapter = c.enabled ? chapterAt(c, now) : null;
    if (!chapter) return { campaign: null };
    const facts = await this.facts(viewer.uid, c, now);
    await this.give(viewer.uid, facts, c);
    const mine = new Map((await this.achievements.of(viewer.uid)).map((a) => [a.key, a.earnedAt]));
    const challenges = progress(facts).map((p) => ({
      ...p,
      ...(p.key === "celebrate" && { closesAt: c.hoodmasEndsAt.toISOString() }),
      ...(p.key === "goal" && { opensAt: c.goalsStartAt.toISOString(), closesAt: c.challengesEndAt.toISOString() }),
    }));
    return {
      campaign: {
        key: c.key,
        chapter,
        ...this.words(c, chapter),
        startsAt: c.startsAt.toISOString(),
        challengesEndAt: c.challengesEndAt.toISOString(),
        endsAt: c.endsAt.toISOString(),
        open: now < c.challengesEndAt,
        challenges,
        prize: this.prizeOf(c),
        completed: challenges.filter((p) => p.done >= p.target).length,
        badges: ACHIEVEMENT_KEYS.map((key) => ({ key, earnedAt: mine.get(key) ?? null })),
        hoodOfTheWeek: await this.hoodOfTheWeek(viewer.hoodId, c, now),
      },
    };
  }

  /** For the reward reveal (contract §57): which campaign, and whether challenges count right now. */
  async playWindow(now = new Date()): Promise<{ key: string; live: boolean; startsAt: Date; endsAt: Date }> {
    const c = await this.load(now);
    return { key: c.key, live: c.enabled && now >= c.startsAt && now < c.challengesEndAt, startsAt: c.startsAt, endsAt: c.challengesEndAt };
  }

  /**
   * A step on a challenge today (Lagos day): a #Hoodmas or #HoodGoals post, a reply or reaction to a
   * neighbour's post, a poll vote or RSVP, or someone they invited verifying. Unlocks today's reveal.
   */
  async steppedToday(uid: string, now = new Date()): Promise<boolean> {
    const c = await this.load(now);
    const day = lagosMidnight(lagosDay(now));
    const today = { $gte: day > c.startsAt ? day : c.startsAt, $lte: now < c.challengesEndAt ? now : c.challengesEndAt };
    const tags = new RegExp(`${tagPattern(HOODMAS_TAG).source}|${tagPattern(GOALS_TAG).source}`, "i");
    const one = { projection: { _id: 1 } };
    if (await this.col("posts").findOne({ authorUid: uid, createdAt: today, isActive: true, removedAt: null, $or: [{ message: tags }, { content: tags }] }, one)) return true;
    const touched = [
      ...(await this.col("comments").find({ authorUid: uid, createdAt: today, deletedAt: null, removedAt: null }).project<{ postId: string }>({ postId: 1 }).limit(50).toArray()),
      ...(await this.col("reactions").find({ uid, createdAt: today }).project<{ postId: string }>({ postId: 1 }).limit(50).toArray()),
    ]
      .map((r) => r.postId)
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (touched.length && (await this.col("posts").findOne({ _id: { $in: touched }, authorUid: { $ne: uid }, removedAt: null }, one))) return true;
    if (await this.col("poll_votes").findOne({ uid, createdAt: today }, one)) return true;
    if (await this.col("rsvps").findOne({ uid, createdAt: today }, one)) return true;
    const invited = await this.col("users").findOne({ "invitedBy.uid": uid, verificationStatus: "verified", verifiedAt: today, purgedAt: null }, one);
    return Boolean(invited);
  }

  // ── What someone did ─────────────────────────────────────────────────────

  private col(name: string) {
    return this.connection.collection(name);
  }

  private async facts(uid: string, c: Campaign, now: Date): Promise<Facts> {
    const until = now < c.challengesEndAt ? now : c.challengesEndAt;
    const during = { $gte: c.startsAt, $lte: until };
    const newYear = { from: c.goalsStartAt, to: new Date(c.goalsStartAt.getTime() + TRAILBLAZER_DAYS * 86_400_000) };
    const [user, posts, comments, reactions, votes, rsvps, invitesVerified] = await Promise.all([
      this.col("users").findOne({ uid }, { projection: { photoURL: 1, bio: 1 } }),
      this.col("posts").find({ authorUid: uid, createdAt: during, isActive: true, removedAt: null }).project<{ message?: string; content: string; createdAt: Date }>({ message: 1, content: 1, createdAt: 1 }).toArray(),
      this.col("comments").find({ authorUid: uid, createdAt: during, deletedAt: null, removedAt: null }).project<{ postId: string; createdAt: Date }>({ postId: 1, createdAt: 1 }).toArray(),
      this.col("reactions").find({ uid, createdAt: during }).project<{ postId: string }>({ postId: 1 }).toArray(),
      this.col("poll_votes").find({ uid, createdAt: during }).project<{ createdAt: Date }>({ createdAt: 1 }).toArray(),
      this.col("rsvps").find({ uid, createdAt: during }).project<{ createdAt: Date }>({ createdAt: 1 }).toArray(),
      this.col("users").countDocuments({ "invitedBy.uid": uid, "invitedBy.at": during, verificationStatus: "verified", ageConfirmedAt: { $ne: null }, purgedAt: null, testAccount: { $ne: true } }),
    ]);
    const touched = [...new Set([...comments, ...reactions].map((r) => r.postId))].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    // Their own posts don't count: replying to yourself isn't spreading anything.
    const postsAnswered = touched.length ? await this.col("posts").countDocuments({ _id: { $in: touched }, authorUid: { $ne: uid }, removedAt: null }) : 0;
    const tagged = (tag: string, from: Date, to: Date) => {
      const re = tagPattern(tag);
      return posts.filter((p) => p.createdAt >= from && p.createdAt < to && re.test(p.message ?? p.content)).length;
    };
    return {
      hoodmasPosts: tagged(HOODMAS_TAG, c.startsAt, c.hoodmasEndsAt),
      goalPosts: tagged(GOALS_TAG, c.goalsStartAt, c.challengesEndAt),
      posts: posts.length,
      postsAnswered,
      voices: votes.length + rsvps.length,
      invitesVerified,
      hasPhoto: Boolean(user?.photoURL),
      hasBio: Boolean((user?.bio as string | undefined)?.trim()),
      activeInNewYear: [...posts, ...comments, ...votes, ...rsvps].some((r) => r.createdAt >= newYear.from && r.createdAt < newYear.to),
    };
  }

  private async give(uid: string, facts: Facts, c: Campaign): Promise<AchievementKey[]> {
    const fresh = await this.achievements.award(uid, earned(facts), c.key);
    for (const key of fresh) {
      await this.notifications.notify({
        uids: [uid],
        type: "system",
        title: `You earned ${ACHIEVEMENT_NAMES[key]} 🎉`,
        body: "It's on your profile now, and it stays there.",
        href: "/festive",
        dedupeKey: (u) => `achievement:${key}:${u}`,
        ref: "achievement",
      });
    }
    return fresh;
  }

  /** Badges for everyone who did something in the last two days, whether or not they open the campaign screen. */
  async sweep(now = new Date()): Promise<number> {
    const c = await this.load(now);
    if (!c.enabled || !chapterAt(c, now)) return 0;
    const since = new Date(Math.max(c.startsAt.getTime(), now.getTime() - 2 * 86_400_000));
    const uids = new Set<string>();
    for (const [name, field] of [["posts", "authorUid"], ["comments", "authorUid"], ["reactions", "uid"], ["poll_votes", "uid"], ["rsvps", "uid"]] as const)
      for (const uid of await this.col(name).distinct(field, { createdAt: { $gte: since } })) uids.add(String(uid));
    // Someone they invited verified: the inviter may have been away.
    for (const uid of await this.col("users").distinct("invitedBy.uid", { verifiedAt: { $gte: since }, "invitedBy.uid": { $type: "string" } })) uids.add(String(uid));
    uids.delete(HOOD_TEAM_UID);
    let given = 0;
    for (const uid of uids) given += (await this.give(uid, await this.facts(uid, c, now), c)).length;
    return given;
  }

  // ── Hood of the week ─────────────────────────────────────────────────────

  /** Hoods by neighbours' posts and comments between two moments. Demo Hoods, test accounts and the Hood Team never count. */
  private hoodScores(from: Date, to: Date): Promise<HoodScore[]> {
    const id = `${from.getTime()}-${lagosDay(to)}`;
    const held = this.scores.get(id);
    if (held && Date.now() - held.at < 5 * 60_000) return held.value;
    const value = this.countHoods(from, to);
    this.scores.clear();
    this.scores.set(id, { at: Date.now(), value });
    value.catch(() => this.scores.delete(id));
    return value;
  }

  private async countHoods(from: Date, to: Date): Promise<HoodScore[]> {
    const left = (await this.col("users").distinct("uid", { testAccount: true })) as string[];
    const match = { createdAt: { $gte: from, $lt: to }, removedAt: null, authorUid: { $nin: [HOOD_TEAM_UID, ...left] } };
    const [posts, comments] = await Promise.all([
      this.col("posts").aggregate<{ _id: { uid: string; hood: string }; n: number }>([{ $match: { ...match, isActive: true } }, { $group: { _id: { uid: "$authorUid", hood: "$neighborhoodId" }, n: { $sum: 1 } } }]).toArray(),
      this.col("comments").aggregate<{ _id: string; n: number }>([{ $match: { ...match, deletedAt: null } }, { $group: { _id: "$authorUid", n: { $sum: 1 } } }]).toArray(),
    ]);
    const homes = new Map((await this.col("users").find({ uid: { $in: comments.map((r) => r._id) } }).project<{ uid: string; neighborhoodId?: string }>({ uid: 1, neighborhoodId: 1 }).toArray()).map((u) => [u.uid, u.neighborhoodId]));
    const people = new Map<string, Map<string, number>>();
    const add = (hood: string | undefined, uid: string, points: number) => {
      if (!hood) return;
      const of = people.get(hood) ?? new Map<string, number>();
      of.set(uid, Math.min(HOOD_POINTS.perPerson, (of.get(uid) ?? 0) + points));
      people.set(hood, of);
    };
    for (const p of posts) add(p._id.hood, p._id.uid, p.n * HOOD_POINTS.post);
    for (const r of comments) add(homes.get(r._id), r._id, r.n * HOOD_POINTS.comment);
    const hoods = await this.col("neighborhoods")
      .find({ _id: { $in: [...people.keys()].filter((h) => Types.ObjectId.isValid(h)).map((h) => new Types.ObjectId(h)) }, reviewDemo: { $ne: true } })
      .project<{ _id: Types.ObjectId; name: string; city?: string }>({ name: 1, city: 1 })
      .toArray();
    return hoods
      .map((h) => {
        const of = people.get(String(h._id))!;
        return { id: String(h._id), name: h.name, city: h.city, points: [...of.values()].reduce((a, b) => a + b, 0), neighbours: of.size };
      })
      .sort((a, b) => b.points - a.points || b.neighbours - a.neighbours || a.name.localeCompare(b.name));
  }

  private async hoodOfTheWeek(hoodId: string | null, c: Campaign, now: Date) {
    const today = lagosDay(now);
    const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    const week = lagosMidnight(monday);
    const lastWeek = lagosMidnight(addDays(monday, -7));
    const later = (a: Date, b: Date) => (a > b ? a : b);
    const open = now < c.challengesEndAt;
    const scores = open ? await this.hoodScores(later(week, c.startsAt), now) : [];
    // The campaign's first days are a short first week; nobody wins a week that was over before it began.
    const before = week > c.startsAt && lastWeek < c.challengesEndAt ? await this.countHoods(later(lastWeek, c.startsAt), week) : [];
    const place = scores.findIndex((s) => s.id === hoodId);
    return {
      winner: before[0] ? { name: before[0].name, city: before[0].city } : null,
      mine: place >= 0 ? { name: scores[place]!.name, points: scores[place]!.points, place: place + 1 } : null,
      top: scores.slice(0, 3).map(({ name, points }) => ({ name, points })),
    };
  }

  // ── Staff ────────────────────────────────────────────────────────────────

  async adminView(now = new Date()) {
    this.cache = null;
    const c = await this.load(now);
    const started = now >= c.startsAt;
    const until = now < c.challengesEndAt ? now : c.challengesEndAt;
    const [badges, hoods, populated, people] = await Promise.all([
      this.achievements.counts(),
      started ? this.countHoods(c.startsAt, until) : [],
      this.col("users").distinct("neighborhoodId", { verificationStatus: "verified", deactivatedAt: null, purgedAt: null, accountKind: { $ne: "team" } }),
      started ? this.participants(c, until) : [],
    ]);
    const done = new Map<string, number>();
    let tookPart = 0;
    for (const uid of people) {
      // "Show your Hood face" was true of many people before the campaign: alone it isn't taking part.
      const completed = progress(await this.facts(uid, c, now)).filter((p) => p.done >= p.target);
      for (const p of completed) done.set(p.key, (done.get(p.key) ?? 0) + 1);
      if (completed.some((p) => p.key !== "face")) tookPart++;
    }
    const { startsAt, hoodmasEndsAt, goalsStartAt, challengesEndAt, endsAt } = c;
    return {
      key: c.key,
      enabled: c.enabled,
      startsAt: startsAt.toISOString(),
      hoodmasEndsAt: hoodmasEndsAt.toISOString(),
      goalsStartAt: goalsStartAt.toISOString(),
      challengesEndAt: challengesEndAt.toISOString(),
      endsAt: endsAt.toISOString(),
      hoodmasTitle: c.hoodmasTitle,
      hoodmasTagline: c.hoodmasTagline,
      goalsTitle: c.goalsTitle,
      goalsTagline: c.goalsTagline,
      prize: c.prize ?? "",
      prizeRules: c.prizeRules ?? "",
      layout: c.layout ?? "popup",
      live: c.enabled && chapterAt(c, now) !== null,
      chapter: chapterAt(c, now),
      stats: {
        tookPart,
        challenges: CHALLENGES.map((ch) => ({ key: ch.key, title: ch.title, people: done.get(ch.key) ?? 0 })),
        badges: ACHIEVEMENT_KEYS.map((key) => ({ key, name: ACHIEVEMENT_NAMES[key], people: badges.get(key) ?? 0 })),
        hoods: hoods.slice(0, 10).map(({ name, points, neighbours }) => ({ name, points, neighbours })),
        populatedHoods: populated.filter(Boolean).length,
      },
    };
  }

  /** Everyone who did anything that counts (at most 2,000 looked at: a staff page, not an export). Test accounts are left out. */
  private async participants(c: Campaign, until: Date): Promise<string[]> {
    const during = { createdAt: { $gte: c.startsAt, $lte: until } };
    const sets = await Promise.all([
      this.col("posts").distinct("authorUid", during),
      this.col("comments").distinct("authorUid", during),
      this.col("reactions").distinct("uid", during),
      this.col("poll_votes").distinct("uid", during),
      this.col("rsvps").distinct("uid", during),
      this.col("users").distinct("invitedBy.uid", { "invitedBy.at": { $gte: c.startsAt, $lte: until }, verificationStatus: "verified" }),
    ]);
    const left = new Set<string>([HOOD_TEAM_UID, ...((await this.col("users").distinct("uid", { testAccount: true })) as string[])]);
    return [...new Set(sets.flat().map(String))].filter((u) => !left.has(u)).slice(0, 2_000);
  }

  async update(actor: Viewer, dto: CampaignSettingsDto) {
    this.cache = null;
    const current = await this.load();
    const set: Partial<Campaign> = { updatedBy: actor.uid };
    for (const [k, v] of Object.entries(dto)) {
      if (v === undefined) continue;
      (set as Record<string, unknown>)[k] = (DATE_KEYS as readonly string[]).includes(k) ? new Date(v as string) : typeof v === "string" ? v.trim() : v;
    }
    const problem = datesProblem({ ...current, ...set });
    if (problem) throw new BadRequestException(problem);
    const next = { ...current, ...set };
    if (Boolean(next.prize) !== Boolean(next.prizeRules)) throw new BadRequestException("Write both the prize and how winners are chosen, or leave both empty.");
    await this.campaigns.updateOne({ key: KEY }, { $set: set }, { upsert: true }).exec();
    await this.audit.record(actor, dto.enabled === true ? "campaign_on" : dto.enabled === false ? "campaign_off" : "campaign_update", { type: "campaign", id: KEY, label: current.hoodmasTitle }, { note: changeNote({ ...dto }, current) });
    return this.adminView();
  }
}

@ApiTags("campaigns")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Controller("campaigns")
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get("current")
  @ApiOperation({ summary: "The festive campaign and your progress in it → { campaign | null }" })
  current(@CurrentViewer() viewer: Viewer) {
    return this.campaigns.current(viewer);
  }
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("engagement.manage")
@Controller("admin/campaign")
export class AdminCampaignController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  @ApiOperation({ summary: "The festive campaign: switch, dates, words, and how it's going" })
  get() {
    return this.campaigns.adminView();
  }

  @Patch()
  @ApiOperation({ summary: "Turn it on or off, change its dates or words" })
  update(@CurrentViewer() viewer: Viewer, @Body() body: CampaignSettingsDto) {
    return this.campaigns.update(viewer, body);
  }
}

/** Temporary: remove this folder, its line in app.module.ts and `campaign` in app-config, and earned badges still show. */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: Campaign.name, schema: CampaignSchema }])],
  controllers: [CampaignsController, AdminCampaignController],
  providers: [CampaignsService],
  exports: [CampaignsService],
})
export class CampaignsModule {}
