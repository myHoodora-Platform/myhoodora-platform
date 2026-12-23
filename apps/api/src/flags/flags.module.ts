import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, type OnModuleInit } from "@nestjs/common";
import { InjectConnection, InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { Model, type Connection } from "mongoose";
import { platformOf } from "../activity/activity-rules";
import { AudienceService } from "../analytics/audience.service";
import { CohortsService } from "../analytics/cohorts.service";
import { ANALYTICS_EVENTS, type AnalyticsEventName } from "../analytics/domain/events";
import { AuditService } from "../audit/audit.service";
import { Can } from "../shared/authz/can.decorator";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { AccountLifecycle } from "../users/account-lifecycle";
import { compare, decide, type FlagRule, type FlagVariant } from "./domain/flags";

@Schema({ collection: "feature_flags", versionKey: false, timestamps: true })
export class FeatureFlag {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ default: "" }) description!: string;
  @Prop({ default: false }) on!: boolean;
  @Prop({ default: 0 }) rollout!: number;
  @Prop({ type: [String], default: [] }) platforms!: string[];
  @Prop({ type: [String], default: [] }) hoodIds!: string[];
  @Prop() cohort?: string;
  @Prop({ type: [{ key: String, weight: Number }], default: [] }) variants!: FlagVariant[];
  /** An A/B test's goal: did they do this within `windowDays` of first getting the flag. */
  @Prop() metric?: string;
  @Prop({ default: 7 }) windowDays!: number;
  @Prop() updatedByName?: string;
  updatedAt?: Date;
}
export const FeatureFlagSchema = SchemaFactory.createForClass(FeatureFlag);

/** When someone first got a version of an A/B test (one row per test and person). */
@Schema({ collection: "flag_exposures", versionKey: false })
export class FlagExposure {
  @Prop({ required: true }) key!: string;
  @Prop({ required: true }) uid!: string;
  @Prop({ required: true }) variant!: string;
  @Prop({ required: true }) at!: Date;
}
export const FlagExposureSchema = SchemaFactory.createForClass(FlagExposure);
FlagExposureSchema.index({ key: 1, uid: 1 }, { unique: true });
FlagExposureSchema.index({ key: 1, variant: 1 });

const CACHE_MS = 30_000;
const KEY = /^[a-z0-9][a-z0-9-]{1,39}$/;

@Injectable()
export class FlagsService implements OnModuleInit {
  private cache: { at: number; flags: (FeatureFlag & { _id: unknown })[] } | null = null;
  private cohortSets = new Map<string, { at: number; set: Set<string> }>();
  private exposed = new Set<string>();

  constructor(
    @InjectModel(FeatureFlag.name) private readonly flags: Model<FeatureFlag>,
    @InjectModel(FlagExposure.name) private readonly exposures: Model<FlagExposure>,
    @InjectConnection() private readonly connection: Connection,
    private readonly cohorts: CohortsService,
    private readonly audience: AudienceService,
    private readonly audit: AuditService,
    private readonly accounts: AccountLifecycle,
  ) {}

  onModuleInit() {
    this.accounts.register({
      name: "flags",
      purge: async (uid, dryRun) => ({ flagExposures: dryRun ? await this.exposures.countDocuments({ uid }).exec() : (await this.exposures.deleteMany({ uid }).exec()).deletedCount }),
    });
  }

  private async all() {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.flags;
    const flags = await this.flags.find().lean<(FeatureFlag & { _id: unknown })[]>().exec();
    this.cache = { at: Date.now(), flags };
    return flags;
  }

  private async inCohort(cohort: string, uid: string) {
    let hit = this.cohortSets.get(cohort);
    if (!hit || Date.now() - hit.at > 60_000) {
      const members = await this.cohorts.members(cohort).catch(() => ({ uids: [] as string[] }));
      hit = { at: Date.now(), set: new Set(members.uids) };
      this.cohortSets.set(cohort, hit);
    }
    return hit.set.has(uid);
  }

  /** Every flag for this person: `true`/`false`, or a version's key for an A/B test. A/B tests record when they first got it. */
  async forViewer(viewer: Viewer, userAgent: string | undefined): Promise<Record<string, boolean | string>> {
    const platform = platformOf(userAgent);
    const out: Record<string, boolean | string> = {};
    const firsts: FlagExposure[] = [];
    for (const f of await this.all()) {
      const rule: FlagRule = { key: f.key, on: f.on, rollout: f.rollout, platforms: f.platforms, hoodIds: f.hoodIds, cohort: f.cohort, variants: f.variants };
      const d = decide(rule, { uid: viewer.uid, platform, hoodId: viewer.hoodId ?? undefined, inCohort: f.cohort ? await this.inCohort(f.cohort, viewer.uid) : undefined });
      out[f.key] = d.on ? (d.variant ?? true) : false;
      if (d.on && d.variant && !this.exposed.has(`${f.key}:${viewer.uid}`)) {
        this.exposed.add(`${f.key}:${viewer.uid}`);
        firsts.push({ key: f.key, uid: viewer.uid, variant: d.variant, at: new Date() });
      }
    }
    if (this.exposed.size > 200_000) this.exposed.clear();
    if (firsts.length)
      await this.exposures
        .bulkWrite(firsts.map((e) => ({ updateOne: { filter: { key: e.key, uid: e.uid }, update: { $setOnInsert: e }, upsert: true } })), { ordered: false })
        .catch(() => undefined);
    return out;
  }

  private view(f: FeatureFlag) {
    return {
      key: f.key,
      description: f.description,
      on: f.on,
      rollout: f.rollout,
      platforms: f.platforms,
      hoodIds: f.hoodIds,
      cohort: f.cohort ?? null,
      variants: f.variants.map((v) => ({ key: v.key, weight: v.weight })),
      metric: f.metric ?? null,
      windowDays: f.windowDays,
      updatedAt: f.updatedAt?.toISOString() ?? null,
      updatedByName: f.updatedByName ?? null,
    };
  }

  async list() {
    return (await this.flags.find().sort({ key: 1 }).lean<FeatureFlag[]>().exec()).map((f) => this.view(f));
  }

  async save(actor: Viewer, input: FlagInput, create: boolean) {
    if (!KEY.test(input.key)) throw new BadRequestException("A key is 2 to 40 lowercase letters, numbers and dashes, like new-composer.");
    const variants = input.variants ?? [];
    if (variants.length === 1) throw new BadRequestException("An A/B test needs at least two versions. Leave versions empty for a plain on/off flag.");
    if (new Set(variants.map((v) => v.key)).size !== variants.length) throw new BadRequestException("Each version needs its own name.");
    if (variants.length >= 2 && !input.metric) throw new BadRequestException("Choose the goal the versions are compared on.");
    const exists = await this.flags.exists({ key: input.key }).exec();
    if (create && exists) throw new BadRequestException("A flag with that key already exists.");
    if (!create && !exists) throw new NotFoundException("No such flag.");
    const { key, ...rest } = input;
    const doc = await this.flags
      .findOneAndUpdate({ key }, { $set: { ...rest, variants, cohort: rest.cohort || undefined, updatedByName: actor.displayName ?? "Staff" } }, { upsert: create, new: true })
      .lean<FeatureFlag>()
      .exec();
    this.cache = null;
    await this.audit.record(actor, create ? "flag_created" : "flag_updated", { type: "flag", id: key, label: key }, { note: `${input.on ? "on" : "off"}, ${input.rollout}%${variants.length ? `, versions ${variants.map((v) => `${v.key}:${v.weight}`).join(" ")}` : ""}` });
    return this.view(doc!);
  }

  async remove(actor: Viewer, key: string) {
    const doc = await this.flags.findOneAndDelete({ key }).lean().exec();
    if (!doc) throw new NotFoundException("No such flag.");
    await this.exposures.deleteMany({ key }).exec();
    this.cache = null;
    await this.audit.record(actor, "flag_deleted", { type: "flag", id: key, label: key });
  }

  /** An A/B test's results: per version, people who got it, how many did the goal within the window, and against the control. */
  async results(key: string) {
    const flag = await this.flags.findOne({ key }).lean<FeatureFlag>().exec();
    if (!flag) throw new NotFoundException("No such flag.");
    const a = await this.audience.get(false);
    const exposures = await this.exposures.find({ key, uid: { $nin: a.uids } }).lean().exec();
    const windowMs = flag.windowDays * 86_400_000;
    const first = exposures.reduce((m, e) => Math.min(m, e.at.getTime()), Date.now());
    const converted = new Set<string>();
    if (flag.metric && exposures.length) {
      const uids = exposures.map((e) => e.uid);
      const since = new Date(first);
      const rows =
        flag.metric === "active"
          ? await this.connection.collection("daily_activity").find({ uid: { $in: uids }, lastAt: { $gte: since } }).project<{ uid: string; lastAt: Date }>({ uid: 1, lastAt: 1 }).toArray().then((r) => r.map((x) => ({ uid: x.uid, at: x.lastAt })))
          : await this.connection.collection("analytics_events").find({ name: flag.metric, uid: { $in: uids }, at: { $gte: since } }).project<{ uid: string; at: Date }>({ uid: 1, at: 1 }).toArray();
      const firstAt = new Map(exposures.map((e) => [e.uid, e.at.getTime()]));
      for (const r of rows) {
        const t0 = firstAt.get(r.uid);
        if (t0 !== undefined && r.at.getTime() >= t0 && r.at.getTime() - t0 <= windowMs) converted.add(r.uid);
      }
    }
    const versions = flag.variants.map((v) => {
      const got = exposures.filter((e) => e.variant === v.key);
      return { key: v.key, people: got.length, converted: got.filter((e) => converted.has(e.uid)).length };
    });
    const control = versions[0];
    return {
      key,
      metric: flag.metric ?? null,
      windowDays: flag.windowDays,
      startedAt: exposures.length ? new Date(first).toISOString() : null,
      versions: versions.map((v, i) => ({
        ...v,
        rate: v.people ? v.converted / v.people : 0,
        ...(i > 0 && control && { vsControl: compare(control, v) }),
      })),
    };
  }
}

class VariantDto implements FlagVariant {
  @Matches(/^[a-z0-9][a-z0-9-]{0,29}$/) key!: string;
  @Type(() => Number) @IsNumber() @Min(0) @Max(100) weight!: number;
}
class FlagInput {
  @IsString() key!: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsBoolean() on!: boolean;
  @Type(() => Number) @IsInt() @Min(0) @Max(100) rollout!: number;
  @IsOptional() @IsArray() @IsIn(["web", "android", "ios"], { each: true }) platforms?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsMongoId({ each: true }) hoodIds?: string[];
  @IsOptional() @IsString() cohort?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => VariantDto) variants?: VariantDto[];
  @IsOptional() @IsIn(ANALYTICS_EVENTS) metric?: AnalyticsEventName;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) windowDays?: number;
}
class FlagKeyDto {
  @Length(2, 40) key!: string;
}

/** Signed in: every flag for me (§60). The web and the app read this once per session. */
@ApiTags("flags")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Controller("flags")
export class FlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Get()
  @ApiOperation({ summary: "My flags → { flags: { key: true | false | version } }" })
  async mine(@CurrentViewer() viewer: Viewer, @Headers("user-agent") userAgent: string | undefined) {
    return { flags: await this.flags.forViewer(viewer, userAgent) };
  }
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("admin.access")
@Controller("admin/flags")
export class AdminFlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Get()
  @ApiOperation({ summary: "All flags and A/B tests" })
  list() {
    return this.flags.list();
  }

  @Get(":key/results")
  @ApiOperation({ summary: "An A/B test's results per version against the control (staff, test accounts and demo Hoods left out)" })
  results(@Param() p: FlagKeyDto) {
    return this.flags.results(p.key);
  }

  @Post()
  @Can("settings.manage")
  @ApiOperation({ summary: "Create a flag or A/B test (audited)" })
  create(@CurrentViewer() viewer: Viewer, @Body() body: FlagInput) {
    return this.flags.save(viewer, body, true);
  }

  @Patch(":key")
  @Can("settings.manage")
  @ApiOperation({ summary: "Change a flag: on/off, rollout, targeting, versions, goal (audited)" })
  update(@CurrentViewer() viewer: Viewer, @Param() p: FlagKeyDto, @Body() body: FlagInput) {
    return this.flags.save(viewer, { ...body, key: p.key }, false);
  }

  @Delete(":key")
  @Can("settings.manage")
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiOperation({ summary: "Delete a flag and its A/B test records (audited)" })
  remove(@CurrentViewer() viewer: Viewer, @Param() p: FlagKeyDto) {
    return this.flags.remove(viewer, p.key);
  }
}

/** Feature flags and A/B tests (contract §60). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FeatureFlag.name, schema: FeatureFlagSchema },
      { name: FlagExposure.name, schema: FlagExposureSchema },
    ]),
  ],
  controllers: [FlagsController, AdminFlagsController],
  providers: [FlagsService],
})
export class FlagsModule {}
