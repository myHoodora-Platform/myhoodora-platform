import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { lagosDay } from "../engagement/domain/streak";
import { AccountLifecycle } from "../users/account-lifecycle";
import { User, type UserDocument } from "../users/schemas/user.schema";
import { countsAsVisit, platformOf } from "./activity-rules";
import { DailyActivity } from "./activity.schema";

/** Between writes for the same person and platform: a visit is dozens of requests, and one row is enough. */
const EVERY_MS = 10 * 60_000;
/** People remembered at once (a few MB at most); past this the memory starts again. */
const MAX_REMEMBERED = 50_000;

/**
 * Notes that someone opened the app or the website today. AccountGuard calls it on every signed-in
 * request; it answers at once, writes at most every ten minutes per person, and never fails a request.
 */
@Injectable()
export class ActivityService implements OnModuleInit {
  private readonly logger = new Logger("Activity");
  private readonly seen = new Map<string, number>();
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    @InjectModel(DailyActivity.name) private readonly days: Model<DailyActivity>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly accounts: AccountLifecycle,
  ) {}

  onModuleInit() {
    this.accounts.register({
      name: "activity",
      purge: async (uid, dryRun) => ({ activityDays: dryRun ? await this.days.countDocuments({ uid }).exec() : (await this.days.deleteMany({ uid }).exec()).deletedCount }),
    });
  }

  touch(who: { uid: string; hoodId: string | null; verified: boolean }, request: { path: string; userAgent?: string }, now = new Date()): void {
    if (!countsAsVisit(request.path)) return;
    const platform = platformOf(request.userAgent);
    const day = lagosDay(now);
    const key = `${day}|${who.uid}|${platform}`;
    const last = this.seen.get(key);
    if (last !== undefined && now.getTime() - last < EVERY_MS) return;
    if (this.seen.size >= MAX_REMEMBERED) this.seen.clear();
    this.seen.set(key, now.getTime());

    const write = async () => {
      const row = {
        $set: { lastAt: now, verified: who.verified, ...(who.hoodId && { hoodId: who.hoodId }) },
        $addToSet: { platforms: platform },
        $setOnInsert: { firstAt: now },
      };
      const save = () => this.days.updateOne({ day, uid: who.uid }, row, { upsert: true }).exec();
      // Two first requests at once can both try to insert the row: the second then finds it there.
      await save().catch((err: { code?: number }) => {
        if (err.code === 11000) return save();
        throw err;
      });
      // timestamps off: `updatedAt` is "the record changed", and this isn't a change to the record.
      await this.users.updateOne({ uid: who.uid }, { $set: { lastSeenAt: now } }, { timestamps: false }).exec();
    };
    const job = write()
      .catch((err: Error) => {
        // Try again at their next request rather than in ten minutes.
        this.seen.delete(key);
        this.logger.debug(`Not recorded: ${err.message}`);
      })
      .finally(() => this.inFlight.delete(job));
    this.inFlight.add(job);
  }

  /** Resolves once everything noted so far is written (tests). */
  async settled(): Promise<void> {
    while (this.inFlight.size) await Promise.all([...this.inFlight]);
  }
}
