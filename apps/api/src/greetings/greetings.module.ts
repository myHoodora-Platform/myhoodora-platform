import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, HttpStatus, Injectable, Logger, Module, NotFoundException, Param, Patch, Post, Query, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { changeNote } from "../audit/domain/audit-notes";
import { ConfigService } from "@nestjs/config";
import { InjectConnection, InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsMongoId, IsOptional, IsString, IsUrl, Length, Max, Min, ValidateIf, ValidateNested } from "class-validator";
import { Connection, Model } from "mongoose";
import { AdminModule } from "../admin/admin.module";
import { BROADCAST_PLACES } from "../admin/broadcast-rules";
import { BroadcastsService } from "../admin/broadcasts.service";
import { AuditService } from "../audit/audit.service";
import { CampaignsService } from "../campaigns/campaigns.module";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { Can } from "../shared/authz/can.decorator";
import { ApiNotFound, ApiStandardErrors } from "../shared/http/api-docs";
import { StorageService } from "../storage/storage.service";
import { AccountLifecycle } from "../users/account-lifecycle";
import {
  ANNOUNCEMENT_ACCENTS,
  ANNOUNCEMENT_CAPS,
  ANNOUNCEMENT_KINDS,
  ANNOUNCEMENT_PLATFORMS,
  type AnnouncementAccent,
  type AnnouncementAudience,
  type AnnouncementKind,
  type AnnouncementPlatform,
  DEFAULT_GREETINGS,
  GREETING_ARTS,
  GREETING_LAYOUTS,
  type GreetingLayout,
  GREETING_TEXT,
  inQuietHours,
  pickAnnouncement,
  PUSH_GRACE_MS,
  pushedToday,
  type GreetingArt,
  type ViewRow,
} from "./greeting-rules";

/** A push is at most a minute late. */
const SWEEP_EVERY_MS = 60_000;
/** Asked for at every app start. */
const CACHE_MS = 60_000;
const VIEW_DAYS = 180;

@Schema({ timestamps: true, collection: "greetings" })
export class Greeting {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ required: true, maxlength: 60 }) label!: string;
  @Prop({ type: String, enum: GREETING_ARTS, required: true }) art!: GreetingArt;
  @Prop() imageUrl?: string;
  @Prop({ required: true, maxlength: 60 }) title!: string;
  @Prop({ required: true, maxlength: 240 }) body!: string;
  @Prop({ required: true, maxlength: 24 }) button!: string;
  @Prop({ required: true }) href!: string;
  @Prop({ default: false }) enabled!: boolean;
  @Prop({ default: true }) push!: boolean;
  @Prop({ required: true }) startsAt!: Date;
  @Prop({ required: true }) endsAt!: Date;
  @Prop({ type: String, enum: GREETING_LAYOUTS, default: "popup" }) layout!: GreetingLayout;
  @Prop({ default: false }) custom!: boolean;
  /** Claimed as its push goes out, so two servers can't both send it. */
  @Prop({ type: Date, default: null }) pushedAt?: Date | null;
  @Prop() broadcastId?: string;
  /** Who switched it on: the push is sent in their name. */
  @Prop({ type: Object }) by?: { uid: string; name?: string };
  // ── Announcements: who, where, how often, and from whom ──
  @Prop({ type: String, enum: ANNOUNCEMENT_KINDS, default: "official" }) kind!: AnnouncementKind;
  /** A sponsored one says whose it is. */
  @Prop({ type: Object }) sponsor?: { name: string; logoUrl?: string };
  @Prop({ type: Object, default: { type: "all" } }) audience!: AnnouncementAudience;
  @Prop({ type: [String], enum: ANNOUNCEMENT_PLATFORMS, default: ["web", "app"] }) platforms!: AnnouncementPlatform[];
  /** How many times one person may see it, and how many days apart. */
  @Prop({ type: Object, default: { times: 1, gapDays: 1 } }) repeat!: { times: number; gapDays: number };
  @Prop({ type: String, enum: ANNOUNCEMENT_ACCENTS, default: "brand" }) accent!: AnnouncementAccent;
  /** A wide picture staff uploaded (2:1), for sheets, strips and the desktop pop-up. */
  @Prop() wideImageUrl?: string;
}
export const GreetingSchema = SchemaFactory.createForClass(Greeting);

/** One person saw one greeting, and whether they pressed its button. So it pops up once, on whichever device comes first. */
@Schema({ collection: "greeting_views" })
export class GreetingViewed {
  @Prop({ required: true }) key!: string;
  @Prop({ required: true }) uid!: string;
  @Prop({ required: true }) at!: Date;
  @Prop({ default: false }) tapped!: boolean;
  /** Times shown (older rows: missing, meaning once), the last, and the last few, for the caps. */
  @Prop() count?: number;
  @Prop() lastAt?: Date;
  @Prop({ type: [Date] }) shows?: Date[];
  /** A pop-up or sheet (a strip doesn't interrupt), and whether it was sponsored. */
  @Prop() intrusive?: boolean;
  @Prop() sponsored?: boolean;
}
export const GreetingViewedSchema = SchemaFactory.createForClass(GreetingViewed);
GreetingViewedSchema.index({ key: 1, uid: 1 }, { unique: true });
GreetingViewedSchema.index({ uid: 1, lastAt: -1 });
GreetingViewedSchema.index({ at: 1 }, { expireAfterSeconds: VIEW_DAYS * 24 * 3600 });

class AudienceDto {
  @IsIn(["all", "hood", "unverified"]) type!: "all" | "hood" | "unverified";
  @ValidateIf((o: AudienceDto) => o.type === "hood") @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsMongoId({ each: true }) hoodIds?: string[];
}

class RepeatDto {
  @IsInt() @Min(1) @Max(ANNOUNCEMENT_CAPS.maxTimes) times!: number;
  @IsInt() @Min(1) @Max(ANNOUNCEMENT_CAPS.maxGapDays) gapDays!: number;
}

class SponsorDto {
  @IsString() @Length(2, 60) name!: string;
  @IsOptional() @IsUrl({ protocols: ["https"], require_protocol: true }) logoUrl?: string;
}

class GreetingInputDto {
  @IsOptional() @IsString() @Length(2, 60) label?: string;
  @IsOptional() @IsIn(GREETING_ARTS) art?: GreetingArt;
  /** null goes back to our own picture. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUrl({ protocols: ["https"], require_protocol: true }) imageUrl?: string | null;
  @IsOptional() @IsString() @Length(3, 60) title?: string;
  @IsOptional() @IsString() @Length(10, 240) body?: string;
  @IsOptional() @IsString() @Length(2, 24) button?: string;
  @IsOptional() @IsIn(BROADCAST_PLACES) href?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() push?: boolean;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @IsDateString() endsAt?: string;
  @IsOptional() @IsIn(GREETING_LAYOUTS) layout?: GreetingLayout;
  @IsOptional() @IsIn(ANNOUNCEMENT_KINDS) kind?: AnnouncementKind;
  /** null: no sponsor (an official one). */
  @IsOptional() @ValidateIf((_, v) => v !== null) @ValidateNested() @Type(() => SponsorDto) sponsor?: SponsorDto | null;
  @IsOptional() @ValidateNested() @Type(() => AudienceDto) audience?: AudienceDto;
  @IsOptional() @IsArray() @ArrayMinSize(1) @IsIn(ANNOUNCEMENT_PLATFORMS, { each: true }) platforms?: AnnouncementPlatform[];
  @IsOptional() @ValidateNested() @Type(() => RepeatDto) repeat?: RepeatDto;
  @IsOptional() @IsIn(ANNOUNCEMENT_ACCENTS) accent?: AnnouncementAccent;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUrl({ protocols: ["https"], require_protocol: true }) wideImageUrl?: string | null;
}

class CurrentQuery {
  /** Where they are; older clients don't say. */
  @IsOptional() @IsIn(ANNOUNCEMENT_PLATFORMS) platform?: AnnouncementPlatform;
  /** 2: the client knows announcements (sponsored, words only, repeats). Older ones don't send it. */
  @IsOptional() @IsIn(["2"]) v?: string;
}

class SeenDto {
  /** They pressed its button. */
  @IsOptional() @IsBoolean() tapped?: boolean;
}

@Injectable()
export class GreetingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Greetings");
  private readonly appUrl: string;
  private timer?: NodeJS.Timeout;
  private cache: { at: number; value: Greeting[] } | null = null;

  constructor(
    @InjectModel(Greeting.name) private readonly greetings: Model<Greeting>,
    @InjectModel(GreetingViewed.name) private readonly views: Model<GreetingViewed>,
    @InjectConnection() private readonly connection: Connection,
    private readonly broadcasts: BroadcastsService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly accounts: AccountLifecycle,
    private readonly campaigns: CampaignsService,
    config: ConfigService,
  ) {
    this.appUrl = config.get<string>("appUrl")!;
  }

  async onModuleInit() {
    this.accounts.register({
      name: "greetings",
      purge: async (uid, dryRun) => ({ greetingViews: dryRun ? await this.views.countDocuments({ uid }).exec() : (await this.views.deleteMany({ uid }).exec()).deletedCount }),
    });
    this.storage.registerReferenceSource({
      name: "greetings",
      inUse: async (urls) => (await this.greetings.find({ imageUrl: { $in: urls } }).select({ imageUrl: 1 }).lean<Greeting[]>().exec()).map((g) => g.imageUrl!),
    });
    // Written once, all switched off, for staff to check.
    for (const g of DEFAULT_GREETINGS) await this.greetings.updateOne({ key: g.key }, { $setOnInsert: g }, { upsert: true }).exec().catch(() => undefined);
    // Ours from before announcements had colours: festive ones look festive.
    await this.greetings.updateMany({ custom: false, accent: { $exists: false } }, { $set: { accent: "festive" } }).exec().catch(() => undefined);
    this.timer = setInterval(() => void this.pushDue().catch((err: Error) => this.logger.warn(`Couldn't send a greeting: ${err.message}`)), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  // ── For the apps ─────────────────────────────────────────────────────────

  /**
   * The announcement to show this person now, or null: within its times, for them, on this platform, not
   * seen too often, and inside the caps on everything together (greeting-rules.ts). `v2`: a client that
   * knows announcements; older ones get only official ones with a picture, once.
   */
  async current(viewer: Viewer, opts: { platform?: AnnouncementPlatform; v2?: boolean } = {}, now = new Date()) {
    if (!this.cache || Math.abs(now.getTime() - this.cache.at) >= CACHE_MS)
      this.cache = { at: now.getTime(), value: await this.greetings.find({ enabled: true, endsAt: { $gt: now } }).lean<Greeting[]>().exec() };
    if (!this.cache.value.length) return { greeting: null };
    const [user, views] = await Promise.all([
      this.connection.collection("users").findOne({ uid: viewer.uid }, { projection: { createdAt: 1, accountKind: 1 } }),
      this.views.find({ uid: viewer.uid }).lean<ViewRow[]>().exec(),
    ]);
    // The Hood Team is a system account.
    if (user?.accountKind === "team") return { greeting: null };
    const legacy = !opts.v2;
    const ctx = { now, who: { verificationStatus: viewer.verificationStatus, hoodId: viewer.hoodId, createdAt: (user?.createdAt as Date | undefined) ?? null }, platform: opts.platform ?? null, legacy, views };
    const candidates: Greeting[] = [];
    for (const g of this.cache.value) if (!(await this.promisesNothing(g))) candidates.push(g);
    const g = pickAnnouncement(candidates, ctx, (c) => this.picture(c, "popup") !== null || this.picture(c, "wide") !== null);
    if (!g) return { greeting: null };
    const tall = this.picture(g, "popup");
    const wide = this.picture(g, "wide");
    const mine = views.find((v) => v.key === g.key);
    return {
      greeting: {
        key: g.key,
        title: g.title,
        body: g.body,
        button: g.button,
        href: g.href,
        // Older clients need one; they only get ones that have one.
        image: tall ?? wide,
        imageText: g.imageUrl || g.wideImageUrl ? g.title : GREETING_TEXT[g.art],
        endsAt: g.endsAt.toISOString(),
        layout: g.layout ?? "popup",
        ...(!legacy && {
          wideImage: wide,
          kind: g.kind ?? "official",
          sponsor: g.kind === "sponsored" && g.sponsor ? { name: g.sponsor.name, logo: g.sponsor.logoUrl ?? null } : null,
          accent: g.accent ?? "brand",
          showing: (mine?.count ?? (mine ? 1 : 0)) + 1,
        }),
      },
    };
  }

  /**
   * Shown (counts a showing, unless it was just shown on another device), or its button pressed (`tapped`).
   * Unknown keys are ignored: a client may hold one that was deleted.
   */
  async seen(uid: string, key: string, tapped: boolean, now = new Date()): Promise<void> {
    const g = await this.greetings.findOne({ key }).select({ layout: 1, kind: 1 }).lean<Pick<Greeting, "layout" | "kind">>().exec();
    if (!g) return;
    if (tapped) {
      await this.views.updateOne({ key, uid }, { $setOnInsert: { at: now, count: 1, lastAt: now, shows: [now] }, $set: { tapped: true } }, { upsert: true }).exec();
      return;
    }
    const flags = { intrusive: (g.layout ?? "popup") !== "strip", sponsored: g.kind === "sponsored" };
    const recent = new Date(now.getTime() - ANNOUNCEMENT_CAPS.sameShowingMs);
    // A new showing only if the last was a while ago: the same pop-up on a phone and a laptop counts once.
    // An update pipeline (the count and the list depend on what's there), so through the driver: Mongoose refuses pipelines.
    const res = await this.views.collection.updateOne({ key, uid, $or: [{ lastAt: { $lt: recent } }, { lastAt: { $exists: false }, at: { $lt: recent } }] }, [
      { $set: { count: { $add: [{ $ifNull: ["$count", 1] }, 1] }, lastAt: now, shows: { $slice: [{ $concatArrays: [{ $ifNull: ["$shows", ["$at"]] }, [now]] }, -10] }, ...flags } },
    ]);
    if (res.matchedCount) return;
    await this.views.updateOne({ key, uid }, { $setOnInsert: { at: now, count: 1, lastAt: now, shows: [now], ...flags } }, { upsert: true }).exec().catch((err: { code?: number }) => {
      if (err.code !== 11000) throw err;
    });
  }

  /** "Stand a chance to win", when the campaign has no prize (any more): it can't be shown or sent. */
  private async promisesNothing(g: Pick<Greeting, "art" | "imageUrl">): Promise<boolean> {
    return g.art === "win" && !g.imageUrl && !(await this.campaigns.prize());
  }

  /** Its tall picture (pop-ups on phones) or wide one (sheets, strips, the desktop pop-up); null when it has none. */
  private picture(g: Pick<Greeting, "art" | "imageUrl" | "wideImageUrl">, shape: "popup" | "wide"): string | null {
    if (shape === "wide" && g.wideImageUrl) return g.wideImageUrl;
    if (g.imageUrl) return g.imageUrl;
    if (shape === "popup" && g.wideImageUrl) return null;
    return g.art === "none" ? null : `${this.appUrl}/greetings/${g.art}${shape === "wide" ? "-push.jpg" : ".webp"}`;
  }

  // ── The push ─────────────────────────────────────────────────────────────

  /**
   * Sends what's due. Each one once, ever, and never long after its time; never at night in Lagos, and at
   * most one a Lagos day (a second waits, and may miss its window). Sponsored ones and web-only ones never push.
   */
  async pushDue(now = new Date()): Promise<number> {
    if (inQuietHours(now)) return 0;
    let sent = 0;
    const prize = await this.campaigns.prize();
    for (;;) {
      const today = await this.greetings.find({ pushedAt: { $gte: new Date(now.getTime() - 26 * 3_600_000) } }).select({ pushedAt: 1 }).lean<Pick<Greeting, "pushedAt">[]>().exec();
      if (pushedToday(today.map((g) => g.pushedAt), now)) return sent;
      const g = await this.greetings
        .findOneAndUpdate(
          { enabled: true, push: true, pushedAt: null, kind: { $ne: "sponsored" }, platforms: { $ne: ["web"] }, startsAt: { $lte: now, $gt: new Date(now.getTime() - PUSH_GRACE_MS) }, endsAt: { $gt: now }, ...(!prize && { art: { $ne: "win" } }) },
          { $set: { pushedAt: now } },
          { returnDocument: "after", sort: { startsAt: -1 } },
        )
        .lean<Greeting>()
        .exec();
      if (!g) return sent;
      try {
        const actor = { uid: g.by?.uid ?? "system", displayName: g.by?.name ?? "myHoodora", role: "admin" } as Viewer;
        const image = this.picture(g, "wide");
        const { id } = await this.broadcasts.send(actor, { title: g.title, body: g.body, audience: g.audience ?? { type: "all" }, channels: ["app"], href: g.href, ...(image && { image }) });
        await this.greetings.updateOne({ key: g.key }, { $set: { broadcastId: id } }).exec();
        sent++;
      } catch (err) {
        // Nothing was recorded, so the next minute may try again.
        await this.greetings.updateOne({ key: g.key }, { $set: { pushedAt: null } }).exec();
        throw err;
      }
    }
  }

  // ── Staff ────────────────────────────────────────────────────────────────

  async list(now = new Date()) {
    const rows = await this.greetings.find().sort({ startsAt: 1 }).lean<Greeting[]>().exec();
    const ids = rows.flatMap((g) => (g.broadcastId ? [`broadcast:${g.broadcastId}`] : []));
    const [seen, pushes] = await Promise.all([
      this.views.aggregate<{ _id: string; seen: number; tapped: number }>([{ $group: { _id: "$key", seen: { $sum: 1 }, tapped: { $sum: { $cond: ["$tapped", 1, 0] } } } }]).exec(),
      this.connection
        .collection("push_sends")
        .aggregate<{ _id: string; devices: number; handedOver: number; opened: number }>([{ $match: { ref: { $in: ids } } }, { $group: { _id: "$ref", devices: { $sum: "$devices" }, handedOver: { $sum: "$handedOver" }, opened: { $sum: "$opened" } } }])
        .toArray(),
    ]);
    const seenBy = new Map(seen.map((s) => [s._id, s]));
    const pushBy = new Map(pushes.map(({ _id, ...p }) => [_id, p]));
    return rows.map((g) => ({
      key: g.key,
      label: g.label,
      art: g.art,
      imageUrl: g.imageUrl ?? null,
      title: g.title,
      body: g.body,
      button: g.button,
      href: g.href,
      enabled: g.enabled,
      push: g.push,
      startsAt: g.startsAt.toISOString(),
      endsAt: g.endsAt.toISOString(),
      layout: g.layout ?? "popup",
      kind: g.kind ?? "official",
      sponsor: g.sponsor ? { name: g.sponsor.name, logoUrl: g.sponsor.logoUrl ?? null } : null,
      audience: g.audience ?? { type: "all" },
      platforms: g.platforms ?? ["web", "app"],
      repeat: g.repeat ?? { times: 1, gapDays: 1 },
      accent: g.accent ?? "brand",
      wideImageUrl: g.wideImageUrl ?? null,
      custom: g.custom,
      live: g.enabled && g.startsAt <= now && now < g.endsAt,
      pushedAt: g.pushedAt?.toISOString() ?? null,
      stats: { seen: seenBy.get(g.key)?.seen ?? 0, tapped: seenBy.get(g.key)?.tapped ?? 0, pushed: pushBy.get(`broadcast:${g.broadcastId}`) ?? { devices: 0, handedOver: 0, opened: 0 } },
    }));
  }

  async create(actor: Viewer, dto: GreetingInputDto) {
    const { label, title, body, button, startsAt, endsAt } = dto;
    if (!label || !title || !body || !button || !startsAt || !endsAt) throw new BadRequestException("A greeting needs a name, words, a button, and start and end times.");
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "greeting";
    const key = `${slug}-${startsAt.slice(0, 10)}`;
    const doc = { key, art: "celebrate" as GreetingArt, href: "/news-feed", push: dto.kind !== "sponsored", ...this.clean(dto), enabled: dto.enabled ?? false, custom: true, by: { uid: actor.uid, name: actor.displayName } };
    await this.check(doc as Greeting);
    try {
      await this.greetings.create(doc);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) throw new ConflictException("There's already a greeting with that name on that day.");
      throw err;
    }
    this.cache = null;
    await this.audit.record(actor, "greeting_create", { type: "greeting", id: key, label });
    return this.list();
  }

  async update(actor: Viewer, key: string, dto: GreetingInputDto) {
    const now = await this.find(key);
    const set = this.clean(dto);
    const unset = (["imageUrl", "wideImageUrl", "sponsor"] as const).filter((k) => dto[k] === null);
    const next = { ...now, ...set } as Greeting;
    for (const k of unset) delete next[k];
    // A sponsored one never pushes.
    if (next.kind === "sponsored") set.push = false;
    await this.check({ ...next, push: set.push ?? next.push });
    // Its name goes on the push, so it's whoever last switched it on.
    await this.greetings.updateOne({ key }, { $set: { ...set, ...(dto.enabled && { by: { uid: actor.uid, name: actor.displayName } }) }, ...(unset.length && { $unset: Object.fromEntries(unset.map((k) => [k, ""])) }) }).exec();
    this.cache = null;
    await this.audit.record(actor, dto.enabled === true && !now.enabled ? "greeting_on" : dto.enabled === false && now.enabled ? "greeting_off" : "greeting_update", { type: "greeting", id: key, label: now.label }, { note: changeNote({ ...dto }, now) });
    return this.list();
  }

  async remove(actor: Viewer, key: string) {
    const g = await this.find(key);
    if (!g.custom) throw new ConflictException("This one comes with myHoodora. Switch it off instead.");
    await this.greetings.deleteOne({ key }).exec();
    this.cache = null;
    await this.audit.record(actor, "greeting_delete", { type: "greeting", id: key, label: g.label });
    return this.list();
  }

  private async find(key: string): Promise<Greeting> {
    const g = await this.greetings.findOne({ key }).lean<Greeting>().exec();
    if (!g) throw new NotFoundException("Greeting not found.");
    return g;
  }

  private clean(dto: GreetingInputDto): Partial<Greeting> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(dto)) {
      if (v === undefined || v === null) continue;
      if (k === "audience") {
        const a = v as AudienceDto;
        out[k] = a.type === "hood" ? { type: "hood", hoodIds: [...new Set(a.hoodIds ?? [])] } : { type: a.type };
      } else if (k === "sponsor") {
        const sp = v as SponsorDto;
        out[k] = { name: sp.name.trim(), ...(sp.logoUrl && { logoUrl: sp.logoUrl }) };
      } else if (k === "repeat" || k === "platforms") out[k] = k === "platforms" ? [...new Set(v as string[])] : { times: (v as RepeatDto).times, gapDays: (v as RepeatDto).gapDays };
      else out[k] = k === "startsAt" || k === "endsAt" ? new Date(v as string) : typeof v === "string" ? v.trim() : v;
    }
    if (out.kind === "sponsored") out.push = false;
    return out as Partial<Greeting>;
  }

  private async check(g: Greeting): Promise<void> {
    if (g.endsAt <= g.startsAt) throw new BadRequestException("It has to end after it starts.");
    if (g.kind === "sponsored" && !g.sponsor?.name) throw new BadRequestException("Say who's sponsoring it: neighbours always see whose it is.");
    if (g.kind !== "sponsored" && g.sponsor) throw new BadRequestException("Only a sponsored one has a sponsor.");
    if (g.enabled && (await this.promisesNothing(g))) throw new BadRequestException("Add the prize and how winners are chosen first (Festive hub, The prize). Otherwise this promises something that isn't there.");
  }
}

@ApiTags("greetings")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Controller("greetings")
export class GreetingsController {
  constructor(private readonly greetings: GreetingsService) {}

  @Get("current")
  @ApiOperation({ summary: "The announcement to show now → { greeting | null }. Within its times, for this person and platform, inside the caps on how often" })
  current(@CurrentViewer() viewer: Viewer, @Query() q: CurrentQuery) {
    return this.greetings.current(viewer, { platform: q.platform, v2: q.v === "2" });
  }

  @Post(":key/seen")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiOperation({ summary: "It was shown; tapped: true when its button was pressed" })
  async seen(@CurrentViewer() viewer: Viewer, @Param("key") key: string, @Body() body: SeenDto): Promise<void> {
    await this.greetings.seen(viewer.uid, key, body.tapped === true);
  }
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("engagement.manage")
@Controller("admin/greetings")
export class AdminGreetingsController {
  constructor(private readonly greetings: GreetingsService) {}

  @Get()
  @ApiOperation({ summary: "Every announcement, when and where it runs, and how it did" })
  list() {
    return this.greetings.list();
  }

  @Post()
  @ApiOperation({ summary: "Add a greeting (off until enabled)" })
  create(@CurrentViewer() viewer: Viewer, @Body() body: GreetingInputDto) {
    return this.greetings.create(viewer, body);
  }

  @Patch(":key")
  @ApiOperation({ summary: "Switch one on or off, or change its words, picture or times" })
  @ApiNotFound("Greeting")
  update(@CurrentViewer() viewer: Viewer, @Param("key") key: string, @Body() body: GreetingInputDto) {
    return this.greetings.update(viewer, key, body);
  }

  @Delete(":key")
  @ApiOperation({ summary: "Delete one that staff added" })
  @ApiNotFound("Greeting")
  remove(@CurrentViewer() viewer: Viewer, @Param("key") key: string) {
    return this.greetings.remove(viewer, key);
  }
}

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Greeting.name, schema: GreetingSchema },
      { name: GreetingViewed.name, schema: GreetingViewedSchema },
    ]),
    AdminModule,
  ],
  controllers: [GreetingsController, AdminGreetingsController],
  providers: [GreetingsService],
})
export class GreetingsModule {}
