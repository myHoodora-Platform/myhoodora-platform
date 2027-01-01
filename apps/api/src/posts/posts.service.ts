import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types, type ClientSession, type QueryFilter } from "mongoose";
import { HoodsService } from "../hoods/hoods.service";
import { distanceKm } from "../shared/geo/distance";
import { JobsService } from "../jobs/jobs.service";
import { ModerationRegistry } from "../moderation/moderation-registry";
import { NotificationsService } from "../notifications/notifications.service";
import { URGENT_WINDOW_HOURS, type AlertCategory } from "../platform/platform-settings.schema";
import { PlatformSettingsService } from "../platform/platform-settings.service";
import { RealtimeService } from "../realtime/realtime.service";
import type { Viewer } from "../shared/auth/viewer";
import { searchRegex } from "../shared/http/pagination";
import { mediaMixProblem } from "../storage/media-kind";
import { DELETED_MEDIA_KEPT_MS, REMOVED_MEDIA_KEPT_MS, StorageService } from "../storage/storage.service";
import { AccountLifecycle } from "../users/account-lifecycle";
import { UsersService } from "../users/users.service";
import { hoodTeamViewer } from "../hood-content/domain/hood-team";
import { firstLink } from "../links/domain/find-links";
import type { LinkPreviewView } from "../links/link-preview.schema";
import { LinkPreviewsService } from "../links/link-previews.service";
import { linkAllowed } from "../moderation/blocked-sites";
import { postAccess, type PostAccess } from "./domain/visibility";
import { EVENT_TAKEN_DOWN_JOB, eventDateProblem, hasEnded } from "./domain/event-time";
import { ALERT_EMAIL_JOB, HOOD_NUDGE_JOB, hoodNudgeJob } from "../nudges/nudge-jobs";
import { decodePostContent, encodePostContent, postTypeFor, type PostMeta } from "./domain/post-meta";
import type { CreatePostDto, FeedQuery } from "./dto/posts.dto";
import { FeedPost, PollVote, PostFollow, Reaction, Rsvp, SavedPost, type PostDocument, type ReactionType } from "./schemas/post.schema";

const URGENT_PER_USER_HOURS = 6;
const HOUR = 3_600_000;
/** Job: tell a Hood about a new alert (PostsService.fanOutAlert). */
const ALERT_FANOUT = "alert.fanout";
/** Neighbours told per step of that job. */
const FANOUT_PAGE = 1_000;

/** How far back nearby fill looks. */
const NEARBY_FILL_DAYS = 21;

export interface PostView {
  _id: string;
  authorUid: string;
  author: { uid: string; displayName: string; photoURL?: string; neighborhoodName?: string; kind?: "team"; staff?: boolean };
  neighborhoodId: string;
  type: FeedPost["type"];
  /** Legacy encoded form, for clients that still decode it. */
  content: string;
  message: string;
  category: FeedPost["category"];
  alertCategory?: string;
  urgent: boolean;
  eventDate?: string;
  eventLocation?: string;
  thankedName?: string;
  priceNaira?: number | null;
  poll?: { options: { id: string; text: string }[]; closesAt: string };
  pollResults?: PollResults;
  /** Events only: the counts and the viewer's own answer, so a list of events needs no request per card. */
  rsvp?: RsvpSummary;
  visibility: FeedPost["visibility"];
  /** Pinned by the Hood Team: the feed's first page shows it on top until it expires. */
  pinned?: boolean;
  /** Nearby fill (plan WP-G): an Anyone/Nearby post from the Hood next door, in a quiet Hood's feed. */
  nearby?: { hoodId: string; hoodName: string };
  /** "team": an official Hood Team post. */
  source?: "team";
  /** Absent: full and you can take part. "read_only": in the audience to read, not to take part. "teaser": outside it. */
  access?: "read_only" | "teaser";
  mediaUrls: string[];
  /** width ÷ height of each `mediaUrls` entry (same order), or null when unknown (a pasted link). Lets the feed frame media before it loads. */
  mediaAspects: (number | null)[];
  /** The first link's card (site, title, picture), unless the author removed it or the post has photos. */
  linkPreview?: LinkPreviewView;
  /** @deprecated use reactionCounts / myReaction. Kept empty for old clients. */
  likes: string[];
  reactionCounts: Partial<Record<ReactionType, number>>;
  reactionTotal: number;
  myReaction: ReactionType | null;
  commentCount: number;
  /** Different neighbours who shared it. */
  shareCount: number;
  /** The viewer saved it. */
  saved: boolean;
  /** The viewer hears about new comments on it: its author unless they muted it, others once they follow it. */
  following: boolean;
  /** When the author last changed the text, or null. */
  editedAt: string | null;
  commentsDisabled: boolean;
  activeUntil?: string;
  resolvedAt: string | null;
  /** Alerts only: where it's happening, when the poster said (2026-10-28). */
  location?: { lat: number; lng: number; label?: string };
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PollResults {
  postId: string;
  counts: Record<string, number>;
  total: number;
  myVote: string | null;
  closed: boolean;
}

export interface RsvpSummary {
  /** The event is over (start + 3 h): RSVPs are closed. */
  ended: boolean;
  postId: string;
  goingCount: number;
  interestedCount: number;
  myStatus: "going" | "interested" | null;
}

/** At most this many pinned posts on top of a Hood's feed. */
export const MAX_PINNED = 2;

/** Extra for official Hood Team posts (PostsService.createAsTeam). */
export interface TeamPostOptions {
  /** Pin it to the top of the Hood's first page until then. */
  pinnedUntil?: Date | null;
  /** The content bank item it came from. */
  contentItemId?: string;
  /** The same event went to several Hoods. */
  multiHood?: boolean;
}

/** How far from the neighbourhood's centre an alert's pin may be (or twice its radius, if larger). */
export const ALERT_PLACE_MAX_KM = 5;

@Injectable()
export class PostsService implements OnModuleInit {
  private readonly logger = new Logger(PostsService.name);

  constructor(
    @InjectModel(FeedPost.name) private readonly posts: Model<PostDocument>,
    @InjectModel(Reaction.name) private readonly reactions: Model<Reaction>,
    @InjectModel(PollVote.name) private readonly votes: Model<PollVote>,
    @InjectModel(Rsvp.name) private readonly rsvps: Model<Rsvp>,
    @InjectModel(SavedPost.name) private readonly saves: Model<SavedPost>,
    @InjectModel(PostFollow.name) private readonly follows: Model<PostFollow>,
    private readonly users: UsersService,
    private readonly hoods: HoodsService,
    private readonly settings: PlatformSettingsService,
    private readonly notifications: NotificationsService,
    private readonly registry: ModerationRegistry,
    private readonly realtime: RealtimeService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
    private readonly accounts: AccountLifecycle,
    private readonly links: LinkPreviewsService,
  ) {}

  onModuleInit() {
    this.jobs.register(ALERT_FANOUT, (payload) => this.fanOutAlert(String(payload.postId)));
    this.accounts.register({
      name: "posts",
      hide: async (uid) => void (await this.posts.updateMany({ authorUid: uid }, { $set: { authorDeactivated: true } }).exec()),
      unhide: async (uid) => void (await this.posts.updateMany({ authorUid: uid, authorDeactivated: true }, { $unset: { authorDeactivated: 1 } }).exec()),
      // Deleted like the author deleting each one: gone from every view, and its media no longer in use (swept by storage).
      purge: async (uid, dryRun) => {
        const theirs = { authorUid: uid, isActive: true };
        if (dryRun) return { posts: await this.posts.countDocuments(theirs).exec() };
        return { posts: (await this.posts.updateMany(theirs, { $set: { isActive: false } }).exec()).modifiedCount };
      },
    });
    // When a post's media is still in use (StorageService.sweepUnreferenced): while the post is up; for an
    // hour after its author deletes it; and through the 30-day appeal window after staff remove it.
    this.storage.registerReferenceSource({
      name: "posts",
      inUse: async (urls, now) => {
        const rows = await this.posts
          .find({
            mediaUrls: { $in: urls },
            $or: [
              { isActive: true, removedAt: null },
              { removedAt: { $gte: new Date(now.getTime() - REMOVED_MEDIA_KEPT_MS) } },
              { isActive: false, updatedAt: { $gte: new Date(now.getTime() - DELETED_MEDIA_KEPT_MS) } },
            ],
          })
          .select({ mediaUrls: 1 })
          .lean<Pick<FeedPost, "mediaUrls">[]>()
          .exec();
        return rows.flatMap((r) => r.mediaUrls ?? []);
      },
    });
    this.registry.register({
      type: "post",
      load: async (id) => {
        const p = Types.ObjectId.isValid(id) ? await this.posts.findById(id).lean<FeedPost & { _id: Types.ObjectId }>().exec() : null;
        if (!p) return null;
        const { message, meta } = this.read(p);
        return {
          type: "post",
          id,
          preview: message.slice(0, 200),
          authorUid: p.authorUid,
          hoodId: p.neighborhoodId,
          removed: Boolean(p.removedAt),
          content: {
            kind: "post",
            message,
            category: meta.category,
            createdAt: p.createdAt?.toISOString(),
            media: p.mediaUrls,
            urgent: p.urgent,
            removed: Boolean(p.removedAt),
            // What it said before the author edited it: a report may be about the earlier words.
            editedAt: p.editedAt?.toISOString(),
            earlierVersions: p.editHistory?.map((e) => ({ message: e.message, replacedAt: e.at.toISOString() })),
          },
        };
      },
      setRemoved: (id, removed, actorUid, session) => this.setRemoved(id, removed, actorUid, session),
      announce: (id) => this.announce(id),
    });
  }

  /** Typed fields, falling back to the legacy content prefix for un-migrated posts. */
  read(p: FeedPost): { message: string; meta: PostMeta } {
    if (p.message !== undefined && p.message !== null) {
      return {
        message: p.message,
        meta: {
          category: p.category,
          alertCategory: p.alertCategory,
          urgent: p.urgent,
          eventDate: p.eventDate?.toISOString(),
          eventLocation: p.eventLocation,
          thankedName: p.thankedName,
          priceNaira: p.priceNaira,
          visibility: p.visibility,
          poll: p.poll ? { options: p.poll.options, closesAt: p.poll.closesAt.toISOString() } : undefined,
        },
      };
    }
    return decodePostContent(p.content, p.type);
  }

  /**
   * An alert's place: within ALERT_PLACE_MAX_KM of the neighbourhood's centre (a pin dropped across
   * town is a mistake), and rounded to about 10 m: enough to find the spot, not to single out a door.
   */
  private async alertPlace(hoodId: string, p: { lat: number; lng: number; label?: string }): Promise<{ lat: number; lng: number; label?: string }> {
    const hood = await this.hoods.findById(hoodId);
    const [lng, lat] = hood.location?.coordinates ?? [];
    if (lat !== undefined && lng !== undefined) {
      const limitKm = Math.max(ALERT_PLACE_MAX_KM, ((hood.radiusMeters ?? 0) / 1000) * 2);
      if (distanceKm({ lat, lng }, p) > limitKm) throw new BadRequestException("That place is too far from your neighbourhood. Put the pin where it's happening, nearby.");
    }
    const round = (n: number) => Math.round(n * 10_000) / 10_000;
    const label = p.label?.trim().replace(/\s+/g, " ");
    return { lat: round(p.lat), lng: round(p.lng), ...(label && { label }) };
  }

  /**
   * `dto.clientId` makes this safe to repeat: the same id from the same person returns the post
   * created the first time. A client that timed out can't know whether its post was created, and
   * without this its retry posts (and announces) an alert twice.
   */
  async create(viewer: Viewer, dto: CreatePostDto, team?: TeamPostOptions): Promise<PostView> {
    if (!viewer.hoodId) throw new ForbiddenException("Verify your address to join your neighbourhood first.");
    if (dto.neighborhoodId && dto.neighborhoodId !== viewer.hoodId) throw new ForbiddenException("You can only post in your own neighbourhood.");
    // Before any rule that the first attempt already passed (one urgent alert per six hours would refuse its own retry).
    const earlier = dto.clientId ? await this.findByClientId(viewer.uid, dto.clientId) : null;
    if (earlier) return (await this.toViews([earlier], viewer))[0]!;

    // Accept the current web payload (encoded content) and first-class fields.
    const decoded = dto.content ? decodePostContent(dto.content, dto.type ?? "text") : { message: dto.message ?? "", meta: { category: "general" as const } };
    const meta: PostMeta = {
      ...decoded.meta,
      ...(dto.category && { category: dto.category }),
      ...(dto.alertCategory && { alertCategory: dto.alertCategory }),
      ...(dto.urgent !== undefined && { urgent: dto.urgent }),
      ...(dto.eventDate && { eventDate: dto.eventDate }),
      ...(dto.eventLocation && { eventLocation: dto.eventLocation }),
      ...(dto.thankedName && { thankedName: dto.thankedName }),
      ...(dto.priceNaira !== undefined && { priceNaira: dto.priceNaira }),
      ...(dto.poll && { poll: dto.poll }),
      ...(dto.visibility && { visibility: dto.visibility }),
    };
    // Safety alerts are always the Hood's own (domain/visibility.ts).
    if (meta.category === "alert") meta.visibility = "neighbourhood";
    const message = (dto.message ?? decoded.message).trim();
    if (!message) throw new BadRequestException("Write something first.");
    if (message.length > 8192) throw new BadRequestException("Posts can be up to 8,192 characters.");
    this.validateMeta(meta);

    const now = new Date();
    let activeUntil: Date | undefined;
    if (meta.category === "alert") {
      if (meta.urgent) await this.assertUrgentAllowed(viewer.uid);
      const windows = (await this.settings.get()).alertWindows;
      activeUntil = new Date(now.getTime() + (windows[(meta.alertCategory ?? "other") as AlertCategory] ?? 24) * HOUR);
    }

    // Only alerts carry a place, and it has to be in or near the neighbourhood.
    const place = meta.category === "alert" && dto.location ? await this.alertPlace(viewer.hoodId, dto.location) : undefined;

    const mediaUrls = dto.mediaUrls ?? [];
    const mediaProblem = mediaMixProblem(mediaUrls);
    if (mediaProblem) throw new BadRequestException(mediaProblem);
    const previewOff = dto.linkPreview === false;
    const card = await this.linkCard(message, mediaUrls, previewOff);
    let doc: PostDocument;
    try {
      doc = await this.posts.create({
        clientId: dto.clientId,
        authorUid: viewer.uid,
        neighborhoodId: viewer.hoodId,
        type: postTypeFor(meta.category, mediaUrls.length > 0),
        content: encodePostContent(message, meta),
        message,
        category: meta.category,
        alertCategory: meta.category === "alert" ? (meta.alertCategory ?? "other") : undefined,
        urgent: meta.category === "alert" && Boolean(meta.urgent),
        eventDate: meta.eventDate ? new Date(meta.eventDate) : undefined,
        eventLocation: meta.eventLocation,
        thankedName: meta.thankedName,
        priceNaira: meta.category === "for_sale" ? (meta.priceNaira ?? null) : undefined,
        poll: meta.poll ? { options: meta.poll.options, closesAt: new Date(meta.poll.closesAt) } : undefined,
        visibility: meta.visibility ?? "neighbourhood",
        location: place ? { type: "Point", coordinates: [place.lng, place.lat] } : undefined,
        locationLabel: place?.label,
        mediaUrls,
        ...(card.preview && { linkPreview: card.preview }),
        ...(previewOff && { linkPreviewOff: true }),
        activeUntil,
        ...(team && { source: "team" as const, pinnedUntil: team.pinnedUntil ?? null, contentItemId: team.contentItemId, ...(team.multiHood && { multiHood: true }) }),
      });
    } catch (err) {
      // Two copies of one submission arrived together and the other got there first: it created the post, and announces it.
      const winner = dto.clientId && (err as { code?: number }).code === 11000 ? await this.findByClientId(viewer.uid, dto.clientId) : null;
      if (!winner) throw err;
      return (await this.toViews([winner], viewer))[0]!;
    }

    // The Hood is told afterwards, by a job: the post exists now, and the request must answer whether or
    // not thousands of neighbours have been notified yet. For the same reason a job that can't be
    // recorded is logged, not thrown: an error here would make the client retry a post that was created.
    if (meta.category === "alert") {
      await this.jobs
        .enqueue(ALERT_FANOUT, { postId: String(doc._id) }, { dedupeKey: `${ALERT_FANOUT}:${String(doc._id)}` })
        .catch((err: unknown) => this.logger.error(`Alert ${String(doc._id)} was posted but its neighbours could not be queued for notification`, err instanceof Error ? err.stack : String(err)));
    }
    if (meta.category === "event" && !team) {
      const { payload, opts } = hoodNudgeJob("events", String(doc._id));
      await this.jobs.enqueue(HOOD_NUDGE_JOB, payload, opts).catch((err: unknown) => this.logger.warn(`Event ${String(doc._id)}: nudge not queued: ${(err as Error).message}`));
    }
    if (card.fetchLater) this.fillLinkCard(doc, message, card.fetchLater);
    this.realtime.toHood(viewer.hoodId, "post.created", { id: String(doc._id) });
    this.realtime.toStaffCoalesced("console.changed", "needs-reply");
    return (await this.toViews([doc.toObject()], viewer))[0]!;
  }

  /**
   * The preview card a post's text gets: the first link's, when the page is already known (the composer
   * asked for it while the author typed). One not fetched yet comes back as `fetchLater`, for fillLinkCard:
   * a post never waits on someone else's website. Posts with photos or video don't get one.
   */
  async linkCard(message: string, mediaUrls: readonly string[], off: boolean, current?: LinkPreviewView): Promise<{ preview: LinkPreviewView | null; fetchLater?: string }> {
    const link = off || mediaUrls.length ? null : firstLink(message);
    if (!link) return { preview: null };
    if (current?.url === link) return { preview: current };
    const known = await this.links.cached(link);
    return known === undefined ? { preview: null, fetchLater: link } : { preview: known };
  }

  /** Fetches the card for a post that went up before its link's page was known, then refreshes the Hood's feeds. */
  fillLinkCard(post: { _id: unknown; neighborhoodId?: string | null }, message: string, link: string): void {
    void this.links
      .preview(link)
      .then(async (preview) => {
        if (!preview) return;
        // Only if the text is still the one it was fetched for, and the author hasn't removed the card meanwhile.
        const res = await this.posts.updateOne({ _id: String(post._id), message, linkPreviewOff: { $ne: true } }, { $set: { linkPreview: preview } }).exec();
        if (res.modifiedCount) this.changed(post);
      })
      .catch((err: Error) => this.logger.warn(`Link card for post ${String(post._id)} failed: ${err.message}`));
  }

  private findByClientId(authorUid: string, clientId: string) {
    return this.posts.findOne({ authorUid, clientId }).lean<FeedPost & { _id: Types.ObjectId }>().exec();
  }

  private validateMeta(meta: PostMeta) {
    if (meta.category === "event") {
      if (!meta.eventDate || !meta.eventLocation) throw new BadRequestException("Events need a date and a place.");
      // Not just the composer: an event can't be dated in the past (1 h grace) or more than a year ahead.
      const problem = eventDateProblem(new Date(meta.eventDate));
      if (problem) throw new BadRequestException(problem);
    }
    if (meta.category === "thanks" && !meta.thankedName) throw new BadRequestException("Say who you're thanking.");
    if (meta.category === "poll") {
      const p = meta.poll;
      if (!p || p.options.length < 2 || p.options.length > 4) throw new BadRequestException("Polls need 2 to 4 options.");
      const texts = p.options.map((o) => o.text.trim().toLowerCase());
      if (new Set(texts).size !== texts.length || new Set(p.options.map((o) => o.id)).size !== texts.length) {
        throw new BadRequestException("Poll options must be different.");
      }
      const days = (new Date(p.closesAt).getTime() - Date.now()) / (24 * HOUR);
      if (!(days > 0 && days <= 7.05)) throw new BadRequestException("Polls can run for up to 7 days.");
    }
    if (meta.priceNaira !== undefined && meta.priceNaira !== null && meta.priceNaira < 0) throw new BadRequestException("Price must be ₦0 or more.");
  }

  /** Contract §1: protect the red state — 1 urgent alert per user per 6 h, verified only. */
  private async assertUrgentAllowed(uid: string) {
    const recent = await this.posts.exists({ authorUid: uid, urgent: true, createdAt: { $gt: new Date(Date.now() - URGENT_PER_USER_HOURS * HOUR) } });
    if (recent) {
      throw new HttpException(`You can post one urgent alert every ${URGENT_PER_USER_HOURS} hours. Post it as a normal alert instead.`, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /**
   * The "alert.fanout" job: tell the alert's Hood about it, a page of neighbours at a time.
   *
   * Jobs can run more than once (a retry after a failure part-way, a takeover), so this must be
   * safe to repeat. Ordinary alerts are bundled per kind for 30 minutes (`groupKey`), which updates
   * a neighbour's unread notification in place; urgent ones carry a key per alert and neighbour
   * (`dedupeKey`), so a second write is skipped. Either way nobody is told twice.
   */
  async fanOutAlert(postId: string): Promise<void> {
    const p = await this.findRaw(postId);
    // Deleted or removed before anyone was told: there is nothing to announce.
    if (!p || p.category !== "alert" || !p.isActive || p.removedAt) return;
    const { message } = this.read(p);
    const urgent = Boolean(p.urgent);
    // From the post's own time, so every run of the job lands in the same bundle.
    const bucket = Math.floor((p.createdAt ?? new Date()).getTime() / (30 * 60_000));
    let after = "";
    for (;;) {
      const uids = await this.users.membersOfHoodPage(p.neighborhoodId, after, FANOUT_PAGE);
      if (!uids.length) break;
      await this.notifications.notify({
        uids,
        type: "alert",
        actorUid: p.authorUid,
        title: urgent ? `Urgent: ${p.alertCategory} alert nearby` : `New ${p.alertCategory} alert in your Hood`,
        body: message.slice(0, 140),
        href: `/p/${postId}`,
        category: urgent ? "urgent_alerts" : "alerts",
        groupKey: urgent ? undefined : `alert:${p.neighborhoodId}:${p.alertCategory}:${bucket}`,
        dedupeKey: urgent ? (uid) => `alert:${postId}:${uid}` : undefined,
      });
      after = uids[uids.length - 1]!;
      if (uids.length < FANOUT_PAGE) break;
    }
    // Everyone has the push now. Email is the slower second channel, for those who haven't seen it (nudges/).
    if (urgent) await this.jobs.enqueue(ALERT_EMAIL_JOB, { postId }, { dedupeKey: `${ALERT_EMAIL_JOB}:${postId}`, maxAttempts: 3 });
  }

  /**
   * GET /posts/neighborhood/:id — only the caller's own Hood (404 otherwise,
   * contract: "never from the client"). Cursor `before`, or legacy `skip`.
   */
  async feed(viewer: Viewer, hoodId: string, q: FeedQuery): Promise<PostView[]> {
    const staff = viewer.capabilities.includes("admin.access");
    // Home, or a secondary Hood they may read (contract §31).
    if (!staff && !viewer.readableHoodIds.includes(hoodId)) throw new NotFoundException("This neighbourhood isn't available.");
    const hidden = await this.users.hiddenAuthorsFor(viewer.uid);
    const filter: QueryFilter<FeedPost> = {
      neighborhoodId: hoodId,
      isActive: true,
      removedAt: null,
      authorDeactivated: { $ne: true },
      ...(q.category && { category: q.category }),
      ...(hidden.length && { authorUid: { $nin: hidden } }),
    };
    const re = searchRegex(q.q);
    // Older posts only have `content` (meta prefix + text); newer ones keep the plain text in `message`.
    if (re) filter.$or = [{ message: re }, { message: null, content: re }];
    const created: Record<string, Date> = {};
    if (q.before) created.$lt = new Date(q.before);
    if (q.since) created.$gte = new Date(q.since);
    if (Object.keys(created).length) filter.createdAt = created;

    // Pinned Hood Team posts sit on top of the first page and nowhere else, so paging never repeats
    // them. A search, a "since" refresh or a later page shows only ordinary posts in date order.
    const now = new Date();
    const firstPage = !q.before && !q.skip && !q.since && !re;
    const pinnedFilter = { ...filter, pinnedUntil: { $gt: now } };
    filter.$and = [{ $or: [{ pinnedUntil: null }, { pinnedUntil: { $lte: now } }] }];

    let query = this.posts.find(filter).sort({ createdAt: -1, _id: -1 });
    if (!q.before && q.skip) query = query.skip(q.skip);
    const [docs, pinned] = await Promise.all([
      query.limit(q.limit).lean<FeedPost[]>().exec(),
      firstPage ? this.posts.find(pinnedFilter).sort({ pinnedUntil: -1, createdAt: -1 }).limit(MAX_PINNED).lean<FeedPost[]>().exec() : [],
    ]);
    const own = await this.toViews([...pinned, ...docs], viewer);
    // A quiet Hood (its first page isn't full): what neighbours next door shared with Nearby Hoods or Anyone.
    if (!firstPage || q.category || hoodId !== viewer.hoodId || docs.length >= q.limit - 1) return own;
    return [...own, ...(await this.nearbyFill(viewer, hoodId, hidden, q.limit - 1 - docs.length))];
  }

  /**
   * Up to `room` recent posts from the Hoods around this one that their authors opened to Nearby Hoods or
   * Anyone (never alerts), newest first, marked with where they're from. Kept under a page so paging, which
   * follows the Hood's own posts, ends where it should.
   */
  private async nearbyFill(viewer: Viewer, hoodId: string, hidden: string[], room: number): Promise<PostView[]> {
    if (room <= 0) return [];
    // nearbyHoodIds includes the Hood itself: its own Anyone posts are already in the feed, once.
    const near = (await this.hoods.nearbyHoodIds(hoodId)).filter((id) => id !== hoodId);
    if (!near.length) return [];
    const docs = await this.posts
      .find({
        neighborhoodId: { $in: near },
        visibility: { $in: ["anyone", "nearby"] },
        category: { $ne: "alert" },
        multiHood: { $ne: true },
        isActive: true,
        removedAt: null,
        authorDeactivated: { $ne: true },
        createdAt: { $gte: new Date(Date.now() - NEARBY_FILL_DAYS * 86_400_000) },
        ...(hidden.length && { authorUid: { $nin: hidden } }),
      })
      .sort({ createdAt: -1 })
      .limit(room)
      .lean<FeedPost[]>()
      .exec();
    if (!docs.length) return [];
    const names = await this.hoods.findManyByIds([...new Set(docs.map((d) => d.neighborhoodId))]);
    const views = await this.toViews(docs, viewer);
    return views.map((v) => ({ ...v, pinned: undefined, nearby: { hoodId: v.neighborhoodId, hoodName: names.get(v.neighborhoodId)?.name ?? "a nearby neighbourhood" } }));
  }

  /**
   * An official post by the Hood Team in one Hood (hood-content: scheduled, activation plans, daily
   * prompts, staff compose). The same rules as any post (text limits, polls, events, the content
   * filter on the way in), plus an optional pin. Never reachable from POST /posts.
   */
  async createAsTeam(hoodId: string, dto: CreatePostDto, opts: TeamPostOptions = {}): Promise<PostView> {
    const hood = (await this.hoods.findManyByIds([hoodId])).get(hoodId);
    if (!hood) throw new NotFoundException("That neighbourhood doesn't exist.");
    if (dto.category === "alert" || dto.urgent) throw new BadRequestException("Safety alerts come from neighbours, not the Hood Team.");
    return this.create(hoodTeamViewer(hoodId), { ...dto, visibility: dto.visibility ?? "anyone" }, opts);
  }

  /** Pin or unpin a post (Hood Team posts only: neighbours' posts are never pinned over others). */
  async setPinned(id: string, until: Date | null): Promise<void> {
    const p = await this.findRaw(id);
    if (!p || !p.isActive || p.removedAt) throw new NotFoundException("Post not found.");
    if (p.source !== "team") throw new BadRequestException("Only Hood Team posts can be pinned.");
    await this.posts.updateOne({ _id: p._id }, { $set: { pinnedUntil: until } }).exec();
    this.changed(p);
  }

  /** Raw post for internal use (moderation context); no visibility rules. */
  async findRaw(id: string): Promise<(FeedPost & { _id: Types.ObjectId }) | null> {
    return Types.ObjectId.isValid(id) ? this.posts.findById(id).lean<FeedPost & { _id: Types.ObjectId }>().exec() : null;
  }

  /**
   * Load a post the viewer may act on, in their home Hood, or 404 (deleted, removed, other Hood,
   * blocked, or its author has deactivated). Everything that writes uses this.
   */
  loadVisible(viewer: Viewer, id: string): Promise<FeedPost & { _id: Types.ObjectId }> {
    return this.load(viewer, id, viewer.hoodId ? [viewer.hoodId] : []);
  }

  /**
   * Load a post the viewer may read in full: their own and followed Hoods (contract §31), or a post
   * whose audience includes them (domain/visibility.ts). 404 otherwise. For reading only.
   */
  async loadReadable(viewer: Viewer, id: string): Promise<FeedPost & { _id: Types.ObjectId }> {
    const p = await this.loadExisting(viewer, id);
    if ((await this.accessFor(viewer, p)).read !== "full") throw new NotFoundException("This post isn't available.");
    return p;
  }

  /**
   * Load a post the viewer may take part in (react, reply, save, follow): their own Hood, or a verified
   * neighbour in the post's audience (Anyone, or Nearby from a Hood next to it). 404 otherwise.
   */
  async loadForAudience(viewer: Viewer, id: string): Promise<FeedPost & { _id: Types.ObjectId }> {
    const p = await this.loadExisting(viewer, id);
    if (!(await this.accessFor(viewer, p)).takePart) throw new NotFoundException("This post isn't available.");
    return p;
  }

  /** What this viewer may see and do with this post (null = signed out). */
  async accessFor(viewer: Viewer | null, p: Pick<FeedPost, "neighborhoodId" | "visibility" | "category">): Promise<PostAccess> {
    const v = viewer ? { hoodId: viewer.hoodId, readableHoodIds: viewer.readableHoodIds, staff: viewer.capabilities.includes("admin.access") } : null;
    const needsNearby = p.visibility === "nearby" && Boolean(v?.hoodId) && !v?.staff && v?.hoodId !== p.neighborhoodId;
    return postAccess(v, p, needsNearby ? await this.hoods.nearbyHoodIds(p.neighborhoodId) : []);
  }

  /** The post exists, is live, and its author hasn't hidden it from this viewer (blocks either way). */
  private async loadExisting(viewer: Viewer, id: string): Promise<FeedPost & { _id: Types.ObjectId }> {
    const p = Types.ObjectId.isValid(id) ? await this.posts.findById(id).lean<FeedPost & { _id: Types.ObjectId }>().exec() : null;
    const staff = viewer.capabilities.includes("admin.access");
    if (!p || (!staff && (!p.isActive || p.removedAt || p.authorDeactivated))) throw new NotFoundException("This post isn't available.");
    if (!staff && (await this.users.hiddenAuthorsFor(viewer.uid)).includes(p.authorUid)) throw new NotFoundException("This post isn't available.");
    return p;
  }

  private async load(viewer: Viewer, id: string, hoodIds: string[]): Promise<FeedPost & { _id: Types.ObjectId }> {
    const p = Types.ObjectId.isValid(id) ? await this.posts.findById(id).lean<FeedPost & { _id: Types.ObjectId }>().exec() : null;
    const staff = viewer.capabilities.includes("admin.access");
    if (!p || (!staff && (!p.isActive || p.removedAt || p.authorDeactivated || !hoodIds.includes(p.neighborhoodId)))) {
      throw new NotFoundException("This post isn't available.");
    }
    if (!staff) {
      const hidden = await this.users.hiddenAuthorsFor(viewer.uid);
      if (hidden.includes(p.authorUid)) throw new NotFoundException("This post isn't available.");
    }
    return p;
  }

  /** Authors whose posts this viewer mustn't see (blocked either way); none for staff. */
  hiddenAuthors(viewer: Viewer): Promise<string[]> {
    return viewer.capabilities.includes("admin.access") ? Promise.resolve([]) : this.users.hiddenAuthorsFor(viewer.uid);
  }

  /**
   * Who chose to hear about this post: `followers` turned its notifications on, `muted` turned them
   * off (the author included). Everyone else gets the defaults (CommentsService decides those).
   */
  async notificationChoices(postId: string): Promise<{ followers: string[]; muted: Set<string> }> {
    const rows = await this.follows.find({ postId }).select({ uid: 1, on: 1 }).lean<Pick<PostFollow, "uid" | "on">[]>().exec();
    return { followers: rows.filter((r) => r.on).map((r) => r.uid), muted: new Set(rows.filter((r) => !r.on).map((r) => r.uid)) };
  }

  /**
   * GET /posts/:id. Outside the post's audience it comes back as a teaser (`access: "teaser"`): which
   * Hood, the topic, the counts, and nothing a neighbour wrote (no text, photos, names or place).
   */
  async get(viewer: Viewer, id: string): Promise<PostView> {
    const p = await this.loadExisting(viewer, id);
    const access = await this.accessFor(viewer, p);
    const [view] = await this.toViews([p], viewer);
    if (access.read === "full") return { ...view!, ...(!access.takePart && { access: "read_only" as const }) };
    return teaserView(view!, (await this.hoods.findManyByIds([p.neighborhoodId])).get(p.neighborhoodId)?.name);
  }

  /** Author delete (soft). 404 if not found/visible, 403 if not the author. */
  async delete(viewer: Viewer, id: string): Promise<void> {
    const p = await this.loadVisible(viewer, id);
    if (p.authorUid !== viewer.uid) throw new ForbiddenException("You can only delete your own posts.");
    await this.posts.updateOne({ _id: p._id }, { $set: { isActive: false } }).exec();
    this.realtime.toHood(p.neighborhoodId, "post.deleted", { id });
    this.realtime.toStaffCoalesced("console.changed", "needs-reply");
    await this.tellGoing(p);
  }

  /** An event came down before it ended: people who said they're going are told (event-reminders.service.ts). */
  private async tellGoing(p: Pick<FeedPost, "category" | "eventDate"> & { _id: unknown }, cancelled = false): Promise<void> {
    if (p.category !== "event" || !p.eventDate || hasEnded(p.eventDate)) return;
    await this.jobs.enqueue(EVENT_TAKEN_DOWN_JOB, { postId: String(p._id), cancelled });
  }

  /** PATCH /posts/:id/alert — author or staff (Hood Leads in a later phase). */
  async resolveAlert(viewer: Viewer, id: string, resolved: boolean): Promise<{ resolvedAt: string | null }> {
    const p = await this.loadVisible(viewer, id);
    if (p.category !== "alert") throw new BadRequestException("Only alerts can be resolved.");
    if (p.authorUid !== viewer.uid && !viewer.capabilities.includes("moderation.act")) throw new ForbiddenException("Only the person who posted it can mark it resolved.");
    const resolvedAt = resolved ? new Date() : null;
    await this.posts.updateOne({ _id: p._id }, { $set: { resolvedAt, resolvedBy: resolved ? viewer.uid : undefined } }).exec();
    this.changed(p);
    return { resolvedAt: resolvedAt?.toISOString() ?? null };
  }

  /**
   * Staff-only alert operations (contract §13.6). Takes the caller's session so the change commits with
   * its audit record; the caller announces it (PostsService.announce) once that has happened.
   */
  async staffAlertAction(id: string, action: "end" | "downgrade", actorUid: string, session?: ClientSession): Promise<void> {
    const set = action === "end" ? { resolvedAt: new Date(), resolvedBy: actorUid } : { urgent: false };
    const res = await this.posts.updateOne({ _id: id, category: "alert" }, { $set: set }, { session }).exec();
    if (!res.matchedCount) throw new NotFoundException("Alert not found.");
  }

  /** Take down Hood Team posts together (an event sent to many Hoods). Announce them once the change has committed. */
  async removeTeamPosts(ids: string[], actorUid: string, session?: ClientSession): Promise<void> {
    await this.posts.updateMany({ _id: { $in: ids }, source: "team", removedAt: null }, { $set: { removedAt: new Date(), removedBy: actorUid } }, { session }).exec();
  }

  /** Going and interested per post, for staff lists. */
  async rsvpTotals(ids: string[]): Promise<Map<string, { going: number; interested: number }>> {
    const rows = await this.rsvps.aggregate<{ _id: { postId: string; status: "going" | "interested" }; n: number }>([
      { $match: { postId: { $in: ids } } },
      { $group: { _id: { postId: "$postId", status: "$status" }, n: { $sum: 1 } } },
    ]);
    const out = new Map<string, { going: number; interested: number }>();
    for (const r of rows) {
      const t = out.get(r._id.postId) ?? { going: 0, interested: 0 };
      t[r._id.status] = r.n;
      out.set(r._id.postId, t);
    }
    return out;
  }

  async setRemoved(id: string, removed: boolean, actorUid: string, session?: ClientSession): Promise<void> {
    await this.posts
      .updateOne({ _id: id }, removed ? { $set: { removedAt: new Date(), removedBy: actorUid } } : { $set: { removedAt: null }, $unset: { removedBy: 1 } }, { session })
      .exec();
  }

  /**
   * Live update: something about this post changed (reactions, votes, RSVPs,
   * comment count, alert state). Coalesced, so a burst refetches once.
   */
  changed(post: { _id: unknown; neighborhoodId?: string | null }): void {
    this.realtime.toHoodCoalesced(post.neighborhoodId, "post.updated", { id: String(post._id) });
  }

  /** Live update after a change made without the post in hand (staff actions, moderation). */
  async announce(id: string, opts: { cancelled?: boolean } = {}): Promise<void> {
    const p = await this.findRaw(id);
    if (!p) return;
    if (!p.isActive || p.removedAt) {
      this.realtime.toHood(p.neighborhoodId, "post.deleted", { id });
      this.realtime.toStaffCoalesced("console.changed", "needs-reply");
      await this.tellGoing(p, opts.cancelled);
    } else this.changed(p);
  }

  incCommentCount(id: string, by: number, session?: ClientSession) {
    return this.posts.updateOne({ _id: id }, { $inc: { commentCount: by } }, { session }).exec();
  }

  /** Embed author cards, Hood names, viewer's reaction, poll results and event RSVPs (no N+1). */
  async toViews(docs: (FeedPost & { _id?: unknown })[], viewer: Viewer): Promise<PostView[]> {
    if (!docs.length) return [];
    const ids = docs.map((d) => String(d._id));
    const [authors, mine, polls, rsvps, aspects, saved, choices] = await Promise.all([
      // A neighbour never receives a deactivated author's post at all; staff do, and need to know whose it is.
      this.users.authorCards(docs.map((d) => d.authorUid), { forStaff: viewer.capabilities.includes("admin.access") }),
      this.reactions.find({ postId: { $in: ids }, uid: viewer.uid }).lean<Reaction[]>().exec(),
      this.pollResultsFor(docs.filter((d) => d.poll), viewer.uid),
      this.rsvpSummariesFor(docs.filter((d) => this.read(d).meta.category === "event"), viewer.uid),
      this.storage.aspectRatios(docs.flatMap((d) => d.mediaUrls ?? [])),
      this.saves.find({ uid: viewer.uid, postId: { $in: ids } }).select({ postId: 1 }).lean<Pick<SavedPost, "postId">[]>().exec(),
      this.follows.find({ uid: viewer.uid, postId: { $in: ids } }).select({ postId: 1, on: 1 }).lean<Pick<PostFollow, "postId" | "on">[]>().exec(),
    ]);
    const savedIds = new Set(saved.map((r) => r.postId));
    const choice = new Map(choices.map((r) => [r.postId, r.on]));
    const hoods = await this.hoods.findManyByIds([...new Set([...authors.values()].map((a) => a.neighborhoodId).filter(Boolean) as string[])]);
    const myReaction = new Map(mine.map((r) => [r.postId, r.type]));

    return docs.map((d) => {
      const id = String(d._id);
      const { message, meta } = this.read(d);
      const a = authors.get(d.authorUid);
      const counts = d.reactionCounts ?? {};
      return {
        _id: id,
        authorUid: d.authorUid,
        author: {
          uid: d.authorUid,
          displayName: a?.displayName ?? "Neighbour",
          photoURL: a?.photoURL,
          neighborhoodName: a?.neighborhoodId ? hoods.get(a.neighborhoodId)?.name : undefined,
          ...(a?.kind && { kind: a.kind }),
          ...(a?.staff && { staff: true }),
          ...(a?.badge && { badge: a.badge }),
        },
        neighborhoodId: d.neighborhoodId,
        type: d.type,
        content: d.content,
        message,
        category: meta.category,
        alertCategory: meta.alertCategory,
        urgent: Boolean(meta.urgent),
        eventDate: meta.eventDate,
        eventLocation: meta.eventLocation,
        thankedName: meta.thankedName,
        priceNaira: meta.priceNaira,
        poll: meta.poll,
        pollResults: polls.get(id),
        rsvp: rsvps.get(id),
        visibility: meta.visibility ?? "neighbourhood",
        ...(d.pinnedUntil && d.pinnedUntil.getTime() > Date.now() && { pinned: true }),
        ...(d.source === "team" && { source: "team" as const }),
        mediaUrls: d.mediaUrls ?? [],
        mediaAspects: (d.mediaUrls ?? []).map((url) => aspects.get(url) ?? null),
        // A site blocked after the post went up loses its card straight away.
        ...(d.linkPreview && !d.linkPreviewOff && !d.mediaUrls?.length && linkAllowed(d.linkPreview.url) && { linkPreview: d.linkPreview }),
        likes: [],
        reactionCounts: counts,
        reactionTotal: Object.values(counts).reduce((n, c) => n + (c ?? 0), 0),
        myReaction: myReaction.get(id) ?? null,
        commentCount: d.commentCount ?? 0,
        shareCount: d.shareCount ?? 0,
        saved: savedIds.has(id),
        following: choice.get(id) ?? d.authorUid === viewer.uid,
        editedAt: d.editedAt?.toISOString() ?? null,
        commentsDisabled: Boolean(d.commentsDisabled),
        activeUntil: d.activeUntil?.toISOString(),
        resolvedAt: d.resolvedAt?.toISOString() ?? null,
        ...(meta.category === "alert" && d.location?.coordinates?.length === 2 && { location: { lat: d.location.coordinates[1], lng: d.location.coordinates[0], ...(d.locationLabel && { label: d.locationLabel }) } }),
        isActive: d.isActive,
        createdAt: (d.createdAt ?? new Date()).toISOString(),
        updatedAt: (d.updatedAt ?? d.createdAt ?? new Date()).toISOString(),
      };
    });
  }

  async pollResultsFor(docs: (FeedPost & { _id?: unknown })[], uid: string): Promise<Map<string, PollResults>> {
    const out = new Map<string, PollResults>();
    if (!docs.length) return out;
    const ids = docs.map((d) => String(d._id));
    const [tallies, mine] = await Promise.all([
      this.votes.aggregate<{ _id: { postId: string; optionId: string }; n: number }>([
        { $match: { postId: { $in: ids } } },
        { $group: { _id: { postId: "$postId", optionId: "$optionId" }, n: { $sum: 1 } } },
      ]),
      this.votes.find({ postId: { $in: ids }, uid }).lean<PollVote[]>().exec(),
    ]);
    for (const d of docs) {
      const id = String(d._id);
      const counts: Record<string, number> = Object.fromEntries((d.poll?.options ?? []).map((o) => [o.id, 0]));
      for (const t of tallies) if (t._id.postId === id && t._id.optionId in counts) counts[t._id.optionId] = t.n;
      out.set(id, {
        postId: id,
        counts,
        total: Object.values(counts).reduce((a, b) => a + b, 0),
        myVote: mine.find((m) => m.postId === id)?.optionId ?? null,
        closed: d.poll ? Date.now() >= new Date(d.poll.closesAt).getTime() : true,
      });
    }
    return out;
  }

  /** RSVP counts and the viewer's own answer for a set of events: two queries, however many events. */
  async rsvpSummariesFor(docs: (FeedPost & { _id?: unknown })[], uid: string): Promise<Map<string, RsvpSummary>> {
    const out = new Map<string, RsvpSummary>();
    if (!docs.length) return out;
    const ids = docs.map((d) => String(d._id));
    const [tallies, mine] = await Promise.all([
      this.rsvps.aggregate<{ _id: { postId: string; status: "going" | "interested" }; n: number }>([
        { $match: { postId: { $in: ids } } },
        { $group: { _id: { postId: "$postId", status: "$status" }, n: { $sum: 1 } } },
      ]),
      this.rsvps.find({ postId: { $in: ids }, uid }).lean<Rsvp[]>().exec(),
    ]);
    const count = (postId: string, status: "going" | "interested") => tallies.find((t) => t._id.postId === postId && t._id.status === status)?.n ?? 0;
    for (const d of docs) {
      const id = String(d._id);
      const eventDate = this.read(d).meta.eventDate;
      out.set(id, {
        postId: id,
        goingCount: count(id, "going"),
        interestedCount: count(id, "interested"),
        myStatus: mine.find((m) => m.postId === id)?.status ?? null,
        ended: hasEnded(eventDate ? new Date(eventDate) : undefined),
      });
    }
    return out;
  }

  isUrgentLive(p: Pick<FeedPost, "urgent" | "createdAt" | "resolvedAt">): boolean {
    return Boolean(p.urgent && !p.resolvedAt && p.createdAt && Date.now() - p.createdAt.getTime() < URGENT_WINDOW_HOURS * HOUR);
  }
}

/** A post seen from outside its audience: the shape stays the same, everything a neighbour wrote is gone. */
export function teaserView(v: PostView, hoodName: string | undefined): PostView {
  return {
    ...v,
    access: "teaser",
    author: { uid: "", displayName: hoodName ? `A neighbour in ${hoodName}` : "A neighbour", neighborhoodName: hoodName, ...(v.author.kind && { kind: v.author.kind, uid: v.author.uid, displayName: v.author.displayName, photoURL: v.author.photoURL }) },
    authorUid: v.author.kind === "team" ? v.authorUid : "",
    content: "",
    message: "",
    thankedName: undefined,
    eventLocation: undefined,
    priceNaira: undefined,
    poll: undefined,
    pollResults: undefined,
    rsvp: undefined,
    mediaUrls: [],
    mediaAspects: [],
    location: undefined,
    myReaction: null,
    saved: false,
    following: false,
  };
}
