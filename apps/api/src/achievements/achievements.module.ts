import { BadRequestException, Body, Controller, Get, Global, Injectable, Module, NotFoundException, Param, Put, Query, type OnModuleInit } from "@nestjs/common";
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsOptional, IsString, Length } from "class-validator";
import { Model } from "mongoose";
import { AuditService } from "../audit/audit.service";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { Can } from "../shared/authz/can.decorator";
import { ApiNotFound, ApiStandardErrors } from "../shared/http/api-docs";
import { AccountLifecycle } from "../users/account-lifecycle";
import { User, UserSchema, type UserDocument } from "../users/schemas/user.schema";

/** Mirrors packages/api-contract/src/achievements.ts (the API doesn't import the contract package). */
export const ACHIEVEMENT_NAMES = {
  hoodmas_starter: "Hoodmas Starter",
  festive_contributor: "Festive Contributor",
  neighbourhood_connector: "Neighbourhood Connector",
  community_voice: "Community Voice",
  new_year_trailblazer: "New Year Trailblazer",
  hoodmas_champion: "Hoodmas Champion",
} as const;
export type AchievementKey = keyof typeof ACHIEVEMENT_NAMES;
export const ACHIEVEMENT_KEYS = Object.keys(ACHIEVEMENT_NAMES) as AchievementKey[];

/**
 * What someone earned, kept for good. Its own collection on purpose: ending a campaign, or the launch
 * challenge's "Badges" switch, must never touch it.
 */
@Schema({ collection: "user_achievements" })
export class UserAchievement {
  @Prop({ required: true }) uid!: string;
  @Prop({ required: true }) key!: string;
  @Prop({ required: true }) earnedAt!: Date;
  /** What it was earned in ("hoodmas-2026"), or "staff". */
  @Prop({ required: true }) from!: string;
  /** Taken away by staff: the row stays so it isn't earned straight back. */
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;
}
export const UserAchievementSchema = SchemaFactory.createForClass(UserAchievement);
UserAchievementSchema.index({ uid: 1, key: 1 }, { unique: true });
UserAchievementSchema.index({ key: 1, earnedAt: -1 });

export interface AchievementView {
  key: string;
  name: string;
  earnedAt: string;
}

const nameOf = (key: string) => ACHIEVEMENT_NAMES[key as AchievementKey] ?? key;

@Injectable()
export class AchievementsService implements OnModuleInit {
  constructor(
    @InjectModel(UserAchievement.name) private readonly rows: Model<UserAchievement>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly audit: AuditService,
    private readonly accounts: AccountLifecycle,
  ) {}

  onModuleInit() {
    this.accounts.register({
      name: "achievements",
      purge: async (uid, dryRun) => ({ achievements: dryRun ? await this.rows.countDocuments({ uid }).exec() : (await this.rows.deleteMany({ uid }).exec()).deletedCount }),
    });
  }

  /** Newest first. */
  async of(uid: string): Promise<AchievementView[]> {
    const rows = await this.rows.find({ uid, revokedAt: null }).sort({ earnedAt: -1 }).lean<UserAchievement[]>().exec();
    return rows.map((r) => ({ key: r.key, name: nameOf(r.key), earnedAt: r.earnedAt.toISOString() }));
  }

  /** Give them these; returns only the ones that are new. Safe to repeat: earned once, and not again after staff took it away. */
  async award(uid: string, keys: AchievementKey[], from: string, now = new Date()): Promise<AchievementKey[]> {
    const fresh: AchievementKey[] = [];
    for (const key of keys) {
      try {
        const r = await this.rows.updateOne({ uid, key }, { $setOnInsert: { uid, key, earnedAt: now, from, revokedAt: null } }, { upsert: true }).exec();
        if (r.upsertedCount) fresh.push(key);
      } catch (err) {
        // Two evaluations at once: the other one gave it.
        if ((err as { code?: number }).code !== 11000) throw err;
      }
    }
    return fresh;
  }

  async counts(): Promise<Map<string, number>> {
    const rows = await this.rows.aggregate<{ _id: string; n: number }>([{ $match: { revokedAt: null } }, { $group: { _id: "$key", n: { $sum: 1 } } }]).exec();
    return new Map(rows.map((r) => [r._id, r.n]));
  }

  // ── Staff ────────────────────────────────────────────────────────────────

  async holders(key?: string): Promise<{ uid: string; displayName: string; key: string; name: string; earnedAt: string; from: string }[]> {
    const rows = await this.rows.find({ revokedAt: null, ...(key && { key }) }).sort({ earnedAt: -1 }).limit(200).lean<UserAchievement[]>().exec();
    const people = new Map((await this.users.find({ uid: { $in: rows.map((r) => r.uid) } }).select({ uid: 1, displayName: 1 }).lean<User[]>().exec()).map((u) => [u.uid, u.displayName]));
    return rows.map((r) => ({ uid: r.uid, displayName: people.get(r.uid) ?? "Neighbour", key: r.key, name: nameOf(r.key), earnedAt: r.earnedAt.toISOString(), from: r.from }));
  }

  async set(actor: Viewer, uid: string, key: AchievementKey, on: boolean, reason: string): Promise<AchievementView[]> {
    const user = await this.users.findOne({ uid, purgedAt: null }).select({ displayName: 1, accountKind: 1 }).lean<User>().exec();
    if (!user) throw new NotFoundException("Neighbour not found.");
    if (user.accountKind === "team") throw new BadRequestException("The Hood Team doesn't earn badges.");
    if (on) await this.rows.updateOne({ uid, key }, { $set: { revokedAt: null }, $setOnInsert: { earnedAt: new Date(), from: "staff" } }, { upsert: true }).exec();
    else await this.rows.updateOne({ uid, key }, { $set: { revokedAt: new Date() } }).exec();
    await this.audit.record(actor, on ? "achievement_grant" : "achievement_revoke", { type: "user", id: uid, label: user.displayName ?? "Neighbour" }, { reason, note: nameOf(key) });
    return this.of(uid);
  }
}

class HoldersQuery {
  @IsOptional() @IsIn(ACHIEVEMENT_KEYS) key?: AchievementKey;
}

class SetAchievementDto {
  @IsIn(ACHIEVEMENT_KEYS) key!: AchievementKey;
  @IsBoolean() on!: boolean;
  @IsString() @Length(3, 200) reason!: string;
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("engagement.manage")
@Controller("admin/achievements")
export class AdminAchievementsController {
  constructor(private readonly achievements: AchievementsService) {}

  @Get()
  @ApiOperation({ summary: "Who earned which badge, newest first (?key; the last 200)" })
  holders(@Query() q: HoldersQuery) {
    return this.achievements.holders(q.key);
  }

  @Put(":uid")
  @ApiOperation({ summary: "Give someone a badge, or take one away (audited)" })
  @ApiNotFound("Neighbour")
  set(@CurrentViewer() viewer: Viewer, @Param("uid") uid: string, @Body() body: SetAchievementDto) {
    return this.achievements.set(viewer, uid, body.key, body.on, body.reason);
  }
}

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: UserAchievement.name, schema: UserAchievementSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [AdminAchievementsController],
  providers: [AchievementsService],
  exports: [AchievementsService],
})
export class AchievementsModule {}
