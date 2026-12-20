import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Model, Types, type Connection } from "mongoose";
import { AuditService } from "../audit/audit.service";
import { addDays, lagosDay } from "../engagement/domain/streak";
import type { Viewer } from "../shared/auth/viewer";
import { AudienceService } from "./audience.service";
import type { AnalyticsEventName } from "./domain/events";

/**
 * Groups of people by traits, for Admin → Analytics (contract §59): "joined in December", "Lekki on
 * Android", "posted in the last 14 days", "said no". Every figure can be narrowed to one. A group is
 * worked out fresh from its rules (cached a minute), so it follows people as they change.
 */
export interface CohortRules {
  /** Joined on or after / before (Lagos days, YYYY-MM-DD). */
  joinedFrom?: string;
  joinedTo?: string;
  hoodIds?: string[];
  verified?: boolean;
  /** Opened myHoodora on one of these in the last 30 days. */
  platforms?: ("web" | "android" | "ios")[];
  /** Did this at least `min` times in the last `days` days ("active" = opened myHoodora). */
  did?: { event: AnalyticsEventName; days: number; min?: number };
  /** Didn't do this in the last `days` days. */
  didNot?: { event: AnalyticsEventName; days: number };
  /** Their latest "Help improve myHoodora" answer. */
  answer?: "granted" | "denied";
}

@Schema({ collection: "analytics_cohorts", versionKey: false, timestamps: true })
export class AnalyticsCohort {
  @Prop({ required: true, trim: true, maxlength: 60 }) name!: string;
  @Prop({ type: Object, required: true }) rules!: CohortRules;
  @Prop({ required: true }) createdBy!: string;
  createdAt?: Date;
}
export const AnalyticsCohortSchema = SchemaFactory.createForClass(AnalyticsCohort);

const CACHE_MS = 60_000;
/** A group bigger than this is cut (sorted by uid) so a query never carries an unbounded list. */
export const COHORT_MAX = 100_000;

@Injectable()
export class CohortsService {
  private cache = new Map<string, { at: number; value: { id: string; name: string; uids: string[] } }>();

  constructor(
    @InjectModel(AnalyticsCohort.name) private readonly cohorts: Model<AnalyticsCohort>,
    @InjectConnection() private readonly connection: Connection,
    private readonly audit: AuditService,
    private readonly audience: AudienceService,
  ) {}

  private col(name: string) {
    return this.connection.collection(name);
  }

  async list() {
    const rows = await this.cohorts.find().sort({ createdAt: -1 }).lean().exec();
    return rows.map((r) => ({ id: String(r._id), name: r.name, rules: r.rules, createdAt: r.createdAt?.toISOString() ?? null }));
  }

  async create(actor: Viewer, name: string, rules: CohortRules) {
    const doc = await this.cohorts.create({ name, rules, createdBy: actor.uid });
    await this.audit.record(actor, "analytics_cohort_created", { type: "cohort", id: String(doc._id), label: name });
    return { id: String(doc._id), name, rules, size: await this.size(rules) };
  }

  async remove(actor: Viewer, id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("No such group.");
    const doc = await this.cohorts.findByIdAndDelete(id).lean().exec();
    if (!doc) throw new NotFoundException("No such group.");
    this.cache.delete(id);
    await this.audit.record(actor, "analytics_cohort_deleted", { type: "cohort", id, label: doc.name });
  }

  async preview(rules: CohortRules) {
    return { size: await this.size(rules) };
  }

  /** How many neighbours match: staff, test accounts and demo Hoods aren't counted, as in every figure. */
  private async size(rules: CohortRules) {
    const [uids, a] = await Promise.all([this.resolve(rules), this.audience.get(false)]);
    const left = new Set(a.uids);
    return uids.filter((u) => !left.has(u)).length;
  }

  /** The group's people now (cached a minute). */
  async members(id: string): Promise<{ id: string; name: string; uids: string[] }> {
    const hit = this.cache.get(id);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("No such group.");
    const doc = await this.cohorts.findById(id).lean().exec();
    if (!doc) throw new NotFoundException("No such group.");
    const value = { id, name: doc.name, uids: await this.resolve(doc.rules) };
    this.cache.set(id, { at: Date.now(), value });
    return value;
  }

  /** Open Hoods to pick from (name order). */
  async hoods() {
    const rows = await this.col("neighborhoods")
      .find({ $or: [{ status: "active" }, { status: { $exists: false }, isActive: { $ne: false } }] })
      .project<{ _id: Types.ObjectId; name: string; city?: string }>({ name: 1, city: 1 })
      .sort({ name: 1 })
      .limit(1000)
      .toArray();
    return rows.map((h) => ({ id: String(h._id), name: h.name, city: h.city ?? null }));
  }

  async resolve(rules: CohortRules, now = new Date()): Promise<string[]> {
    const today = lagosDay(now);
    const from = (days: number) => addDays(today, -(days - 1));
    const people: Record<string, unknown> = { purgedAt: null, provider: { $ne: "system" } };
    if (rules.joinedFrom || rules.joinedTo)
      people.createdAt = { ...(rules.joinedFrom && { $gte: new Date(`${rules.joinedFrom}T00:00:00+01:00`) }), ...(rules.joinedTo && { $lt: new Date(`${addDays(rules.joinedTo, 1)}T00:00:00+01:00`) }) };
    if (rules.hoodIds?.length) people.neighborhoodId = { $in: rules.hoodIds };
    if (rules.verified !== undefined) people.verificationStatus = rules.verified ? "verified" : { $ne: "verified" };
    let uids = new Set((await this.col("users").find(people).project<{ uid: string }>({ uid: 1, _id: 0 }).toArray()).map((u) => u.uid));

    const keep = (list: string[]) => {
      const set = new Set(list);
      uids = new Set([...uids].filter((u) => set.has(u)));
    };
    const did = async (event: AnalyticsEventName, days: number, min = 1): Promise<string[]> => {
      const since = from(days);
      const [col, match] =
        event === "active" ? ["daily_activity", { day: { $gte: since } }] : event === "signed_up" || event === "verified" ? ["users", { [event === "signed_up" ? "createdAt" : "verifiedAt"]: { $gte: new Date(`${since}T00:00:00+01:00`) } }] : ["analytics_events", { name: event, day: { $gte: since } }];
      const rows = await this.col(col as string)
        .aggregate<{ _id: string }>([{ $match: match }, { $group: { _id: "$uid", n: { $sum: 1 } } }, { $match: { n: { $gte: min } } }])
        .toArray();
      return rows.map((r) => r._id);
    };
    if (rules.platforms?.length) keep(await this.col("daily_activity").distinct("uid", { day: { $gte: from(30) }, platforms: { $in: rules.platforms } }));
    if (rules.did) keep(await did(rules.did.event, rules.did.days, rules.did.min ?? 1));
    if (rules.didNot) {
      const not = new Set(await did(rules.didNot.event, rules.didNot.days));
      uids = new Set([...uids].filter((u) => !not.has(u)));
    }
    if (rules.answer) {
      const rows = await this.col("analytics_consents")
        .aggregate<{ _id: string; choice: string }>([{ $sort: { at: -1 } }, { $group: { _id: "$uid", choice: { $first: "$choice" } } }, { $match: { choice: rules.answer } }])
        .toArray();
      keep(rows.map((r) => r._id));
    }
    return [...uids].sort().slice(0, COHORT_MAX);
  }
}
