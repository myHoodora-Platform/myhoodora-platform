import { timingSafeEqual } from "node:crypto";
import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Injectable, Module, Post, Query, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiExcludeController, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Model } from "mongoose";
import { lagosDay } from "../engagement/domain/streak";
import { Neighborhood, NeighborhoodSchema, type NeighborhoodDocument } from "../hoods/schemas/hood.schema";
import { Public } from "../shared/auth/public.decorator";
import { Can } from "../shared/authz/can.decorator";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { NoRateLimit } from "../shared/throttle/throttle.guards";

/** What the web server's address lookup made of an address (contract §47, §48, §49). */
export const LOOKUP_OUTCOMES = ["street", "area", "city", "not_found", "timeout", "error"] as const;
export type LookupOutcome = (typeof LOOKUP_OUTCOMES)[number];

/** How long a day's counts are kept. */
const KEEP_DAYS = 180;
const DAY_MS = 86_400_000;

/** One per Lagos day, outcome, city and area. Never the street: only what the log line already has. */
@Schema({ collection: "lookup_outcome_counts" })
export class LookupOutcomeCount {
  @Prop({ required: true }) day!: string;
  @Prop({ required: true, enum: LOOKUP_OUTCOMES }) outcome!: LookupOutcome;
  /** Lower case, single spaces: "Magodo GRA" and "magodo  gra" count together. */
  @Prop({ required: true }) cityKey!: string;
  @Prop({ required: true }) areaKey!: string;
  /** As first typed, for showing. */
  @Prop({ required: true }) city!: string;
  @Prop({ required: true }) area!: string;
  @Prop({ default: 0 }) n!: number;
  @Prop({ required: true }) expiresAt!: Date;
}
export const LookupOutcomeCountSchema = SchemaFactory.createForClass(LookupOutcomeCount);
LookupOutcomeCountSchema.index({ day: 1, outcome: 1, cityKey: 1, areaKey: 1 }, { unique: true });
LookupOutcomeCountSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

class LookupOutcomeDto {
  @IsIn(LOOKUP_OUTCOMES) outcome!: LookupOutcome;
  @IsString() @MaxLength(100) city!: string;
  @IsString() @MaxLength(100) area!: string;
}

class HoodByNameQuery {
  @IsString() @MaxLength(100) name!: string;
  @IsString() @MaxLength(100) city!: string;
}

/** An open, real Hood whose name is what someone typed as their area, in the city they typed. */
export interface HoodPlace {
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

class LookupOutcomesQuery {
  /** Days back, today included (default 30, at most 180). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(KEEP_DAYS) days?: number;
}

export interface LookupOutcomeReport {
  days: number;
  /** The first Lagos day counted. */
  since: string;
  totals: Record<LookupOutcome, number>;
  /** Neither the street nor the area found, most first (top 50). `hood`: a Hood has exactly this name. */
  notFound: { city: string; area: string; n: number; hood: { id: string; name: string; city: string } | null }[];
  /** Of the not-found lookups, how many were for a Hood's name: the case for area suggestions (Step 6). */
  notFoundHoodNames: number;
  /** The area was found but not the street, most first (top 20): where street data is thin. */
  streetMissed: { city: string; area: string; n: number }[];
}

@Injectable()
export class LookupOutcomesService {
  constructor(
    @InjectModel(LookupOutcomeCount.name) private readonly counts: Model<LookupOutcomeCount>,
    @InjectModel(Neighborhood.name) private readonly hoods: Model<NeighborhoodDocument>,
  ) {}

  async count(input: { outcome: LookupOutcome; city: string; area: string }, now = new Date()): Promise<void> {
    const day = lagosDay(now);
    const city = input.city.trim().replace(/\s+/g, " ");
    const area = input.area.trim().replace(/\s+/g, " ");
    await this.counts
      .updateOne(
        { day, outcome: input.outcome, cityKey: key(city), areaKey: key(area) },
        { $inc: { n: 1 }, $setOnInsert: { city, area, expiresAt: new Date(Date.parse(day) + KEEP_DAYS * DAY_MS) } },
        { upsert: true },
      )
      .exec();
  }

  /**
   * Our own Hood by the name someone typed as their area, before the geocoder is believed: it may not
   * know the place ("Masifa", Ogbomoso) or know another of that name. Open and real (no store-review
   * demo Hoods), and in the city they typed. Null otherwise.
   */
  async hoodByName(name: string, city: string): Promise<HoodPlace | null> {
    const exact = (s: string) => new RegExp(`^\\s*${key(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")}\\s*$`, "i");
    const hood = await this.hoods
      .findOne({ name: exact(name), city: exact(city), $or: [{ status: "active" }, { status: { $exists: false }, isActive: { $ne: false } }], reviewDemo: { $ne: true }, "location.coordinates.1": { $exists: true } }, { name: 1, location: 1, radiusMeters: 1 })
      .lean<{ name: string; location: { coordinates: [number, number] }; radiusMeters: number }>()
      .exec();
    return hood ? { name: hood.name, lng: hood.location.coordinates[0], lat: hood.location.coordinates[1], radiusMeters: hood.radiusMeters } : null;
  }

  async report(days = 30, now = new Date()): Promise<LookupOutcomeReport> {
    const since = lagosDay(new Date(now.getTime() - (days - 1) * DAY_MS));
    const rows = await this.counts.find({ day: { $gte: since } }).lean<LookupOutcomeCount[]>().exec();
    const totals = Object.fromEntries(LOOKUP_OUTCOMES.map((o) => [o, 0])) as Record<LookupOutcome, number>;
    const byPlace = (outcome: LookupOutcome) => {
      const places = new Map<string, { city: string; area: string; n: number; areaKey: string }>();
      for (const r of rows) {
        if (r.outcome !== outcome) continue;
        const id = `${r.cityKey}|${r.areaKey}`;
        const place = places.get(id) ?? { city: r.city, area: r.area, n: 0, areaKey: r.areaKey };
        place.n += r.n;
        places.set(id, place);
      }
      return [...places.values()].sort((a, b) => b.n - a.n || a.area.localeCompare(b.area));
    };
    for (const r of rows) totals[r.outcome] += r.n;

    const missing = byPlace("not_found");
    // Hood names are unique, so a not-found area that is one names exactly one Hood (any city).
    const hoods = await this.hoods
      .find({ status: { $ne: "archived" } }, { name: 1, city: 1 })
      .lean<{ _id: unknown; name: string; city: string }[]>()
      .exec();
    const hoodByName = new Map(hoods.map((h) => [key(h.name), { id: String(h._id), name: h.name, city: h.city }]));
    const notFound = missing.map(({ areaKey, ...p }) => ({ ...p, hood: hoodByName.get(areaKey) ?? null }));
    return {
      days,
      since,
      totals,
      notFound: notFound.slice(0, 50),
      notFoundHoodNames: notFound.filter((p) => p.hood).reduce((sum, p) => sum + p.n, 0),
      streetMissed: byPlace("area")
        .slice(0, 20)
        .map(({ city, area, n }) => ({ city, area, n })),
    };
  }
}

/**
 * The web server reports each address lookup's outcome here (contract §49). Only it can: it sends the
 * shared LOOKUP_OUTCOMES_KEY, compared in constant time. No key set on the API: 503, nothing counted.
 */
@ApiExcludeController()
@Controller("internal/lookup-outcomes")
export class InternalLookupOutcomesController {
  constructor(
    private readonly outcomes: LookupOutcomesService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @NoRateLimit()
  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  async count(@Headers("x-lookup-key") given: string | undefined, @Body() body: LookupOutcomeDto): Promise<void> {
    checkLookupKey(this.config, given);
    await this.outcomes.count(body);
  }
}

/** The web server's key (LOOKUP_OUTCOMES_KEY), compared in constant time. Not set on the API: 503. */
function checkLookupKey(config: ConfigService, given: string | undefined): void {
  const expected = config.get<string>("lookups.outcomesKey");
  if (!expected) throw new ServiceUnavailableException("Lookups aren't set up.");
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException("Not allowed.");
}

/**
 * For the web server's address lookup only (same key): our Hood with the typed area's name, so a Hood we
 * already have is never "not found". A Hood's centre isn't public (hoods.controller.ts), so this isn't either.
 */
@ApiExcludeController()
@Controller("internal/hood-by-name")
export class InternalHoodByNameController {
  constructor(
    private readonly outcomes: LookupOutcomesService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @NoRateLimit()
  @Get()
  async find(@Headers("x-lookup-key") given: string | undefined, @Query() q: HoodByNameQuery): Promise<{ hood: HoodPlace | null }> {
    checkLookupKey(this.config, given);
    return { hood: await this.outcomes.hoodByName(q.name, q.city) };
  }
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("verification.review")
@Controller("admin/lookup-outcomes")
export class AdminLookupOutcomesController {
  constructor(private readonly outcomes: LookupOutcomesService) {}

  @Get()
  @ApiOperation({ summary: "What the address lookup found, by outcome, with the areas it couldn't find (?days, default 30)" })
  report(@Query() q: LookupOutcomesQuery): Promise<LookupOutcomeReport> {
    return this.outcomes.report(q.days ?? 30);
  }
}

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LookupOutcomeCount.name, schema: LookupOutcomeCountSchema },
      { name: Neighborhood.name, schema: NeighborhoodSchema },
    ]),
  ],
  controllers: [InternalLookupOutcomesController, InternalHoodByNameController, AdminLookupOutcomesController],
  providers: [LookupOutcomesService],
})
export class LookupOutcomesModule {}
