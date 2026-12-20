import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, type OnApplicationBootstrap, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectConnection, InjectModel, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Connection, Model, type QueryFilter } from "mongoose";
import { AuditService } from "../audit/audit.service";
import { Neighborhood, NeighborhoodDocument } from "../hoods/schemas/hood.schema";
import { JobsService } from "../jobs/jobs.service";
import { MAY_EMAIL_NEWS, NewsEmailsService } from "../news-emails/news-emails.service";
import { addDays, lagosDay } from "../engagement/domain/streak";
import { NotificationsService } from "../notifications/notifications.service";
import type { Viewer } from "../shared/auth/viewer";
import { User, UserDocument } from "../users/schemas/user.schema";
import { BROADCAST_CHANNELS, type BroadcastChannel } from "./broadcast-rules";

export type Audience = { type: "all" } | { type: "hood"; hoodIds: string[] } | { type: "user"; uids: string[] } | { type: "unverified" };
export type BroadcastStatus = "sending" | "sent" | "failed";

/** Notifications written per database round trip. */
const BATCH_SIZE = 1_000;
/** The same message to the same audience from the same person within this window is a double-click, not a second broadcast. */
const DUPLICATE_WINDOW_MS = 5 * 60_000;
/** A broadcast still "sending" after this long was interrupted (deploy, crash) and is picked up again at startup. */
const STALLED_AFTER_MS = 2 * 60_000;
/**
 * Emails go out a few at a time, each group its own job, with a pause between emails: the provider allows
 * a couple a second, and a long job would hold up urgent alerts waiting in the same queue.
 */
const EMAILS_PER_JOB = 20;
const EMAIL_PAUSE_MS = process.env.NODE_ENV === "test" ? 0 : 550;
const EMAIL_JOB = "broadcast.email";
/** When the day's news emails are used up, the rest go out from this hour the next day (Lagos). */
const RESUME_HOUR = 9;

@Schema({ timestamps: { createdAt: "sentAt", updatedAt: false }, collection: "broadcasts" })
export class Broadcast {
  @Prop({ required: true, maxlength: 60 }) title!: string;
  /** Line breaks kept: the apps show it as written (open in full from the notifications list). */
  @Prop({ required: true, maxlength: 1000 }) body!: string;
  @Prop({ type: Object, required: true }) audience!: Audience;
  @Prop({ required: true }) audienceLabel!: string;
  /** How many people it was addressed to when it was sent. */
  @Prop({ required: true }) reach!: number;
  @Prop({ required: true }) sentBy!: string;
  @Prop({ required: true }) sentByUid!: string;
  /** Rows written before this field existed were delivered inside the request: "sent". */
  @Prop({ enum: ["sending", "sent", "failed"], default: "sent" }) status!: BroadcastStatus;
  /** Notifications written so far. */
  @Prop({ default: 0 }) delivered!: number;
  @Prop({ type: Date }) completedAt?: Date;
  /** Broadcasts from before there was a choice went to the app. */
  @Prop({ type: [String], enum: BROADCAST_CHANNELS, default: ["app"] }) channels!: BroadcastChannel[];
  /** Where tapping it goes. */
  @Prop({ default: "/notifications" }) href!: string;
  /** A picture on the push, where the phone shows one (Android). */
  @Prop() image?: string;
  /** People who had said yes to news by email when it was sent. */
  @Prop() emailReach?: number;
  @Prop({ enum: ["sending", "sent"] }) emailStatus?: "sending" | "sent";
  /** Counts each time staff send to the rest, so its jobs aren't taken for the first run's. */
  @Prop({ default: 0 }) emailRun!: number;
  sentAt?: Date;
}
export const BroadcastSchema = SchemaFactory.createForClass(Broadcast);
BroadcastSchema.index({ status: 1, sentAt: 1 });

/**
 * Platform announcements to neighbours' notifications (contract §13.8).
 *
 * The request only records the broadcast and answers; delivery runs afterwards in batches, so a
 * message to every neighbour doesn't hold a request open (or time out). No queue: each notification
 * carries a unique key per broadcast and person, so delivery can simply be run again after a
 * restart and nobody is notified twice.
 */
@Injectable()
export class BroadcastsService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(BroadcastsService.name);

  constructor(
    @InjectModel(Broadcast.name) private readonly broadcasts: Model<Broadcast>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Neighborhood.name) private readonly hoods: Model<NeighborhoodDocument>,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly news: NewsEmailsService,
    private readonly jobs: JobsService,
    @InjectConnection() private readonly connection: Connection,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    this.jobs.register(EMAIL_JOB, (p) => this.emailSome(String(p.id), Number(p.run), String(p.after ?? "")));
  }

  /** Finish anything a restart interrupted. */
  onApplicationBootstrap() {
    void this.resumeStalled().catch((err) => this.logger.error("Couldn't resume interrupted broadcasts", err instanceof Error ? err.stack : String(err)));
  }

  private recipientFilter(a: Audience): QueryFilter<User> {
    const base: QueryFilter<User> = { deactivatedAt: null, accountStatus: { $ne: "suspended" as const } };
    if (a.type === "all") return { ...base, verificationStatus: "verified" as const };
    // Signed up but never got into a Hood: a nudge to finish.
    if (a.type === "unverified") return { ...base, verificationStatus: "unverified" as const, accountKind: { $ne: "team" as const } };
    if (a.type === "hood") return { ...base, neighborhoodId: { $in: a.hoodIds } };
    return { ...base, uid: { $in: a.uids } };
  }

  estimate(a: Audience): Promise<number> {
    return this.users.countDocuments(this.recipientFilter(a)).exec();
  }

  /**
   * Of an audience, who may be emailed. "Everyone" means every subscriber here, verified or not: they
   * asked for news from myHoodora, not from a Hood.
   */
  private emailFilter(a: Audience): QueryFilter<User> {
    const who = a.type === "all" ? {} : this.recipientFilter(a);
    return { $and: [who, MAY_EMAIL_NEWS] };
  }

  estimateEmails(a: Audience): Promise<number> {
    return this.users.countDocuments(this.emailFilter(a)).exec();
  }

  sendTest(actor: Viewer, input: { title: string; body: string; href?: string }): Promise<void> {
    return this.news.sendTest(actor, input);
  }

  /** How each broadcast did: read in the app, pushes tapped, emails delivered. One query per figure, whatever the number of broadcasts. */
  private async results(ids: string[]) {
    const col = (name: string) => this.connection.collection(name);
    const idOf = (field: string) => ({ $arrayElemAt: [{ $split: [field, ":"] }, 1] });
    const ranges = (field: string) => ({ $or: ids.map((id) => ({ [field]: { $gte: `broadcast:${id}:`, $lt: `broadcast:${id};` } })) });
    if (!ids.length) return { read: new Map<string, number>(), push: new Map<string, { devices: number; handedOver: number; opened: number }>(), email: new Map<string, Record<string, number>>() };
    const [read, push, email] = await Promise.all([
      col("notifications").aggregate<{ _id: string; n: number }>([{ $match: { dedupeKey: { $type: "string" }, ...ranges("dedupeKey"), readAt: { $ne: null } } }, { $group: { _id: idOf("$dedupeKey"), n: { $sum: 1 } } }]).toArray(),
      col("push_sends")
        .aggregate<{ _id: string; devices: number; handedOver: number; opened: number }>([
          { $match: { ref: { $in: ids.map((id) => `broadcast:${id}`) } } },
          { $group: { _id: idOf("$ref"), devices: { $sum: "$devices" }, handedOver: { $sum: "$handedOver" }, opened: { $sum: "$opened" } } },
        ])
        .toArray(),
      col("communications").aggregate<{ _id: { id: string; status: string }; n: number }>([{ $match: ranges("idempotencyKey") }, { $group: { _id: { id: idOf("$idempotencyKey"), status: "$status" }, n: { $sum: 1 } } }]).toArray(),
    ]);
    const emailBy = new Map<string, Record<string, number>>();
    for (const e of email) emailBy.set(e._id.id, { ...emailBy.get(e._id.id), [e._id.status]: e.n });
    return { read: new Map(read.map((r) => [r._id, r.n])), push: new Map(push.map(({ _id, ...p }) => [_id, p])), email: emailBy };
  }

  async list() {
    const rows = await this.broadcasts.find().sort({ sentAt: -1 }).limit(100).lean<(Broadcast & { _id: unknown })[]>().exec();
    const results = await this.results(rows.map((b) => String(b._id)));
    return rows.map((b) => ({
      id: String(b._id),
      ...this.resultOf(b, results),
      title: b.title,
      body: b.body,
      audience: b.audience,
      audienceLabel: b.audienceLabel,
      reach: b.reach,
      sentAt: b.sentAt?.toISOString(),
      sentBy: b.sentBy,
      status: b.status ?? "sent",
      delivered: b.status ? b.delivered : b.reach,
    }));
  }

  private resultOf(b: Broadcast & { _id: unknown }, r: Awaited<ReturnType<BroadcastsService["results"]>>) {
    const id = String(b._id);
    const channels = b.channels?.length ? b.channels : (["app"] as BroadcastChannel[]);
    const mail = r.email.get(id) ?? {};
    const failed = mail.failed ?? 0;
    return {
      channels,
      href: b.href ?? "/notifications",
      /** Opened in the app's or website's list (rows are kept 90 days). */
      read: r.read.get(id) ?? 0,
      push: r.push.get(id) ?? { devices: 0, handedOver: 0, opened: 0 },
      email: channels.includes("email")
        ? {
            status: b.emailStatus ?? "sending",
            reach: b.emailReach ?? 0,
            sent: Object.values(mail).reduce((n, v) => n + v, 0) - failed - (mail.queued ?? 0),
            delivered: mail.delivered ?? 0,
            bounced: (mail.bounced ?? 0) + (mail.suppressed ?? 0),
            complained: mail.complained ?? 0,
            failed,
          }
        : null,
    };
  }

  /** "Ada Obi", "Ada Obi, Tunde Bello" … "Ada Obi, Tunde Bello, Kemi Ade and 4 more". */
  private async peopleLabel(uids: string[]): Promise<string> {
    const shown = 3;
    const names = (await this.users.find({ uid: { $in: uids.slice(0, shown) } }).select({ displayName: 1 }).lean<Pick<User, "displayName">[]>().exec()).map(
      (u) => u.displayName ?? "Neighbour",
    );
    const more = uids.length - names.length;
    return more > 0 ? `${names.join(", ")} and ${more} more` : names.join(", ");
  }

  async send(actor: Viewer, input: { title: string; body: string; audience: Audience; channels?: BroadcastChannel[]; href?: string; image?: string }) {
    const channels = input.channels?.length ? input.channels : (["app"] as BroadcastChannel[]);
    if ((input.audience.type === "all" || input.audience.type === "unverified") && actor.role === "moderator") throw new ForbiddenException("Only admins can message everyone.");
    const ids = input.audience.type === "hood" ? input.audience.hoodIds : input.audience.type === "user" ? input.audience.uids : [input.audience.type];
    if (!ids.length) throw new BadRequestException("Choose who should receive this.");

    const repeat = await this.broadcasts
      .findOne({ sentByUid: actor.uid, title: input.title, body: input.body, audience: input.audience, channels, sentAt: { $gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) } })
      .select({ _id: 1 })
      .lean()
      .exec();
    if (repeat) throw new ConflictException("You sent this exact message a moment ago. It's already on its way.");

    const reach = await this.estimate(input.audience);
    const label =
      input.audience.type === "all"
        ? "Everyone"
        : input.audience.type === "unverified"
          ? "Not verified yet"
        : input.audience.type === "hood"
          ? (await this.hoods.find({ _id: { $in: input.audience.hoodIds } }).select({ name: 1 }).lean<{ name: string }[]>().exec()).map((h) => h.name).join(", ")
          : await this.peopleLabel(input.audience.uids);
    const emailReach = channels.includes("email") ? await this.estimateEmails(input.audience) : undefined;
    // Better said now than discovered later in the figures.
    if (emailReach === 0 && !channels.includes("app")) throw new BadRequestException("Nobody in this audience has said yes to news by email yet.");
    const doc = await this.broadcasts.create({ ...input, channels, href: input.href ?? "/notifications", ...(emailReach !== undefined && { emailReach, emailStatus: "sending" as const }), audienceLabel: label, reach, sentBy: actor.displayName ?? "Staff", sentByUid: actor.uid, status: "sending", delivered: 0 });
    await this.audit.record(actor, "broadcast_send", { type: "broadcast", id: String(doc._id), label: input.title }, { reason: label });

    // Deliver after answering. Errors are recorded on the broadcast, never thrown into the void.
    void this.deliver(String(doc._id));
    return { id: String(doc._id), estimatedReach: reach, status: "sending" as BroadcastStatus };
  }

  /**
   * Write the notifications in batches, walking recipients by uid so memory stays flat however
   * many there are. Safe to call again for the same broadcast: existing rows are skipped.
   */
  async deliver(id: string): Promise<void> {
    const broadcast = await this.broadcasts.findById(id).lean<Broadcast & { _id: unknown }>().exec();
    if (!broadcast || broadcast.status === "sent") return;
    const channels = broadcast.channels?.length ? broadcast.channels : ["app"];
    try {
      if (channels.includes("email") && broadcast.emailStatus !== "sent") await this.queueEmails(id, broadcast.emailRun ?? 0, "");
      if (!channels.includes("app")) {
        await this.broadcasts.updateOne({ _id: id }, { $set: { status: "sent", completedAt: new Date() } }).exec();
        return;
      }
      const filter = this.recipientFilter(broadcast.audience);
      let after = "";
      for (;;) {
        const batch = await this.users
          .find({ ...filter, uid: { ...(filter.uid as object | undefined), $gt: after } })
          .sort({ uid: 1 })
          .limit(BATCH_SIZE)
          .select({ uid: 1 })
          .lean<Pick<User, "uid">[]>()
          .exec();
        if (!batch.length) break;
        const uids = batch.map((u) => u.uid);
        const written = await this.notifications.notifyBulk({
          uids,
          type: "system",
          title: broadcast.title,
          body: broadcast.body,
          href: broadcast.href ?? "/notifications",
          dedupeKey: (uid) => `broadcast:${id}:${uid}`,
          ref: `broadcast:${id}`,
          image: broadcast.image,
        });
        await this.broadcasts.updateOne({ _id: id }, { $inc: { delivered: written } }).exec();
        after = uids[uids.length - 1]!;
        if (batch.length < BATCH_SIZE) break;
      }
      await this.broadcasts.updateOne({ _id: id }, { $set: { status: "sent", completedAt: new Date() } }).exec();
    } catch (err) {
      // Staff see "failed" with how far it got; the cause stays in the server log.
      this.logger.error(`Broadcast ${id} failed part-way`, err instanceof Error ? err.stack : String(err));
      await this.broadcasts.updateOne({ _id: id }, { $set: { status: "failed", completedAt: new Date() } }).exec().catch(() => undefined);
    }
  }

  private async queueEmails(id: string, run: number, after: string, runAt?: Date): Promise<void> {
    await this.jobs.enqueue(EMAIL_JOB, { id, run, after }, { dedupeKey: `${EMAIL_JOB}:${id}:${run}:${after}${runAt ? `:${lagosDay(runAt)}` : ""}`, runAt });
  }

  /** News emails that may still go today. They share the provider's daily limit with sign-up confirmations, which must always get through. */
  private async emailsLeftToday(): Promise<number> {
    const sent = await this.connection.collection("communications").countDocuments({ type: "broadcast", status: { $ne: "failed" }, sentAt: { $gte: new Date(Date.now() - 24 * 60 * 60_000) } });
    return Math.max(0, this.config.get<number>("mail.newsPerDay")! - sent);
  }

  /** The "broadcast.email" job: the next few subscribers in the audience, then a job for the ones after them. */
  private async emailSome(id: string, run: number, after: string): Promise<void> {
    const b = await this.broadcasts.findById(id).lean<Broadcast>().exec();
    if (!b || (b.emailRun ?? 0) !== run) return;
    const limit = Math.min(EMAILS_PER_JOB, await this.emailsLeftToday());
    if (!limit) {
      const tomorrow = new Date(`${addDays(lagosDay(new Date()), 1)}T${String(RESUME_HOUR).padStart(2, "0")}:00:00+01:00`);
      return this.queueEmails(id, run, after, tomorrow);
    }
    const people = await this.users
      .find({ $and: [this.emailFilter(b.audience), { uid: { $gt: after } }] })
      .sort({ uid: 1 })
      .limit(limit)
      .select({ uid: 1 })
      .lean<Pick<User, "uid">[]>()
      .exec();
    for (const { uid } of people) {
      // A failure is recorded on that email; the rest still go.
      await this.news.sendTo(uid, { title: b.title, body: b.body, href: b.href === "/notifications" ? undefined : b.href, broadcastId: id });
      if (EMAIL_PAUSE_MS) await new Promise((r) => setTimeout(r, EMAIL_PAUSE_MS));
    }
    if (people.length === limit) await this.queueEmails(id, run, people[people.length - 1]!.uid);
    else await this.broadcasts.updateOne({ _id: id, emailRun: run }, { $set: { emailStatus: "sent" } }).exec();
  }

  /** Emails the provider refused (a daily limit, usually): try those again. Nobody who has theirs gets another. */
  private async retryEmails(actor: Viewer, id: string): Promise<boolean> {
    const failed = await this.connection.collection("communications").countDocuments({ idempotencyKey: { $gte: `broadcast:${id}:`, $lt: `broadcast:${id};` }, status: "failed" });
    if (!failed) return false;
    const b = await this.broadcasts.findOneAndUpdate({ _id: id, emailStatus: "sent" }, { $set: { emailStatus: "sending" }, $inc: { emailRun: 1 } }, { returnDocument: "after" }).lean<Broadcast>().exec();
    if (!b) return false;
    await this.audit.record(actor, "broadcast_send", { type: "broadcast", id, label: b.title }, { reason: "Retry emails" });
    await this.queueEmails(id, b.emailRun, "");
    return true;
  }

  /** Staff retry of a failed broadcast. People who already have it are skipped. */
  async retry(actor: Viewer, id: string) {
    const claimed = await this.broadcasts.findOneAndUpdate({ _id: id, status: "failed" }, { $set: { status: "sending" }, $unset: { completedAt: "" } }).lean<Broadcast>().exec();
    if (!claimed) {
      if (!(await this.broadcasts.exists({ _id: id }))) throw new NotFoundException("Broadcast not found.");
      if (await this.retryEmails(actor, id)) return { id, status: "sending" as BroadcastStatus };
      throw new ConflictException("Only a failed broadcast can be retried.");
    }
    await this.audit.record(actor, "broadcast_send", { type: "broadcast", id, label: claimed.title }, { reason: "Retry" });
    void this.deliver(id);
    return { id, status: "sending" as BroadcastStatus };
  }

  /** Broadcasts left "sending" by a restart: carry on where they stopped. */
  async resumeStalled(): Promise<number> {
    const stalled = await this.broadcasts
      .find({ status: "sending", sentAt: { $lt: new Date(Date.now() - STALLED_AFTER_MS) } })
      .select({ _id: 1 })
      .lean<{ _id: unknown }[]>()
      .exec();
    for (const b of stalled) await this.deliver(String(b._id));
    return stalled.length;
  }
}
