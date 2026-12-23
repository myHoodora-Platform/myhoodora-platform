import { Controller, Get, Injectable, Module, Query } from "@nestjs/common";
import { AudienceService } from "../analytics/audience.service";
import { InjectConnection } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Connection, Types } from "mongoose";
import { ACTIVATED } from "../dashboards/dashboard-rules";
import { Can } from "../shared/authz/can.decorator";
import { ApiStandardErrors } from "../shared/http/api-docs";

/** Hoods by how many neighbours they have: the edges of each bucket (the last is "and up"). */
const BUCKETS = [
  { label: "None", min: 0, max: 0 },
  { label: "1", min: 1, max: 1 },
  { label: "2 to 4", min: 2, max: 4 },
  { label: "5 to 9", min: 5, max: 9 },
  { label: "10 to 24", min: 10, max: 24 },
  { label: "25 or more", min: 25, max: Infinity },
] as const;

const TOP_HOODS = 15;
const EMPTY_LISTED = 100;

export interface PlaceSpread {
  /** Open Hoods there. */
  hoods: number;
  /** Of those, how many have at least one neighbour. */
  withNeighbours: number;
  neighbours: number;
}

export interface HoodSpread {
  hoods: {
    /** Open Hoods, the store reviewers' demo Hoods left out. */
    open: number;
    withNeighbours: number;
    empty: number;
    /** With at least ACTIVATED.neighbours (5) neighbours: the activation dashboard's bar for people. */
    activated: number;
  };
  /** The activation dashboard's bar, for the label. */
  activatedAt: number;
  neighbours: {
    /** Verified, not closed: the neighbours counted everywhere below. */
    verified: number;
    /** Of those, in a Hood that's paused or archived now. */
    inClosedHoods: number;
    /** Of those, with no Hood at all (staff accounts, for example). */
    withoutHood: number;
  };
  /** Everyone signed up and not closed, by where they are with verification. They add up to the total. */
  people: {
    total: number;
    verified: number;
    /** Asked for review or to join a Hood: waiting for staff. */
    pendingReview: number;
    /** Tried to verify, and the check didn't place them (outside coverage, or a refused move). */
    failed: number;
    /** Signed up and never tried to verify. */
    neverTried: number;
    rejected: number;
  };
  /** Requests to join a Hood that staff haven't answered, by the Hood asked for, most first (top 20). */
  joinRequests: { total: number; byHood: { id: string; name: string; city: string; requests: number }[] };
  /** Share of neighbours (in open Hoods) in the 5 biggest Hoods, 0 to 1; and the median Hood's count. */
  concentration: { top5Share: number; medianPerHood: number };
  buckets: { label: string; hoods: number }[];
  /** Most neighbours first. A Hood with no state is under "Not set". */
  byState: (PlaceSpread & { state: string })[];
  byCity: (PlaceSpread & { city: string; state: string })[];
  topHoods: { id: string; name: string; city: string; neighbours: number }[];
  /** Open Hoods nobody has joined yet, by city then name (the first 100; `hoods.empty` has the count). */
  emptyHoods: { id: string; name: string; city: string; state: string }[];
}

type HoodRow = { _id: Types.ObjectId; name: string; city?: string; state?: string; status?: string; isActive?: boolean };

@Injectable()
export class HoodSpreadService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly audience: AudienceService,
  ) {}

  private col(name: string) {
    return this.connection.db!.collection(name);
  }

  /** Where neighbours are right now: by Hood, city and state (contract §50). Counted as the activation dashboard counts them. */
  async spread(everyone = false): Promise<HoodSpread & { audience: { everyone: boolean; left: { staff: number; test: number; demo: number } } }> {
    // People only: not closed, and not system accounts such as the Hood Team's. Staff and test accounts are left out too (§59); demo Hoods always are.
    const a = await this.audience.get(everyone);
    const people = { purgedAt: null, deactivatedAt: null, provider: { $ne: "system" }, uid: { $nin: a.uids } };
    const [hoods, perHood, statuses, requests] = await Promise.all([
      // Open, real places: rows from before migration 002 have isActive instead of status.
      this.col("neighborhoods")
        .find({ $or: [{ status: "active" }, { status: { $exists: false }, isActive: { $ne: false } }], reviewDemo: { $ne: true } })
        .project<HoodRow>({ name: 1, city: 1, state: 1 })
        .toArray(),
      this.col("users")
        .aggregate<{ _id: string | null; n: number }>([{ $match: { ...people, verificationStatus: "verified" } }, { $group: { _id: "$neighborhoodId", n: { $sum: 1 } } }])
        .toArray(),
      this.col("users")
        .aggregate<{ _id: { status: string | null; tried: boolean }; n: number }>([
          { $match: people },
          { $group: { _id: { status: "$verificationStatus", tried: { $gt: [{ $size: { $ifNull: ["$verificationAttempts", []] } }, 0] } }, n: { $sum: 1 } } },
        ])
        .toArray(),
      this.col("users")
        .aggregate<{ _id: string; name: string; n: number }>([
          { $match: { ...people, verificationStatus: "pending_review", "requestedHood.id": { $type: "string" } } },
          { $group: { _id: "$requestedHood.id", name: { $first: "$requestedHood.name" }, n: { $sum: 1 } } },
        ])
        .toArray(),
    ]);

    const counts = new Map(perHood.map((r) => [String(r._id), r.n]));
    const open = hoods.map((h) => ({ id: String(h._id), name: h.name, city: h.city?.trim() || "Not set", state: h.state?.trim() || "Not set", neighbours: counts.get(String(h._id)) ?? 0 }));
    const openIds = new Set(open.map((h) => h.id));
    const verified = perHood.reduce((sum, r) => sum + r.n, 0);
    const inOpen = open.reduce((sum, h) => sum + h.neighbours, 0);
    const tally = { verified: 0, pendingReview: 0, failed: 0, neverTried: 0, rejected: 0 };
    for (const { _id, n } of statuses) {
      if (_id.status === "verified") tally.verified += n;
      else if (_id.status === "pending_review") tally.pendingReview += n;
      else if (_id.status === "rejected") tally.rejected += n;
      // "unverified" (or missing, on the oldest accounts): split by whether they ever tried.
      else if (_id.tried) tally.failed += n;
      else tally.neverTried += n;
    }
    const hoodById = new Map(open.map((h) => [h.id, h]));

    const place = <K extends string>(keyOf: (h: (typeof open)[number]) => K) => {
      const by = new Map<K, PlaceSpread & { sample: (typeof open)[number] }>();
      for (const h of open) {
        const k = keyOf(h);
        const p = by.get(k) ?? { hoods: 0, withNeighbours: 0, neighbours: 0, sample: h };
        p.hoods += 1;
        p.withNeighbours += h.neighbours > 0 ? 1 : 0;
        p.neighbours += h.neighbours;
        by.set(k, p);
      }
      return [...by.entries()].sort((a, b) => b[1].neighbours - a[1].neighbours || b[1].hoods - a[1].hoods || a[0].localeCompare(b[0]));
    };

    const sizes = open.map((h) => h.neighbours).sort((a, b) => b - a);
    const median = sizes.length ? (sizes.length % 2 ? sizes[(sizes.length - 1) / 2]! : (sizes[sizes.length / 2 - 1]! + sizes[sizes.length / 2]!) / 2) : 0;
    const empty = open.filter((h) => h.neighbours === 0).sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name));

    return {
      audience: { everyone: a.everyone, left: a.left },
      hoods: {
        open: open.length,
        withNeighbours: open.length - empty.length,
        empty: empty.length,
        activated: open.filter((h) => h.neighbours >= ACTIVATED.neighbours).length,
      },
      activatedAt: ACTIVATED.neighbours,
      neighbours: {
        verified,
        // Verified into a Hood that isn't open now (paused or archived)...
        inClosedHoods: perHood.filter((r) => r._id != null && r._id !== "" && !openIds.has(String(r._id))).reduce((sum, r) => sum + r.n, 0),
        // ...or into none at all.
        withoutHood: perHood.filter((r) => r._id == null || r._id === "").reduce((sum, r) => sum + r.n, 0),
      },
      people: { total: Object.values(tally).reduce((a, b) => a + b, 0), ...tally },
      joinRequests: {
        total: requests.reduce((sum, r) => sum + r.n, 0),
        byHood: requests
          .map((r) => ({ id: String(r._id), name: hoodById.get(String(r._id))?.name ?? r.name, city: hoodById.get(String(r._id))?.city ?? "Not set", requests: r.n }))
          .sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name))
          .slice(0, 20),
      },
      concentration: { top5Share: inOpen ? sizes.slice(0, 5).reduce((a, b) => a + b, 0) / inOpen : 0, medianPerHood: median },
      buckets: BUCKETS.map((b) => ({ label: b.label, hoods: sizes.filter((n) => n >= b.min && n <= b.max).length })),
      byState: place((h) => h.state).map(([state, { sample: _sample, ...p }]) => ({ state, ...p })),
      byCity: place((h) => `${h.city}|${h.state}`).map(([, { sample, ...p }]) => ({ city: sample.city, state: sample.state, ...p })),
      topHoods: [...open]
        .filter((h) => h.neighbours > 0)
        .sort((a, b) => b.neighbours - a.neighbours || a.name.localeCompare(b.name))
        .slice(0, TOP_HOODS)
        .map(({ id, name, city, neighbours }) => ({ id, name, city, neighbours })),
      emptyHoods: empty.slice(0, EMPTY_LISTED).map(({ id, name, city, state }) => ({ id, name, city, state })),
    };
  }
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("admin.access")
@Controller("admin/insights/spread")
export class HoodSpreadController {
  constructor(private readonly spread: HoodSpreadService) {}

  @Get()
  @ApiOperation({ summary: "Where neighbours are now: Hoods with and without neighbours, and the spread by Hood, city and state" })
  get(@Query("everyone") everyone?: string) {
    return this.spread.spread(everyone === "true");
  }
}

@Module({
  controllers: [HoodSpreadController],
  providers: [HoodSpreadService],
})
export class HoodSpreadModule {}
