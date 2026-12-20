import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectModel } from "@nestjs/mongoose";
import { Model, type QueryFilter } from "mongoose";
import { CommunicationsService } from "../communications/communications.service";
import { digestEmail, type DigestLine } from "../communications/templates/email-templates";
import { lagosDay } from "../engagement/domain/streak";
import { HoodsService } from "../hoods/hoods.service";
import { Listing, type ListingDocument } from "../listings/listing.schema";
import { NewsEmailsService } from "../news-emails/news-emails.service";
import { PlatformSettingsService } from "../platform/platform-settings.service";
import { Notification, type NotificationDocument } from "../notifications/notification.schema";
import { whenLabel } from "../posts/event-reminders.service";
import { PostsService } from "../posts/posts.service";
import { FeedPost, type PostDocument } from "../posts/schemas/post.schema";
import { User, type UserDocument } from "../users/schemas/user.schema";
import { UsersService } from "../users/users.service";
import { digestDue, digestIsEmpty, digestSince, rankDigestPosts, type DigestPostRow } from "./domain/nudge-rules";
import { EMAIL_PAUSE_MS } from "./alert-emails.service";
import { MAY_EMAIL_ACTIVITY } from "./message-emails.service";

const TICK_MS = 10 * 60_000;
/** People per run; the rest are picked up by the next run inside the window. */
const BATCH = 1_000;
const EVENTS = 3;
const FREE_ITEMS = 3;
const ACTIVITY = 3;
const DAY_MS = 86_400_000;

const CATEGORY_LABEL: Record<string, string> = { recommendation: "Recommendation", for_sale: "For sale", lost_found: "Lost & found", thanks: "Thanks", poll: "Poll" };

type Frequency = "daily" | "weekly";
type Person = Pick<User, "uid" | "email" | "displayName" | "neighborhoodId" | "preferences">;

interface HoodDigest {
  name: string;
  posts: (DigestPostRow & { line: DigestLine })[];
  events: DigestLine[];
  freeItems: DigestLine[];
}

/**
 * The neighbourhood digest (docs/api-contract.md §58): one email, daily or weekly as each person chose,
 * from 07:00 WAT (weekly ones on Mondays). Their Hood's most talked-about posts, events coming up, free
 * things, and the comments and group activity they haven't seen in the app.
 * Never sent empty. Each person is claimed for the day first, so it goes once even with several API
 * instances; a Hood's part is worked out once per run, however many neighbours get it. Sent only while
 * an admin has it switched on (Settings → Platform, `digestOn`, off by default).
 */
@Injectable()
export class DigestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Digest");
  private readonly appUrl: string;
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(FeedPost.name) private readonly posts: Model<PostDocument>,
    @InjectModel(Listing.name) private readonly listings: Model<ListingDocument>,
    @InjectModel(Notification.name) private readonly notifications: Model<NotificationDocument>,
    private readonly postsService: PostsService,
    private readonly people: UsersService,
    private readonly hoods: HoodsService,
    private readonly news: NewsEmailsService,
    private readonly comms: CommunicationsService,
    private readonly platform: PlatformSettingsService,
    config: ConfigService,
  ) {
    this.appUrl = config.get<string>("appUrl") ?? "";
  }

  onModuleInit() {
    const run = () => void this.tick().catch((err: unknown) => this.logger.warn(`Digest run failed: ${(err as Error).message}`));
    this.timer = setInterval(run, TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** One pass. Public so tests and ops can run it at a chosen time. Returns how many digests went. */
  async tick(now = new Date()): Promise<number> {
    if (this.running) return 0;
    const frequencies = (["daily", "weekly"] as const).filter((f) => digestDue(now, f));
    if (!frequencies.length) return 0;
    // Admin → Settings → Platform: off until someone switches it on.
    if (!(await this.platform.get()).digestOn) return 0;
    this.running = true;
    try {
      const today = lagosDay(now);
      const wants: QueryFilter<User>[] = frequencies.map((f) => (f === "daily" ? { "preferences.digest": { $in: ["daily", null] } } : { "preferences.digest": "weekly" }));
      const candidates = await this.users
        .find({ ...MAY_EMAIL_ACTIVITY, verificationStatus: "verified", neighborhoodId: { $nin: [null, ""] }, digestSentDay: { $ne: today }, $or: wants })
        .select({ uid: 1, email: 1, displayName: 1, neighborhoodId: 1, preferences: 1 })
        .limit(BATCH)
        .lean<Person[]>()
        .exec();
      const hoods = new Map<string, Promise<HoodDigest>>();
      let sent = 0;
      for (const person of candidates) {
        const claimed = await this.users.updateOne({ uid: person.uid, digestSentDay: { $ne: today } }, { $set: { digestSentDay: today } }, { timestamps: false }).exec();
        if (claimed.modifiedCount !== 1) continue;
        const frequency: Frequency = person.preferences?.digest === "weekly" ? "weekly" : "daily";
        const key = `${person.neighborhoodId}|${frequency}`;
        if (!hoods.has(key)) hoods.set(key, this.hoodDigest(person.neighborhoodId!, frequency, now));
        if (await this.sendTo(person, await hoods.get(key)!, frequency, now)) {
          sent++;
          if (EMAIL_PAUSE_MS) await new Promise((r) => setTimeout(r, EMAIL_PAUSE_MS));
        }
      }
      if (sent) this.logger.log(`Sent ${sent} digest(s).`);
      return sent;
    } finally {
      this.running = false;
    }
  }

  /** One person's digest, if there's anything in it. Public for tests. */
  async sendTo(person: Person, hood: HoodDigest, frequency: Frequency, now: Date): Promise<boolean> {
    const hidden = new Set(await this.people.hiddenAuthorsFor(person.uid));
    const posts = rankDigestPosts(hood.posts, { uid: person.uid, hidden }).map((p) => p.line);
    const activity = await this.activity(person, digestSince(now, frequency));
    const d = { posts, events: hood.events, freeItems: hood.freeItems, activity };
    if (digestIsEmpty(d)) return false;
    const token = encodeURIComponent(await this.news.tokenFor(person.uid));
    const unsubscribe = `${this.appUrl}/unsubscribe?t=${token}&list=digest`;
    const row = await this.comms.sendEmail({
      uid: person.uid,
      to: person.email,
      type: `digest_${frequency}`,
      email: digestEmail({ name: person.displayName, hood: hood.name, frequency, ...d, feedUrl: `${this.appUrl}/news-feed`, unsubscribeUrl: unsubscribe, settingsUrl: `${this.appUrl}/settings/notifications` }),
      idempotencyKey: `digest:${person.uid}:${lagosDay(now)}`,
      headers: { "List-Unsubscribe": `<${this.appUrl}/api/unsubscribe?t=${token}&list=digest>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    return row?.status !== "failed";
  }

  /** What a Hood's neighbours all share: its top posts, events coming up and free things. */
  async hoodDigest(hoodId: string, frequency: Frequency, now: Date): Promise<HoodDigest> {
    const since = digestSince(now, frequency);
    const [hood, posts, events, free] = await Promise.all([
      this.hoods.findById(hoodId).then((h) => h.name, () => "your Hood"),
      this.posts
        .find({ neighborhoodId: hoodId, isActive: true, removedAt: null, authorDeactivated: { $ne: true }, category: { $ne: "event" }, createdAt: { $gte: since } })
        .sort({ commentCount: -1, createdAt: -1 })
        .limit(40)
        .lean<(FeedPost & { _id: unknown })[]>()
        .exec(),
      this.posts
        .find({ neighborhoodId: hoodId, isActive: true, removedAt: null, authorDeactivated: { $ne: true }, category: "event", eventDate: { $gte: now, $lte: new Date(now.getTime() + 7 * DAY_MS) } })
        .sort({ eventDate: 1 })
        .limit(EVENTS)
        .lean<(FeedPost & { _id: unknown })[]>()
        .exec(),
      this.listings
        .find({ neighborhoodId: hoodId, priceNaira: null, status: "available", removedAt: null, deletedAt: null, sellerDeactivated: { $ne: true }, createdAt: { $gte: since } })
        .sort({ createdAt: -1 })
        .limit(FREE_ITEMS)
        .lean()
        .exec(),
    ]);
    return {
      name: hood,
      posts: posts.map((p) => {
        const { message, meta } = this.postsService.read(p);
        const reactions = Object.values(p.reactionCounts ?? {}).reduce((a, b) => a + (b ?? 0), 0);
        const label = meta.category === "alert" ? `${meta.urgent ? "Urgent " : ""}${p.alertCategory ?? ""} alert`.trim() : CATEGORY_LABEL[meta.category];
        const counts = [p.commentCount ? `${p.commentCount} ${p.commentCount === 1 ? "comment" : "comments"}` : "", reactions ? `${reactions} ${reactions === 1 ? "reaction" : "reactions"}` : ""].filter(Boolean);
        return {
          id: String(p._id),
          authorUid: p.authorUid,
          category: meta.category,
          urgent: meta.urgent,
          reactions,
          comments: p.commentCount ?? 0,
          createdAt: p.createdAt ?? now,
          line: { title: headline(message), meta: [label, ...counts].filter(Boolean).join(" · ") || undefined, href: `${this.appUrl}/p/${String(p._id)}` },
        };
      }),
      events: events.map((e) => {
        const { message, meta } = this.postsService.read(e);
        return { title: headline(message), meta: [e.eventDate ? whenLabel(e.eventDate) : "", meta.eventLocation ?? ""].filter(Boolean).join(" · "), href: `${this.appUrl}/p/${String(e._id)}` };
      }),
      freeItems: free.map((l) => ({ title: l.title, meta: "Free", href: `${this.appUrl}/for-sale/${String(l._id)}` })),
    };
  }

  /** Comments and group activity they haven't opened in the app: the digest is where those reach email. */
  private async activity(person: Person, since: Date): Promise<DigestLine[]> {
    const rows = await this.notifications.find({ uid: person.uid, type: { $in: ["comment", "group"] }, readAt: null, createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(ACTIVITY).lean().exec();
    return rows.map((n) => ({ title: n.title, ...(n.body && { meta: n.body.length > 90 ? `${n.body.slice(0, 89)}…` : n.body }), href: `${this.appUrl}${n.href}` }));
  }
}

/** A post's first line, short enough for a list. */
function headline(message: string): string {
  const line = message.trim().split("\n")[0]!.trim() || "A post from a neighbour";
  return line.length > 90 ? `${line.slice(0, 89).trimEnd()}…` : line;
}
