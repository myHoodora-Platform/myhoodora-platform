import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { lagosDay } from "../engagement/domain/streak";
import { JobsService } from "../jobs/jobs.service";
import { Listing, type ListingDocument } from "../listings/listing.schema";
import { NotificationsService } from "../notifications/notifications.service";
import { hasEnded } from "../posts/domain/event-time";
import { PostsService } from "../posts/posts.service";
import type { NotificationCategory } from "../users/domain/preferences";
import { User, type UserDocument } from "../users/schemas/user.schema";
import { HOOD_NUDGE_JOB, type HoodNudgeKind } from "./nudge-jobs";

/** Neighbours read per page. */
const PAGE = 500;

const CATEGORY: Record<HoodNudgeKind, NotificationCategory> = { events: "events", free: "for_sale" };

interface Subject {
  hoodId: string;
  authorUid: string;
  title: string;
  body: string;
  href: string;
  type: "event" | "system";
}

/**
 * "New event nearby" and "Something free nearby" (docs/api-contract.md §58): a push for the neighbours who
 * turned it on (Events or For Sale & Free, both off unless chosen), at most one of each kind a day per
 * person, in daytime only (the job waits for 07:00). The first new thing of the day is the one they hear
 * about; the rest are in the feed and the digest.
 */
@Injectable()
export class HoodNudgesService implements OnModuleInit {
  private readonly logger = new Logger("HoodNudges");

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Listing.name) private readonly listings: Model<ListingDocument>,
    private readonly posts: PostsService,
    private readonly notifications: NotificationsService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    this.jobs.register(HOOD_NUDGE_JOB, (p) => this.run(p.kind === "free" ? "free" : "events", String(p.id)).then(() => undefined));
  }

  /** Returns how many were nudged. Safe to repeat: a person is claimed for the day before the push. */
  async run(kind: HoodNudgeKind, id: string, now = new Date()): Promise<number> {
    const subject = kind === "events" ? await this.event(id) : await this.freeItem(id);
    if (!subject) return 0;
    const day = lagosDay(now);
    const field = `nudgedDay.${kind}`;
    const category = CATEGORY[kind];
    let after = "";
    let told = 0;
    for (;;) {
      const page = await this.users
        .find({
          $or: [{ neighborhoodId: subject.hoodId }, { "secondaryHoods.id": subject.hoodId }],
          verificationStatus: "verified",
          deactivatedAt: null,
          purgedAt: null,
          accountStatus: { $ne: "suspended" },
          accountKind: { $ne: "team" },
          uid: { $gt: after, $ne: subject.authorUid },
          blockedUids: { $ne: subject.authorUid },
          [`preferences.notifications.${category}.push`]: true,
          [field]: { $ne: day },
        })
        .sort({ uid: 1 })
        .select({ uid: 1 })
        .limit(PAGE)
        .lean<Pick<User, "uid">[]>()
        .exec();
      const claimed: string[] = [];
      for (const { uid } of page) {
        // Exactly one a day: only the run whose update sets today tells them.
        const res = await this.users.updateOne({ uid, [field]: { $ne: day } }, { $set: { [field]: day } }, { timestamps: false }).exec();
        if (res.modifiedCount === 1) claimed.push(uid);
      }
      if (claimed.length) {
        told += await this.notifications.notify({ uids: claimed, type: subject.type, actorUid: subject.authorUid, title: subject.title, body: subject.body, href: subject.href, category, ref: `nudge:${kind}` });
      }
      if (page.length < PAGE) break;
      after = page[page.length - 1]!.uid;
    }
    if (told) this.logger.log(`Told ${told} neighbour(s) about ${kind === "events" ? "event" : "free item"} ${id}.`);
    return told;
  }

  private async event(id: string): Promise<Subject | null> {
    const p = await this.posts.findRaw(id);
    if (!p || !p.isActive || p.removedAt || p.authorDeactivated) return null;
    const { message, meta } = this.posts.read(p);
    if (meta.category !== "event" || !meta.eventDate || hasEnded(new Date(meta.eventDate))) return null;
    const firstLine = message.split("\n")[0]!.trim();
    return {
      hoodId: p.neighborhoodId,
      authorUid: p.authorUid,
      title: "New event in your Hood",
      body: [firstLine.slice(0, 100), meta.eventLocation].filter(Boolean).join(" · "),
      href: `/p/${id}`,
      type: "event",
    };
  }

  private async freeItem(id: string): Promise<Subject | null> {
    const l = await this.listings.findOne({ _id: id, removedAt: null, deletedAt: null, status: "available", priceNaira: null, sellerDeactivated: { $ne: true } }).lean().exec();
    if (!l) return null;
    return { hoodId: l.neighborhoodId, authorUid: l.sellerUid, title: "Something free in your Hood", body: l.title, href: `/for-sale/${id}`, type: "system" };
  }
}
