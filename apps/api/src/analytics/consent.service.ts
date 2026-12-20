import { Injectable, type OnModuleInit } from "@nestjs/common";
import { InjectModel, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { platformOf } from "../activity/activity-rules";
import type { Viewer } from "../shared/auth/viewer";
import { AccountLifecycle } from "../users/account-lifecycle";
import { AudienceService } from "./audience.service";

export type UsageChoice = "granted" | "denied";

/**
 * Every "Help improve myHoodora" answer (contract §59; NDPA: records of consent): who, yes or no, on which
 * platform, under which analytics policy, and where they answered. A repeat of the same answer isn't logged.
 */
@Schema({ collection: "analytics_consents", versionKey: false })
export class AnalyticsConsent {
  @Prop({ required: true }) uid!: string;
  @Prop({ required: true, enum: ["granted", "denied"] }) choice!: UsageChoice;
  @Prop({ required: true, enum: ["web", "android", "ios"] }) platform!: "web" | "android" | "ios";
  @Prop({ required: true }) policy!: string;
  /** Where: the feed card, Settings, or "sync" (an answer made before signing in on that browser or phone). */
  @Prop({ required: true, enum: ["card", "settings", "sync"] }) via!: "card" | "settings" | "sync";
  @Prop({ required: true }) at!: Date;
}
export const AnalyticsConsentSchema = SchemaFactory.createForClass(AnalyticsConsent);
AnalyticsConsentSchema.index({ uid: 1, platform: 1, at: -1 });
AnalyticsConsentSchema.index({ at: -1 });

export interface ConsentSummary {
  /** People by their latest answer on any platform. */
  people: { granted: number; denied: number };
  byPlatform: { platform: string; granted: number; denied: number }[];
  /** Answers per day over the last 30 days. */
  recent: { day: string; granted: number; denied: number }[];
}

@Injectable()
export class ConsentService implements OnModuleInit {
  constructor(
    @InjectModel(AnalyticsConsent.name) private readonly consents: Model<AnalyticsConsent>,
    private readonly audience: AudienceService,
    private readonly accounts: AccountLifecycle,
  ) {}

  onModuleInit() {
    this.accounts.register({
      name: "analytics-consent",
      purge: async (uid, dryRun) => ({ analyticsConsents: dryRun ? await this.consents.countDocuments({ uid }).exec() : (await this.consents.deleteMany({ uid }).exec()).deletedCount }),
    });
  }

  /** Logs an answer, unless it's the same as the last one from that platform under the same policy. */
  async record(viewer: Pick<Viewer, "uid">, input: { choice: UsageChoice; policy: string; via: "card" | "settings" | "sync"; at?: Date }, userAgent: string | undefined): Promise<{ logged: boolean }> {
    const platform = platformOf(userAgent);
    const last = await this.consents.findOne({ uid: viewer.uid, platform }).sort({ at: -1 }).lean().exec();
    if (last && last.choice === input.choice && last.policy === input.policy) return { logged: false };
    await this.consents.create({ uid: viewer.uid, choice: input.choice, platform, policy: input.policy, via: input.via, at: input.at ?? new Date() });
    return { logged: true };
  }

  async summary(everyone: boolean, now = new Date()): Promise<ConsentSummary & { audience: { everyone: boolean; left: { staff: number; test: number; demo: number } } }> {
    const a = await this.audience.get(everyone);
    const notUs = { uid: { $nin: a.uids } };
    const since = new Date(now.getTime() - 30 * 86_400_000);
    const [latest, platforms, recent] = await Promise.all([
      this.consents.aggregate<{ _id: UsageChoice; n: number }>([{ $match: notUs }, { $sort: { at: -1 } }, { $group: { _id: "$uid", choice: { $first: "$choice" } } }, { $group: { _id: "$choice", n: { $sum: 1 } } }]).exec(),
      this.consents
        .aggregate<{ _id: { p: string; c: UsageChoice }; n: number }>([
          { $match: notUs },
          { $sort: { at: -1 } },
          { $group: { _id: { uid: "$uid", p: "$platform" }, choice: { $first: "$choice" } } },
          { $group: { _id: { p: "$_id.p", c: "$choice" }, n: { $sum: 1 } } },
        ])
        .exec(),
      this.consents
        .aggregate<{ _id: { d: string; c: UsageChoice }; n: number }>([
          { $match: { ...notUs, at: { $gte: since } } },
          { $group: { _id: { d: { $dateToString: { format: "%Y-%m-%d", date: "$at", timezone: "Africa/Lagos" } }, c: "$choice" }, n: { $sum: 1 } } },
        ])
        .exec(),
    ]);
    const count = (rows: { _id: UsageChoice; n: number }[], c: UsageChoice) => rows.find((r) => r._id === c)?.n ?? 0;
    const byPlatform = new Map<string, { platform: string; granted: number; denied: number }>();
    for (const r of platforms) {
      const row = byPlatform.get(r._id.p) ?? { platform: r._id.p, granted: 0, denied: 0 };
      row[r._id.c] += r.n;
      byPlatform.set(r._id.p, row);
    }
    const days = new Map<string, { day: string; granted: number; denied: number }>();
    for (const r of recent) {
      const row = days.get(r._id.d) ?? { day: r._id.d, granted: 0, denied: 0 };
      row[r._id.c] += r.n;
      days.set(r._id.d, row);
    }
    return {
      audience: { everyone: a.everyone, left: a.left },
      people: { granted: count(latest, "granted"), denied: count(latest, "denied") },
      byPlatform: [...byPlatform.values()].sort((x, y) => x.platform.localeCompare(y.platform)),
      recent: [...days.values()].sort((x, y) => x.day.localeCompare(y.day)),
    };
  }

  /** People whose latest answer is `choice`, newest first, with their name and Hood. Owner and admins (controller). */
  async people(choice: UsageChoice, page: number, pageSize: number, everyone: boolean) {
    const a = await this.audience.get(everyone);
    const [result] = await this.consents
      .aggregate<{ items: { _id: string; at: Date; platform: string; via: string; user: { displayName?: string; neighborhoodId?: string }[] }[]; total: { n: number }[] }>([
        { $match: { uid: { $nin: a.uids } } },
        { $sort: { at: -1 } },
        { $group: { _id: "$uid", choice: { $first: "$choice" }, at: { $first: "$at" }, platform: { $first: "$platform" }, via: { $first: "$via" } } },
        { $match: { choice } },
        { $sort: { at: -1 } },
        {
          $facet: {
            items: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }, { $lookup: { from: "users", localField: "_id", foreignField: "uid", as: "user", pipeline: [{ $project: { displayName: 1, neighborhoodId: 1 } }] } }],
            total: [{ $count: "n" }],
          },
        },
      ])
      .exec();
    return {
      choice,
      total: result?.total[0]?.n ?? 0,
      page,
      pageSize,
      items: (result?.items ?? []).map((r) => ({ uid: r._id, displayName: r.user[0]?.displayName ?? "Neighbour", at: r.at.toISOString(), platform: r.platform, via: r.via })),
    };
  }
}
