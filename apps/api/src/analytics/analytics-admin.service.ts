import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Types, type Connection } from "mongoose";
import { retention } from "../activity/activity-rules";
import { AuditService } from "../audit/audit.service";
import { addDays, lagosDay } from "../engagement/domain/streak";
import type { Viewer } from "../shared/auth/viewer";
import { AnalyticsService } from "./analytics.service";
import { AudienceService, type Audience } from "./audience.service";
import { CohortsService } from "./cohorts.service";
import { ANALYTICS_EVENTS, funnel, isDerived, type AnalyticsEventName, type DerivedEvent } from "./domain/events";
import { findings } from "./domain/findings";
import { analyseSessions, dwellTimes, LEFT, type FlowEvent, type FlowSession } from "./domain/flows";

const TZ = "Africa/Lagos";
const PLATFORMS = ["web", "android", "ios"] as const;
type Platform = (typeof PLATFORMS)[number];
export type Breakdown = "none" | "platform" | "hood" | "appVersion" | "category";
const BREAKDOWN_FIELD: Record<Exclude<Breakdown, "none">, string> = { platform: "platform", hood: "hoodId", appVersion: "appVersion", category: "category" };
const TIMELINE_LIMIT = 500;
/** Sessions read for flows and findings: enough for a clear picture, bounded so a busy month can't run away. */
const MAX_SESSIONS = 50_000;
/** The tap grid: 12 columns across, rows of 80 px down the page, the last row holding everything lower. */
const TAP_COLS = 12;
const TAP_ROW_PX = 80;
const TAP_MAX_ROWS = 40;

const note = (a: Scoped) => ({ everyone: a.everyone, left: a.left, ...(a.cohort && { cohort: a.cohort }) });
/** Whose figures: everyone or neighbours only, and optionally one saved group (cohort). */
export interface Scope {
  everyone: boolean;
  cohort?: string;
}
type Scoped = Audience & { only?: string[]; cohort?: { id: string; name: string; size: number } };
/** The uid filter for a scope: never the left-out accounts, and only the group's people if one is chosen. */
const who = (a: Scoped) => (a.only ? { $nin: a.uids, $in: a.only } : { $nin: a.uids });
const startOf = (day: string) => new Date(`${day}T00:00:00+01:00`);
const dayOf = (field: string) => ({ $dateToString: { format: "%Y-%m-%d", date: `$${field}`, timezone: TZ } });

/**
 * Admin → Analytics (§59): trends, funnels, retention and screens over the events AnalyticsService records,
 * plus sign-ups, verifications and visits from the records already kept. Everything leaves out the
 * accounts AudienceService names unless `everyone` is asked for.
 */
/** A dead tap recorded before taps were named. */
const DEAD_UNNAMED = "Nothing there (dead tap)";

@Injectable()
export class AnalyticsAdminService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly audience: AudienceService,
    private readonly analytics: AnalyticsService,
    private readonly audit: AuditService,
    private readonly cohorts: CohortsService,
  ) {}

  private async scope(scope: Scope): Promise<Scoped> {
    const a = await this.audience.get(scope.everyone);
    if (!scope.cohort) return a;
    const c = await this.cohorts.members(scope.cohort);
    const left = new Set(a.uids);
    // The size counts the same people as the figures: without staff, test and demo accounts unless "everyone".
    return { ...a, only: c.uids, cohort: { id: c.id, name: c.name, size: c.uids.filter((u) => !left.has(u)).length } };
  }

  private col(name: string) {
    return this.connection.collection(name);
  }

  private period(days: number, now: Date) {
    const today = lagosDay(now);
    const since = addDays(today, -(days - 1));
    return { today, since, sinceAt: startOf(since), list: Array.from({ length: days }, (_, i) => addDays(since, i)) };
  }

  async overview(days: number, scope: Scope, now = new Date()) {
    await this.analytics.flush();
    const a = await this.scope(scope);
    const { today, since, sinceAt, list } = this.period(days, now);
    const notUs = { uid: who(a) };
    const activity = this.col("daily_activity");
    const [perDay, perPlatform, wau, mau, signedUp, verified, top, versions, first] = await Promise.all([
      activity.aggregate<{ _id: string; n: number }>([{ $match: { day: { $gte: since }, ...notUs } }, { $group: { _id: "$day", n: { $sum: 1 } } }]).toArray(),
      activity.aggregate<{ _id: { day: string; p: Platform }; n: number }>([{ $match: { day: { $gte: since }, ...notUs } }, { $unwind: "$platforms" }, { $group: { _id: { day: "$day", p: "$platforms" }, n: { $sum: 1 } } }]).toArray(),
      activity.distinct("uid", { day: { $gte: addDays(today, -6) }, ...notUs }),
      activity.distinct("uid", { day: { $gte: addDays(today, -29) }, ...notUs }),
      this.col("users").countDocuments({ createdAt: { $gte: sinceAt }, purgedAt: null, ...notUs }),
      this.col("users").countDocuments({ verifiedAt: { $gte: sinceAt }, verificationStatus: "verified", purgedAt: null, ...notUs }),
      this.col("analytics_events")
        .aggregate<{ _id: string; count: number; people: number }>([
          { $match: { day: { $gte: since }, ...notUs } },
          { $group: { _id: "$name", count: { $sum: 1 }, people: { $addToSet: "$uid" } } },
          { $project: { count: 1, people: { $size: "$people" } } },
          { $sort: { count: -1 } },
        ])
        .toArray(),
      this.col("analytics_events")
        .aggregate<{ _id: string; people: number }>([
          { $match: { day: { $gte: since }, appVersion: { $exists: true }, ...notUs } },
          { $sort: { at: 1 } },
          // Each person once, on the version they used last.
          { $group: { _id: "$uid", v: { $last: "$appVersion" } } },
          { $group: { _id: "$v", people: { $sum: 1 } } },
          { $sort: { people: -1 } },
          { $limit: 12 },
        ])
        .toArray(),
      this.col("analytics_events").find({}).sort({ at: 1 }).limit(1).project<{ day: string }>({ day: 1 }).toArray(),
    ]);
    const byDay = new Map(perDay.map((r) => [r._id, r.n]));
    const platforms = new Map<string, Record<Platform, number>>();
    for (const r of perPlatform) {
      const row = platforms.get(r._id.day) ?? { web: 0, android: 0, ios: 0 };
      if ((PLATFORMS as readonly string[]).includes(r._id.p)) row[r._id.p] = r.n;
      platforms.set(r._id.day, row);
    }
    return {
      audience: note(a),
      days: list.map((day) => ({ day, active: byDay.get(day) ?? 0, platforms: platforms.get(day) ?? { web: 0, android: 0, ios: 0 } })),
      dau: byDay.get(today) ?? 0,
      wau: wau.length,
      mau: mau.length,
      signedUp,
      verified,
      topEvents: top.filter((t) => (ANALYTICS_EVENTS as readonly string[]).includes(t._id)).map((t) => ({ event: t._id as AnalyticsEventName, count: t.count, people: t.people })),
      appVersions: versions.map((v) => ({ version: v._id, people: v.people })),
      since: first[0]?.day ?? null,
    };
  }

  /** Each person's times for an event in the period (for funnels): derived events from their own records. */
  private async times(event: AnalyticsEventName, sinceAt: Date, a: Scoped): Promise<Map<string, number[]>> {
    const notUs = { uid: who(a) };
    const out = new Map<string, number[]>();
    const add = (uid: string, at: Date | undefined) => {
      if (!at) return;
      const list = out.get(uid) ?? [];
      list.push(at.getTime());
      out.set(uid, list);
    };
    if (event === "signed_up" || event === "verified") {
      const field = event === "signed_up" ? "createdAt" : "verifiedAt";
      const rows = await this.col("users").find({ [field]: { $gte: sinceAt }, purgedAt: null, ...notUs }).project<{ uid: string; createdAt?: Date; verifiedAt?: Date }>({ uid: 1, [field]: 1 }).toArray();
      for (const r of rows) add(r.uid, event === "signed_up" ? r.createdAt : r.verifiedAt);
    } else if (event === "active") {
      const rows = await this.col("daily_activity").find({ firstAt: { $gte: sinceAt }, ...notUs }).project<{ uid: string; firstAt: Date }>({ uid: 1, firstAt: 1 }).toArray();
      for (const r of rows) add(r.uid, r.firstAt);
    } else {
      const rows = await this.col("analytics_events")
        .aggregate<{ _id: string; at: Date[] }>([{ $match: { name: event, at: { $gte: sinceAt }, ...notUs } }, { $group: { _id: "$uid", at: { $push: "$at" } } }])
        .toArray();
      for (const r of rows) for (const at of r.at) add(r._id, at);
    }
    return out;
  }

  async trend(event: AnalyticsEventName, days: number, breakdown: Breakdown, scope: Scope, now = new Date()) {
    await this.analytics.flush();
    const a = await this.scope(scope);
    const { since, sinceAt, list } = this.period(days, now);
    const notUs = { uid: who(a) };
    let perDay: { _id: string; count: number; people: number }[];
    let groups: { _id: string | null; count: number; people: number }[] = [];
    if (event === "signed_up" || event === "verified") {
      const field = event === "signed_up" ? "createdAt" : "verifiedAt";
      perDay = await this.col("users")
        .aggregate<{ _id: string; count: number; people: number }>([
          { $match: { [field]: { $gte: sinceAt }, purgedAt: null, ...(event === "verified" && { verificationStatus: "verified" }), ...notUs } },
          { $group: { _id: dayOf(field), count: { $sum: 1 } } },
          { $addFields: { people: "$count" } },
        ])
        .toArray();
    } else if (event === "active") {
      perDay = await this.col("daily_activity")
        .aggregate<{ _id: string; count: number; people: number }>([{ $match: { day: { $gte: since }, ...notUs } }, { $group: { _id: "$day", count: { $sum: 1 } } }, { $addFields: { people: "$count" } }])
        .toArray();
      if (breakdown === "platform") {
        groups = await this.col("daily_activity")
          .aggregate<{ _id: string; count: number; people: number }>([
            { $match: { day: { $gte: since }, ...notUs } },
            { $unwind: "$platforms" },
            { $group: { _id: "$platforms", count: { $sum: 1 }, people: { $addToSet: "$uid" } } },
            { $project: { count: 1, people: { $size: "$people" } } },
          ])
          .toArray();
      }
    } else {
      const match = { name: event, day: { $gte: since }, ...notUs };
      perDay = await this.col("analytics_events")
        .aggregate<{ _id: string; count: number; people: number }>([{ $match: match }, { $group: { _id: "$day", count: { $sum: 1 }, people: { $addToSet: "$uid" } } }, { $project: { count: 1, people: { $size: "$people" } } }])
        .toArray();
      if (breakdown !== "none") {
        groups = await this.col("analytics_events")
          .aggregate<{ _id: string | null; count: number; people: number }>([
            { $match: match },
            { $group: { _id: `$${BREAKDOWN_FIELD[breakdown]}`, count: { $sum: 1 }, people: { $addToSet: "$uid" } } },
            { $project: { count: 1, people: { $size: "$people" } } },
            { $sort: { count: -1 } },
            { $limit: 25 },
          ])
          .toArray();
      }
    }
    const [total] = isDerived(event) && event !== "active"
      ? [{ count: perDay.reduce((s, r) => s + r.count, 0), people: perDay.reduce((s, r) => s + r.people, 0) }]
      : await this.distinctTotal(event, since, notUs);
    const byDay = new Map(perDay.map((r) => [r._id, r]));
    return {
      audience: note(a),
      event,
      days: list.map((day) => ({ day, count: byDay.get(day)?.count ?? 0, people: byDay.get(day)?.people ?? 0 })),
      total: total ?? { count: 0, people: 0 },
      breakdown: await this.labelled(breakdown, groups),
    };
  }

  /** Events and different people over the whole period (a person active on two days is one person). */
  private async distinctTotal(event: AnalyticsEventName, since: string, notUs: Record<string, unknown>) {
    const [col, match] = event === "active" ? ["daily_activity", { day: { $gte: since }, ...notUs }] : ["analytics_events", { name: event, day: { $gte: since }, ...notUs }];
    return this.col(col as string)
      .aggregate<{ count: number; people: number }>([{ $match: match }, { $group: { _id: null, count: { $sum: 1 }, people: { $addToSet: "$uid" } } }, { $project: { _id: 0, count: 1, people: { $size: "$people" } } }])
      .toArray();
  }

  private async labelled(breakdown: Breakdown, groups: { _id: string | null; count: number; people: number }[]) {
    const names = new Map<string, string>();
    if (breakdown === "hood") {
      const ids = groups.map((g) => g._id).filter((id): id is string => !!id && /^[a-f0-9]{24}$/i.test(id));
      const hoods = await this.col("neighborhoods").find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }).project<{ _id: unknown; name: string }>({ name: 1 }).toArray();
      for (const h of hoods) names.set(String(h._id), h.name);
    }
    const PLATFORM_LABEL: Record<string, string> = { web: "Web", android: "Android app", ios: "iPhone app" };
    return groups.map((g) => {
      const key = g._id ?? "none";
      const label = g._id === null ? "Not recorded" : breakdown === "platform" ? (PLATFORM_LABEL[key] ?? key) : breakdown === "hood" ? (names.get(key) ?? "A Hood no longer listed") : key.replace(/_/g, " ");
      return { key, label, count: g.count, people: g.people };
    });
  }

  async funnel(steps: AnalyticsEventName[], days: number, withinDays: number, scope: Scope, now = new Date()) {
    if (steps.length < 2 || steps.length > 6) throw new BadRequestException("A funnel has 2 to 6 steps.");
    await this.analytics.flush();
    const a = await this.scope(scope);
    const { sinceAt } = this.period(days, now);
    const times = await Promise.all(steps.map((s) => this.times(s, sinceAt, a)));
    const counts = funnel(times, withinDays * 86_400_000);
    return { audience: note(a), withinDays, steps: steps.map((event, i) => ({ event, people: counts[i]! })) };
  }

  /** Of the people who signed up each week, how many did `returnEvent` in each week after. */
  async retention(returnEvent: AnalyticsEventName, weeks: number, scope: Scope, now = new Date()) {
    await this.analytics.flush();
    const a = await this.scope(scope);
    const today = lagosDay(now);
    const from = addDays(today, -7 * (weeks + 1));
    const notUs = { uid: who(a) };
    const joined = (
      await this.col("users")
        .aggregate<{ uid: string; day: string }>([{ $match: { createdAt: { $gte: startOf(from) }, purgedAt: null, ...notUs } }, { $project: { _id: 0, uid: 1, day: dayOf("createdAt") } }])
        .toArray()
    );
    const uids = joined.map((j) => j.uid);
    const source =
      returnEvent === "active"
        ? { col: "daily_activity", match: { uid: { $in: uids }, day: { $gte: from } } }
        : { col: "analytics_events", match: { uid: { $in: uids }, name: returnEvent, day: { $gte: from } } };
    if (returnEvent === "signed_up" || returnEvent === "verified") throw new BadRequestException("Choose something people do again, like opening myHoodora or posting.");
    const rows = await this.col(source.col).aggregate<{ _id: string; days: string[] }>([{ $match: source.match }, { $group: { _id: "$uid", days: { $addToSet: "$day" } } }]).toArray();
    const first = await this.col(source.col).find(returnEvent === "active" ? {} : { name: returnEvent }).sort({ day: 1 }).limit(1).project<{ day: string }>({ day: 1 }).toArray();
    const cohorts = retention(joined, new Map(rows.map((r) => [r._id, r.days])), { today, trackedSince: first[0]?.day ?? null, weeks });
    return { audience: note(a), returnEvent, cohorts };
  }

  /** Every session in the period, its events in order (screens, session starts and pauses). */
  private async sessions(since: string, a: Scoped): Promise<FlowSession[]> {
    const rows = await this.col("analytics_events")
      .aggregate<{ _id: string; platform?: string; events: FlowEvent[] }>(
        [
          { $match: { name: { $in: ["screen_view", "app_open", "session_pause"] }, day: { $gte: since }, sessionId: { $exists: true }, uid: who(a) } },
          { $sort: { sessionId: 1, at: 1 } },
          { $group: { _id: "$sessionId", platform: { $first: "$platform" }, events: { $push: { name: "$name", screen: "$screen", at: { $toLong: "$at" } } } } },
          { $limit: MAX_SESSIONS },
        ],
        { allowDiskUse: true },
      )
      .toArray();
    return rows.map((r) => ({ platform: r.platform, events: r.events.map((e) => ({ ...e, at: Number(e.at) })) }));
  }

  async screens(days: number, scope: Scope, now = new Date()) {
    await this.analytics.flush();
    const a = await this.scope(scope);
    const { since } = this.period(days, now);
    const match = { name: "screen_view", day: { $gte: since }, uid: who(a) };
    const [screens, sessions] = await Promise.all([
      this.col("analytics_events")
        .aggregate<{ _id: string; views: number; people: number; platforms: { k: string; n: number }[] }>([
          { $match: match },
          { $group: { _id: { s: "$screen", p: "$platform" }, views: { $sum: 1 }, people: { $addToSet: "$uid" } } },
          { $group: { _id: "$_id.s", views: { $sum: "$views" }, people: { $push: "$people" }, platforms: { $push: { k: "$_id.p", n: "$views" } } } },
          { $project: { views: 1, platforms: 1, people: { $size: { $reduce: { input: "$people", initialValue: [], in: { $setUnion: ["$$value", "$$this"] } } } } } },
          { $sort: { views: -1 } },
          { $limit: 50 },
        ])
        .toArray(),
      this.sessions(since, a),
    ]);
    const flow = analyseSessions(sessions);
    const byScreen = new Map(flow.screens.map((f) => [f.screen, f]));
    return {
      audience: note(a),
      screens: screens.map((s) => {
        const f = byScreen.get(s._id ?? "/");
        return {
          screen: s._id ?? "/",
          views: s.views,
          people: s.people,
          platforms: Object.fromEntries(s.platforms.map((p) => [p.k, p.n])),
          medianMs: f?.medianMs ?? 0,
          totalMs: f?.totalMs ?? 0,
          timed: f?.timed ?? 0,
          entries: f?.entries ?? 0,
          leaves: f?.leaves ?? 0,
        };
      }),
      sessions: flow.sessions,
      byPlatform: flow.byPlatform,
    };
  }

  /**
   * Taps on a screen (from people who said yes): the buttons and links hit most, with rage taps (three or
   * more fast taps in one spot) and taps on nothing, and where taps land on a grid. `view`: phone, tablet
   * or desktop, since a page is laid out differently on each.
   */
  async taps(days: number, scope: Scope, screen: string | undefined, view: string | undefined, now = new Date()) {
    await this.analytics.flush();
    const a = await this.scope(scope);
    const { since } = this.period(days, now);
    const base = { name: "tap", day: { $gte: since }, uid: who(a) };
    const screens = await this.col("analytics_events")
      .aggregate<{ _id: string; taps: number; rage: number; dead: number }>([
        { $match: base },
        { $group: { _id: "$screen", taps: { $sum: 1 }, rage: { $sum: { $cond: ["$rage", 1, 0] } }, dead: { $sum: { $cond: ["$dead", 1, 0] } } } },
        { $sort: { taps: -1 } },
        { $limit: 50 },
      ])
      .toArray();
    // Dead ends: taps on things that did nothing, on every screen, most first (what was tapped, never its words).
    const deadEnds = await this.col("analytics_events")
      .aggregate<{ _id: { screen: string; target: string | null }; taps: number; people: string[] }>([
        { $match: { ...base, dead: true } },
        { $group: { _id: { screen: "$screen", target: "$target" }, taps: { $sum: 1 }, people: { $addToSet: "$uid" } } },
        { $sort: { taps: -1, "_id.screen": 1, "_id.target": 1 } },
        { $limit: 20 },
      ])
      .toArray();
    const focus = screen ?? screens[0]?._id;
    // Phone, tablet and computer pages are laid out differently, so the map shows one at a time: the most tapped unless chosen.
    const views = focus
      ? (await this.col("analytics_events").aggregate<{ _id: string; n: number }>([{ $match: { ...base, screen: focus } }, { $group: { _id: "$view", n: { $sum: 1 } } }, { $sort: { n: -1 } }]).toArray()).filter((v) => v._id)
      : [];
    const shown = view ?? views[0]?._id;
    const match = { ...base, screen: focus, ...(shown && { view: shown }) };
    const [targets, cells] = focus
      ? await Promise.all([
          this.col("analytics_events")
            .aggregate<{ _id: string | null; taps: number; people: string[]; rage: number; dead: number }>([
              // The app keeps positions only, so its taps have no name: they count on the map, not in this list.
              { $match: { ...match, $or: [{ target: { $exists: true } }, { dead: true }] } },
              { $group: { _id: { $ifNull: ["$target", null] }, taps: { $sum: 1 }, people: { $addToSet: "$uid" }, rage: { $sum: { $cond: ["$rage", 1, 0] } }, dead: { $sum: { $cond: ["$dead", 1, 0] } } } },
              { $sort: { taps: -1 } },
              { $limit: 30 },
            ])
            .toArray(),
          this.col("analytics_events")
            .aggregate<{ _id: { c: number; r: number }; n: number; rage: number }>([
              { $match: { ...match, x: { $exists: true }, y: { $exists: true } } },
              { $group: { _id: { c: { $min: [TAP_COLS - 1, { $floor: { $multiply: ["$x", TAP_COLS] } }] }, r: { $floor: { $divide: ["$y", TAP_ROW_PX] } } }, n: { $sum: 1 }, rage: { $sum: { $cond: ["$rage", 1, 0] } } } },
            ])
            .toArray(),
        ])
      : [[], []];
    return {
      audience: note(a),
      screens: screens.map((s) => ({ screen: s._id ?? "/", taps: s.taps, rage: s.rage, dead: s.dead })),
      deadEnds: deadEnds.map((d) => ({ screen: d._id.screen ?? "/", target: d._id.target ?? DEAD_UNNAMED, taps: d.taps, people: d.people.length })),
      focus: focus
        ? {
            screen: focus,
            view: (shown as "phone" | "tablet" | "desktop" | undefined) ?? null,
            views: views.map((v) => ({ view: v._id, taps: v.n })),
            targets: targets.map((t) => ({ target: t._id ?? DEAD_UNNAMED, taps: t.taps, people: t.people.length, rage: t.rage, dead: t.dead })),
            grid: { cols: TAP_COLS, rowPx: TAP_ROW_PX, cells: cells.map((c) => ({ col: c._id.c, row: Math.min(c._id.r, TAP_MAX_ROWS - 1), taps: c.n, rage: c.rage })) },
          }
        : null,
    };
  }

  /** Paths between screens: the most common steps, and for one screen where people came from and went next. */
  async flows(days: number, scope: Scope, screen: string | undefined, now = new Date()) {
    await this.analytics.flush();
    const a = await this.scope(scope);
    const { since } = this.period(days, now);
    const flow = analyseSessions(await this.sessions(since, a));
    const focus = screen ?? flow.screens[0]?.screen;
    const row = flow.screens.find((f) => f.screen === focus);
    return {
      audience: note(a),
      screens: flow.screens.slice(0, 50).map((f) => f.screen),
      paths: flow.paths.filter((p) => p.to !== LEFT).slice(0, 25),
      focus: focus
        ? {
            screen: focus,
            views: row?.views ?? 0,
            entries: row?.entries ?? 0,
            leaves: row?.leaves ?? 0,
            medianMs: row?.medianMs ?? 0,
            cameFrom: flow.paths.filter((p) => p.to === focus).slice(0, 10).map((p) => ({ screen: p.from, count: p.count })),
            wentTo: flow.paths.filter((p) => p.from === focus).slice(0, 10).map((p) => ({ screen: p.to, count: p.count })),
          }
        : null,
    };
  }

  /** Plain-words findings from the figures (domain/findings.ts): screens, paths, platforms, the sign-up funnel and coming back. */
  async findings(days: number, scope: Scope, now = new Date()) {
    await this.analytics.flush();
    const a = await this.scope(scope);
    const { since } = this.period(days, now);
    const [sessions, funnelResult, back] = await Promise.all([
      this.sessions(since, a),
      this.funnel(["signed_up", "verified", "post_created"], days, 7, scope, now),
      this.retention("active", 3, scope, now),
    ]);
    const flow = analyseSessions(sessions);
    const done = back.cohorts.filter((c) => c.returned[0] !== null && c.returned[0] !== undefined && c.joined > 0);
    const share = (c: (typeof done)[number]) => (c.returned[0] ?? 0) / c.joined;
    const latest = done.at(-1);
    const previous = done.at(-2);
    return {
      audience: note(a),
      findings: findings({
        screens: flow.screens,
        sessions: flow.sessions,
        byPlatform: flow.byPlatform,
        paths: flow.paths,
        funnel: funnelResult.steps.map((s) => ({ label: s.event === "signed_up" ? "Signed up" : s.event === "verified" ? "Verified" : "Posted", people: s.people })),
        weekOneReturn: latest && previous ? { latest: share(latest), previous: share(previous), joined: latest.joined } : null,
      }),
    };
  }

  /** One person's activity, newest first. Owner and admins only (the controller checks); every look is audited. */
  async timeline(actor: Viewer, uid: string, reason: string, days: number) {
    const user = await this.col("users").findOne<{ uid: string; displayName?: string; neighborhoodId?: string; role: string; testAccount?: boolean; createdAt?: Date; verifiedAt?: Date; lastSeenAt?: Date }>({ uid, purgedAt: null });
    if (!user) throw new NotFoundException("No account with that id.");
    await this.audit.record(actor, "analytics_timeline_view", { type: "user", id: uid, label: user.displayName ?? uid }, { reason });
    await this.analytics.flush();
    const sinceAt = new Date(Date.now() - days * 86_400_000);
    const [events, activeDays, hood] = await Promise.all([
      this.col("analytics_events").find({ uid, at: { $gte: sinceAt } }).sort({ at: -1 }).limit(TIMELINE_LIMIT).toArray(),
      this.col("daily_activity").countDocuments({ uid, lastAt: { $gte: sinceAt } }),
      user.neighborhoodId && /^[a-f0-9]{24}$/i.test(user.neighborhoodId)
        ? this.col("neighborhoods").findOne<{ name: string }>({ _id: new Types.ObjectId(user.neighborhoodId) }, { projection: { name: 1 } })
        : Promise.resolve(null),
    ]);
    const derived: { at: Date; event: DerivedEvent }[] = [
      ...(user.createdAt && user.createdAt >= sinceAt ? [{ at: user.createdAt, event: "signed_up" as const }] : []),
      ...(user.verifiedAt && user.verifiedAt >= sinceAt ? [{ at: user.verifiedAt, event: "verified" as const }] : []),
    ];
    const dwell = dwellTimes(events.map((e) => ({ name: e.name as string, at: (e.at as Date).getTime(), sessionId: e.sessionId as string | undefined })));
    const rows = [
      ...events.map((e, i) => ({
        at: e.at as Date,
        ...(dwell.has(i) && { ms: dwell.get(i)! }),
        event: e.name as AnalyticsEventName,
        platform: e.platform as Platform,
        ...(e.screen && { screen: e.screen as string }),
        ...(e.category && { category: e.category as string }),
        ...(e.appVersion && { appVersion: e.appVersion as string }),
        ...(e.sessionId && { session: (e.sessionId as string).slice(-8) }),
        ...(e.target && { target: e.target as string }),
        ...(e.rage && { rage: true }),
        ...(e.dead && { dead: true }),
        ...(e.consent && { consent: e.consent as string }),
      })),
      ...derived,
    ].sort((x, y) => y.at.getTime() - x.at.getTime());
    return {
      person: {
        uid,
        displayName: user.displayName ?? "Neighbour",
        hood: hood?.name ?? null,
        role: user.role,
        testAccount: user.testAccount === true,
        joinedAt: user.createdAt?.toISOString() ?? null,
        lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
      },
      activeDays,
      events: rows.map((r) => ({ ...r, at: r.at.toISOString() })),
    };
  }
}
