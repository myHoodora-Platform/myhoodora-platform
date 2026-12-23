import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { HOOD_TEAM_UID } from "../hood-content/domain/hood-team";
import { HoodsService } from "../hoods/hoods.service";
import { NotificationsService } from "../notifications/notifications.service";
import { FeedPost, type PostDocument } from "../posts/schemas/post.schema";
import { PushService } from "../push/push.service";
import { User, type UserDocument } from "../users/schemas/user.schema";
import { AWAY_AFTER_MS, AWAY_EVERY_MS, awayDue, awayMessage, inAwayWindow } from "./domain/nudge-rules";

const TICK_MS = 15 * 60_000;
/** People looked at per run; the rest wait for the next run inside the window. */
const BATCH = 500;

type Person = Pick<User, "uid" | "neighborhoodId" | "lastSeenAt" | "awayNudgedAt"> & { createdAt?: Date };

/**
 * "While you were away" (docs/api-contract.md §60): one push to someone who hasn't opened myHoodora for a
 * week, saying how many neighbours' posts are new in their Hood. Only when there is something new, only
 * to people with a phone or browser registered for push who kept "While you were away" on (Settings →
 * Notifications), at most once a fortnight, 10:00 to 19:00 Lagos time. It reaches every app build, old
 * ones too: it's sent from here. Each person is claimed before the push, so it goes once even with
 * several API instances. AWAY_NUDGES_ENABLED=false stops it.
 */
@Injectable()
export class AwayNudgesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("AwayNudges");
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(FeedPost.name) private readonly posts: Model<PostDocument>,
    private readonly hoods: HoodsService,
    private readonly push: PushService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    if (this.config.get<boolean>("awayNudges.enabled") === false) return;
    const run = () => void this.tick().catch((err: unknown) => this.logger.warn(`Away nudge run failed: ${(err as Error).message}`));
    this.timer = setInterval(run, TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** One pass. Public so tests and ops can run it at a chosen time. Returns how many were nudged. */
  async tick(now = new Date()): Promise<number> {
    if (this.running || !inAwayWindow(now)) return 0;
    this.running = true;
    try {
      const awaySince = new Date(now.getTime() - AWAY_AFTER_MS);
      const nudgedBefore = new Date(now.getTime() - AWAY_EVERY_MS);
      const candidates = await this.users
        .find({
          verificationStatus: "verified",
          neighborhoodId: { $nin: [null, ""] },
          accountStatus: { $ne: "suspended" },
          accountKind: { $ne: "team" },
          testAccount: { $ne: true },
          deactivatedAt: null,
          purgedAt: null,
          "preferences.notifications.away.push": { $ne: false },
          $and: [
            { $or: [{ lastSeenAt: { $lt: awaySince } }, { lastSeenAt: null, createdAt: { $lt: awaySince } }] },
            { $or: [{ awayNudgedAt: null }, { awayNudgedAt: { $lt: nudgedBefore } }] },
          ],
        })
        .sort({ lastSeenAt: 1 })
        .select({ uid: 1, neighborhoodId: 1, lastSeenAt: 1, awayNudgedAt: 1, createdAt: 1 })
        .limit(BATCH)
        .lean<Person[]>()
        .exec();
      const reachable = await this.push.reachable(candidates.map((c) => c.uid));
      const hoodNames = new Map<string, Promise<string>>();
      let sent = 0;
      for (const person of candidates) {
        const seenAt = person.lastSeenAt ?? person.createdAt ?? null;
        if (!reachable.has(person.uid) || !awayDue({ seenAt, nudgedAt: person.awayNudgedAt, now })) continue;
        const hoodId = person.neighborhoodId!;
        const fresh = await this.posts
          .countDocuments({ neighborhoodId: hoodId, isActive: true, removedAt: null, authorUid: { $nin: [person.uid, HOOD_TEAM_UID] }, createdAt: { $gt: seenAt! } })
          .exec();
        // Nothing new means nothing to say: no nudge, and they stay a candidate for a later run.
        if (!fresh) continue;
        const claimed = await this.users
          .updateOne({ uid: person.uid, $or: [{ awayNudgedAt: null }, { awayNudgedAt: { $lt: nudgedBefore } }] }, { $set: { awayNudgedAt: now } }, { timestamps: false })
          .exec();
        if (claimed.modifiedCount !== 1) continue;
        if (!hoodNames.has(hoodId)) hoodNames.set(hoodId, this.hoods.findById(hoodId).then((h) => h.name, () => "your Hood"));
        const words = awayMessage(fresh, await hoodNames.get(hoodId)!);
        await this.notifications.notify({ uids: [person.uid], type: "system", ...words, href: "/news-feed", category: "away", kind: "away_nudge", groupKey: "away-nudge", ref: "nudge:away" });
        sent++;
      }
      if (sent) this.logger.log(`Nudged ${sent} neighbour(s) who were away.`);
      return sent;
    } finally {
      this.running = false;
    }
  }
}
