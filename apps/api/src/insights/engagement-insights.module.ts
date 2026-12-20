import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Put, Query } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from "class-validator";
import { Connection } from "mongoose";
import { CLIENT_PLATFORMS, type ClientPlatform } from "../activity/activity.schema";
import { retention, type RetentionCohort } from "../activity/activity-rules";
import { AudienceService } from "../analytics/audience.service";
import { AuditService } from "../audit/audit.service";
import { addDays, lagosDay } from "../engagement/domain/streak";
import { HOOD_TEAM_UID } from "../hood-content/domain/hood-team";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { Can } from "../shared/authz/can.decorator";
import { ApiNotFound, ApiStandardErrors } from "../shared/http/api-docs";
import { VERIFICATION_SOURCES, type VerificationSource } from "../users/schemas/user.schema";

const TZ = "Africa/Lagos";
/** Join weeks in the "do people come back?" table, and the weeks followed for each. */
const COHORT_WEEKS = 8;
const FOLLOWED_WEEKS = 4;
/** What counts as taking part, as for streaks (engagement.service.ts): reactions are too easy to count. */
const TAKING_PART = [
  { collection: "posts", uid: "authorUid" },
  { collection: "comments", uid: "authorUid" },
  { collection: "poll_votes", uid: "uid" },
  { collection: "rsvps", uid: "uid" },
] as const;

export interface EngagementDay {
  day: string;
  /** People who opened the app or website. Null before counting began. */
  active: number | null;
  platforms: Record<ClientPlatform, number> | null;
  /** People who posted, commented, voted or answered an event. */
  tookPart: number;
  neighbourPosts: number;
  teamPosts: number;
  comments: number;
}

export interface PushFigures {
  /** Pushes to a phone: tried, taken by the push service, handed on to Apple or Google, tapped. */
  devices: number;
  accepted: number;
  handedOver: number;
  opened: number;
}

export interface EngagementInsights {
  days: number;
  /** The first day `active` was counted; null: not yet. */
  trackedSince: string | null;
  /** False: staff, test accounts, the store reviewers' demo Hoods and the Hood Team are left out. */
  everyone: boolean;
  leftOut: { staff: number; test: number; demo: number };
  active: { today: number; yesterday: number; last7: number; previous7: number; last30: number };
  daily: EngagementDay[];
  /** The Hood Team's posts in the period, and what neighbours made of them. */
  team: { posts: number; answered: number; comments: number; reactions: number };
  retention: RetentionCohort[];
  /** Successful address checks in the period, by how the point was found ("unknown": from older app versions). */
  verifiedBy: Record<VerificationSource | "unknown", number>;
  push: PushFigures & { byType: (PushFigures & { type: string })[] };
  email: {
    /** Members who said yes to news by email, and everyone with a confirmed address who could. */
    subscribed: number;
    couldSubscribe: number;
    sent: number;
    delivered: number;
    bounced: number;
    complained: number;
  };
}

class EngagementQuery {
  /** Days back, today included (default 30, at most 90). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(7) @Max(90) days?: number;
  /** "true": count staff, test accounts and demo Hoods too. */
  @IsOptional() @IsIn(["true", "false"]) everyone?: string;
}

class TestAccountDto {
  @IsBoolean() on!: boolean;
}

/** Are neighbours coming back, and is it them or us posting? (Admin → Insights → Engagement.) */
@Injectable()
export class EngagementInsightsService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly audit: AuditService,
    private readonly audience: AudienceService,
  ) {}

  private col(name: string) {
    return this.connection.collection(name);
  }

  async report(days = 30, everyone = false, now = new Date()): Promise<EngagementInsights> {
    const today = lagosDay(now);
    const since = addDays(today, -(days - 1));
    const sinceAt = new Date(`${since}T00:00:00+01:00`);
    const list = Array.from({ length: days }, (_, i) => addDays(since, i));

    const demoHoods = (await this.col("neighborhoods").find({ reviewDemo: true }).project<{ _id: unknown }>({ _id: 1 }).toArray()).map((h) => String(h._id));
    const set = async (filter: Record<string, unknown>) => (await this.col("users").find(filter).project<{ uid: string }>({ uid: 1, _id: 0 }).toArray()).map((u) => u.uid);
    const [staff, test, demo] = await Promise.all([set({ role: { $in: ["moderator", "admin", "owner"] } }), set({ testAccount: true }), set({ neighborhoodId: { $in: demoHoods } })]);
    // The Hood Team is never a neighbour, whatever is being looked at.
    const left = [HOOD_TEAM_UID, ...(everyone ? [] : new Set([...staff, ...test, ...demo]))];
    const hoodFilter = everyone ? {} : { neighborhoodId: { $nin: demoHoods } };
    const dayOf = { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TZ } };

    const activeBetween = async (from: string, to: string) => (await this.col("daily_activity").distinct("uid", { day: { $gte: from, $lte: to }, uid: { $nin: left } })).length;
    const cohortFrom = addDays(today, -7 * (COHORT_WEEKS + 1));
    const [first, perDay, platforms, part, posts, comments, teamPosts, joined, last7, previous7, last30, verified, push, pushByType, email, subscribed, couldSubscribe] = await Promise.all([
      this.col("daily_activity").find({}).sort({ day: 1 }).limit(1).project<{ day: string }>({ day: 1 }).toArray(),
      this.col("daily_activity").aggregate<{ _id: string; n: number }>([{ $match: { day: { $gte: since }, uid: { $nin: left } } }, { $group: { _id: "$day", n: { $sum: 1 } } }]).toArray(),
      this.col("daily_activity")
        .aggregate<{ _id: { day: string; platform: ClientPlatform }; n: number }>([{ $match: { day: { $gte: since }, uid: { $nin: left } } }, { $unwind: "$platforms" }, { $group: { _id: { day: "$day", platform: "$platforms" }, n: { $sum: 1 } } }])
        .toArray(),
      Promise.all(
        TAKING_PART.map((s) =>
          this.col(s.collection)
            .aggregate<{ _id: { day: string; uid: string } }>([{ $match: { createdAt: { $gte: sinceAt }, [s.uid]: { $nin: left } } }, { $group: { _id: { day: dayOf, uid: `$${s.uid}` } } }])
            .toArray(),
        ),
      ),
      this.col("posts")
        .aggregate<{ _id: { day: string; team: boolean }; n: number }>([
          { $match: { createdAt: { $gte: sinceAt }, isActive: true, removedAt: null, authorUid: { $nin: left.filter((u) => u !== HOOD_TEAM_UID) }, ...hoodFilter } },
          { $group: { _id: { day: dayOf, team: { $eq: ["$authorUid", HOOD_TEAM_UID] } }, n: { $sum: 1 } } },
        ])
        .toArray(),
      this.col("comments")
        .aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: sinceAt }, deletedAt: null, removedAt: null, authorUid: { $nin: left } } }, { $group: { _id: dayOf, n: { $sum: 1 } } }])
        .toArray(),
      // Kept up to date on each post, so no second pass over every comment and reaction.
      this.col("posts")
        .aggregate<{ posts: number; answered: number; comments: number; reactions: number }>([
          { $match: { authorUid: HOOD_TEAM_UID, createdAt: { $gte: sinceAt }, isActive: true, removedAt: null, ...hoodFilter } },
          { $project: { comments: { $ifNull: ["$commentCount", 0] }, reactions: { $sum: { $map: { input: { $objectToArray: { $ifNull: ["$reactionCounts", {}] } }, in: "$$this.v" } } } } },
          { $group: { _id: null, posts: { $sum: 1 }, answered: { $sum: { $cond: [{ $gt: ["$comments", 0] }, 1, 0] } }, comments: { $sum: "$comments" }, reactions: { $sum: "$reactions" } } },
        ])
        .toArray(),
      this.col("users")
        .find({ createdAt: { $gte: new Date(`${cohortFrom}T00:00:00+01:00`) }, uid: { $nin: left }, purgedAt: null, provider: { $ne: "system" } })
        .project<{ uid: string; createdAt: Date }>({ uid: 1, createdAt: 1 })
        .toArray(),
      activeBetween(addDays(today, -6), today),
      activeBetween(addDays(today, -13), addDays(today, -7)),
      activeBetween(addDays(today, -29), today),
      this.col("users")
        .aggregate<{ _id: string | null; n: number }>([
          { $match: { uid: { $nin: left } } },
          { $unwind: "$verificationAttempts" },
          { $match: { "verificationAttempts.result": "matched", "verificationAttempts.at": { $gte: sinceAt } } },
          { $group: { _id: "$verificationAttempts.source", n: { $sum: 1 } } },
        ])
        .toArray(),
      this.pushFigures({ day: { $gte: since } }, null),
      this.pushFigures({ day: { $gte: since } }, { $ifNull: [{ $arrayElemAt: [{ $split: ["$ref", ":"] }, 0] }, "$kind", "$type"] }),
      this.col("communications")
        .aggregate<{ _id: string; n: number }>([{ $match: { type: "broadcast", createdAt: { $gte: sinceAt } } }, { $group: { _id: "$status", n: { $sum: 1 } } }])
        .toArray(),
      this.col("users").countDocuments({ "newsEmails.on": true, deactivatedAt: null, purgedAt: null }),
      this.col("users").countDocuments({ emailVerifiedAt: { $ne: null }, deactivatedAt: null, purgedAt: null, provider: { $ne: "system" } }),
    ]);

    const trackedSince = first[0]?.day ?? null;
    const activeBy = new Map(perDay.map((r) => [r._id, r.n]));
    const platformBy = new Map(platforms.map((r) => [`${r._id.day}|${r._id.platform}`, r.n]));
    const partBy = new Map<string, Set<string>>();
    for (const { _id } of part.flat()) partBy.set(_id.day, (partBy.get(_id.day) ?? new Set()).add(_id.uid));
    const postBy = new Map(posts.map((r) => [`${r._id.day}|${r._id.team}`, r.n]));
    const commentBy = new Map(comments.map((r) => [r._id, r.n]));

    const people = joined.map((u) => ({ uid: u.uid, day: lagosDay(u.createdAt) }));
    const visits = new Map<string, string[]>();
    for (const v of await this.col("daily_activity").find({ day: { $gte: cohortFrom }, uid: { $in: people.map((p) => p.uid) } }).project<{ uid: string; day: string }>({ uid: 1, day: 1 }).toArray())
      visits.set(v.uid, [...(visits.get(v.uid) ?? []), v.day]);

    const sources = Object.fromEntries([...VERIFICATION_SOURCES, "unknown"].map((s) => [s, 0])) as EngagementInsights["verifiedBy"];
    for (const v of verified) sources[(v._id as VerificationSource) ?? "unknown"] = (sources[(v._id as VerificationSource) ?? "unknown"] ?? 0) + v.n;
    const mail = new Map(email.map((e) => [e._id, e.n]));
    const mailOf = (...statuses: string[]) => statuses.reduce((n, s) => n + (mail.get(s) ?? 0), 0);

    return {
      days,
      trackedSince,
      everyone,
      leftOut: { staff: staff.length, test: test.length, demo: demo.length },
      active: { today: activeBy.get(today) ?? 0, yesterday: activeBy.get(addDays(today, -1)) ?? 0, last7, previous7, last30 },
      daily: list.map((day) => {
        const counted = trackedSince !== null && day >= trackedSince;
        return {
          day,
          active: counted ? (activeBy.get(day) ?? 0) : null,
          platforms: counted ? (Object.fromEntries(CLIENT_PLATFORMS.map((p) => [p, platformBy.get(`${day}|${p}`) ?? 0])) as Record<ClientPlatform, number>) : null,
          tookPart: partBy.get(day)?.size ?? 0,
          neighbourPosts: postBy.get(`${day}|false`) ?? 0,
          teamPosts: postBy.get(`${day}|true`) ?? 0,
          comments: commentBy.get(day) ?? 0,
        };
      }),
      team: { posts: teamPosts[0]?.posts ?? 0, answered: teamPosts[0]?.answered ?? 0, comments: teamPosts[0]?.comments ?? 0, reactions: teamPosts[0]?.reactions ?? 0 },
      retention: retention(people, visits, { today, trackedSince, weeks: FOLLOWED_WEEKS }).slice(-COHORT_WEEKS),
      verifiedBy: sources,
      push: { ...(push[0] ?? { devices: 0, accepted: 0, handedOver: 0, opened: 0 }), byType: pushByType.map(({ _id, ...p }) => ({ type: String(_id), ...p })) },
      email: {
        subscribed,
        couldSubscribe,
        sent: mailOf("sent", "delivered", "delivery_delayed", "bounced", "complained", "suppressed"),
        delivered: mailOf("delivered"),
        bounced: mailOf("bounced", "suppressed"),
        complained: mailOf("complained"),
      },
    };
  }

  private async pushFigures(match: Record<string, unknown>, by: unknown): Promise<(PushFigures & { _id: unknown })[]> {
    const rows = await this.col("push_sends")
      .aggregate<PushFigures & { _id: unknown }>([
        { $match: match },
        { $group: { _id: by, devices: { $sum: "$devices" }, accepted: { $sum: "$accepted" }, handedOver: { $sum: "$handedOver" }, opened: { $sum: "$opened" } } },
        { $sort: { devices: -1 } },
      ])
      .toArray();
    return by === null ? rows.map(({ _id, ...r }) => { void _id; return r as PushFigures & { _id: unknown }; }) : rows;
  }

  /** Our own and testers' accounts: real sign-ins that would otherwise pass for neighbours in the figures. */
  async setTestAccount(actor: Viewer, uid: string, on: boolean): Promise<{ uid: string; testAccount: boolean }> {
    const user = await this.col("users").findOneAndUpdate({ uid }, on ? { $set: { testAccount: true } } : { $unset: { testAccount: "" } }, { projection: { displayName: 1 } });
    if (!user) throw new NotFoundException("Neighbour not found.");
    await this.audit.record(actor, on ? "test_account_on" : "test_account_off", { type: "user", id: uid, label: (user.displayName as string | undefined) ?? "Neighbour" });
    this.audience.invalidate();
    return { uid, testAccount: on };
  }
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("admin.access")
@Controller("admin/insights")
export class EngagementInsightsController {
  constructor(private readonly insights: EngagementInsightsService) {}

  @Get("engagement")
  @ApiOperation({ summary: "Active people per day and platform, who comes back, neighbour and Hood Team posts, push and news-email figures (?days, default 30; ?everyone=true counts staff, test accounts and demo Hoods)" })
  get(@Query() q: EngagementQuery): Promise<EngagementInsights> {
    return this.insights.report(q.days ?? 30, q.everyone === "true");
  }

  @Put("test-accounts/:uid")
  @Can("settings.manage")
  @ApiOperation({ summary: "Leave an account out of the figures (a tester's or our own), or count it again" })
  @ApiNotFound("Neighbour")
  setTest(@CurrentViewer() viewer: Viewer, @Param("uid") uid: string, @Body() body: TestAccountDto) {
    return this.insights.setTestAccount(viewer, uid, body.on);
  }
}

@Module({ controllers: [EngagementInsightsController], providers: [EngagementInsightsService] })
export class EngagementInsightsModule {}
