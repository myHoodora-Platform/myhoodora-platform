import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { InjectModel, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { platformOf } from "../activity/activity-rules";
import { lagosDay } from "../engagement/domain/streak";
import type { Viewer } from "../shared/auth/viewer";
import { AccountLifecycle } from "../users/account-lifecycle";
import { ANALYTICS_RETENTION_DAYS, cleanTarget, cleanVersion, eventTime, screenPattern, type ClientEvent, type ServerEvent } from "./domain/events";

/**
 * One thing someone did (§59). No content: what kind of thing, when, from which app, in which Hood. A post's
 * category is the only detail kept; never words, search terms or who it was with.
 */
@Schema({ collection: "analytics_events", versionKey: false })
export class AnalyticsEvent {
  @Prop({ required: true }) uid!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) at!: Date;
  /** Lagos day, for daily figures without a time-zone conversion per query. */
  @Prop({ required: true }) day!: string;
  @Prop({ required: true, enum: ["web", "android", "ios"] }) platform!: "web" | "android" | "ios";
  @Prop() hoodId?: string;
  @Prop() category?: string;
  @Prop() screen?: string;
  @Prop() sessionId?: string;
  @Prop() appVersion?: string;
  /** Taps: what was hit (cleanTarget), where across (0 to 1) and down (px from the top of the page), the screen size, and rage or dead taps. */
  @Prop() target?: string;
  @Prop() x?: number;
  @Prop() y?: number;
  @Prop() view?: string;
  @Prop() rage?: boolean;
  @Prop() dead?: boolean;
  /** The person's choice on that browser or phone when it happened (actions are recorded either way). */
  @Prop() consent?: "yes" | "no" | "unset";
}
export const AnalyticsEventSchema = SchemaFactory.createForClass(AnalyticsEvent);
AnalyticsEventSchema.index({ name: 1, day: 1 });
AnalyticsEventSchema.index({ uid: 1, at: -1 });
AnalyticsEventSchema.index({ day: 1 });
// Deleted by the database 13 months on (docs/compliance/ndpa.md).
AnalyticsEventSchema.index({ at: 1 }, { expireAfterSeconds: ANALYTICS_RETENTION_DAYS * 86_400 });

/** Events written per database round trip, and how long one waits for company. */
const BATCH = 200;
const FLUSH_MS = 2_000;
/** Held in memory at most; past this (the database is down) the oldest are dropped, never the request. */
const MAX_BUFFER = 5_000;

export interface IncomingClientEvent {
  name: ClientEvent;
  target?: string;
  x?: number;
  y?: number;
  view?: string;
  rage?: boolean;
  dead?: boolean;
  screen?: string;
  at?: string;
  sessionId: string;
  appVersion?: string;
}

/**
 * Records what neighbours do, for Admin → Analytics. Never slows or fails a request: events are buffered
 * and written in batches every two seconds, and a failed write is logged and dropped.
 */
@Injectable()
export class AnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Analytics");
  private buffer: AnalyticsEvent[] = [];
  private timer?: NodeJS.Timeout;
  private writing: Promise<void> | null = null;

  constructor(
    @InjectModel(AnalyticsEvent.name) private readonly events: Model<AnalyticsEvent>,
    private readonly accounts: AccountLifecycle,
  ) {}

  onModuleInit() {
    this.accounts.register({
      name: "analytics",
      purge: async (uid, dryRun) => ({ analyticsEvents: dryRun ? await this.events.countDocuments({ uid }).exec() : (await this.events.deleteMany({ uid }).exec()).deletedCount }),
    });
  }

  async onModuleDestroy() {
    clearTimeout(this.timer);
    await this.flush();
  }

  /** An action the API saw succeed (analytics.interceptor.ts). */
  action(viewer: Pick<Viewer, "uid" | "hoodId">, name: ServerEvent, request: { userAgent?: string; category?: string; consent?: "yes" | "no" | "unset" }, now = new Date()): void {
    this.add({
      uid: viewer.uid,
      name,
      at: now,
      day: lagosDay(now),
      platform: platformOf(request.userAgent),
      consent: request.consent ?? "unset",
      ...(viewer.hoodId && { hoodId: viewer.hoodId }),
      ...(request.category && { category: request.category }),
    });
  }

  /** Screen views and session starts from the web or the app (sent only after the person's yes). */
  client(viewer: Pick<Viewer, "uid" | "hoodId">, events: IncomingClientEvent[], userAgent: string | undefined, now = new Date()): number {
    const platform = platformOf(userAgent);
    for (const e of events) {
      const at = eventTime(e.at, now);
      const appVersion = cleanVersion(e.appVersion);
      this.add({
        uid: viewer.uid,
        name: e.name,
        at,
        day: lagosDay(at),
        platform,
        ...(viewer.hoodId && { hoodId: viewer.hoodId }),
        ...(e.screen && { screen: screenPattern(e.screen) }),
        sessionId: e.sessionId,
        consent: "yes",
        ...(e.name === "tap" && {
          ...(cleanTarget(e.target) && { target: cleanTarget(e.target) }),
          ...(typeof e.x === "number" && { x: Math.round(Math.min(1, Math.max(0, e.x)) * 100) / 100 }),
          ...(typeof e.y === "number" && { y: Math.round(Math.max(0, e.y)) }),
          ...(e.view && { view: e.view }),
          ...(e.rage && { rage: true }),
          ...(e.dead && { dead: true }),
        }),
        ...(appVersion && { appVersion }),
      });
    }
    return events.length;
  }

  /** Write everything waiting now (tests, shutdown). */
  async flush(): Promise<void> {
    while (this.writing) await this.writing;
    while (this.buffer.length) {
      const rows = this.buffer.splice(0, BATCH);
      this.writing = this.events
        .insertMany(rows, { ordered: false })
        .then(() => undefined)
        .catch((err: Error) => this.logger.warn(`${rows.length} event(s) not recorded: ${err.message}`))
        .finally(() => (this.writing = null));
      await this.writing;
    }
  }

  private add(row: AnalyticsEvent) {
    this.buffer.push(row);
    if (this.buffer.length > MAX_BUFFER) this.buffer.splice(0, this.buffer.length - MAX_BUFFER);
    if (this.buffer.length >= BATCH) void this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.flush();
      }, FLUSH_MS);
      this.timer.unref();
    }
  }
}
