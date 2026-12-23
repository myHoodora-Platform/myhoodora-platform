import { Body, Controller, Get, Global, Headers, HttpCode, Module, Param, Post, Query } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { MongooseModule } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsMongoId, IsNumber, IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { Can } from "../shared/authz/can.decorator";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { ApiNotFound, ApiStandardErrors } from "../shared/http/api-docs";
import { AnalyticsAdminService, type Breakdown } from "./analytics-admin.service";
import { AnalyticsInterceptor } from "./analytics.interceptor";
import { AnalyticsEvent, AnalyticsEventSchema, AnalyticsService } from "./analytics.service";
import { AudienceService } from "./audience.service";
import { AnalyticsConsent, AnalyticsConsentSchema, ConsentService, type UsageChoice } from "./consent.service";
import { AnalyticsChart, AnalyticsChartSchema, ChartsController, ChartsService } from "./charts";
import { CohortsController } from "./cohorts.controller";
import { AnalyticsCohort, AnalyticsCohortSchema, CohortsService } from "./cohorts.service";
import { ANALYTICS_EVENTS, CLIENT_EVENTS, VIEWS, eventTime, type AnalyticsEventName, type ClientEvent } from "./domain/events";

class ClientEventDto {
  @IsIn(CLIENT_EVENTS) name!: ClientEvent;
  /** The route pattern ("/p/[id]"); a real address is turned into one. */
  @IsOptional() @IsString() @MaxLength(300) screen?: string;
  @IsOptional() @IsISO8601() at?: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/) sessionId!: string;
  @IsOptional() @IsString() @MaxLength(40) appVersion?: string;
  /** Taps only: what was hit (a button's name or "link /path"; cleaned again here), where, and how. */
  @IsOptional() @IsString() @MaxLength(120) target?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1) x?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(200_000) y?: number;
  @IsOptional() @IsIn(VIEWS) view?: (typeof VIEWS)[number];
  @IsOptional() @IsBoolean() rage?: boolean;
  @IsOptional() @IsBoolean() dead?: boolean;
}

class ConsentDto {
  @IsIn(["granted", "denied"]) choice!: UsageChoice;
  /** The analytics policy version the person answered under (ANALYTICS_POLICY_VERSION). */
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) policy!: string;
  @IsIn(["card", "settings", "sync"]) via!: "card" | "settings" | "sync";
  /** When they answered, if before signing in (sync); otherwise now. */
  @IsOptional() @IsISO8601() at?: string;
}

class ConsentPeopleQuery {
  @IsOptional() @IsIn(["granted", "denied"]) choice?: UsageChoice;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
  @IsOptional() @IsIn(["true", "false"]) everyone?: string;
}

class ClientEventsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ClientEventDto) events!: ClientEventDto[];
}

const EVERYONE = ["true", "false"];
const scopeOf = (q: { everyone?: string; cohort?: string }) => ({ everyone: q.everyone === "true", ...(q.cohort && { cohort: q.cohort }) });
class PeriodQuery {
  /** A saved group's id: only its people (§59). */
  @IsOptional() @IsMongoId() cohort?: string;
  /** Days back, today included (default 30). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(395) days?: number;
  /** "true": count staff, test accounts and demo Hoods too. */
  @IsOptional() @IsIn(EVERYONE) everyone?: string;
}

class TrendQuery extends PeriodQuery {
  @IsIn(ANALYTICS_EVENTS) event!: AnalyticsEventName;
  @IsOptional() @IsIn(["none", "platform", "hood", "appVersion", "category"]) breakdown?: Breakdown;
}

class FunnelQuery extends PeriodQuery {
  /** Comma-separated events, 2 to 6, in order. */
  @Transform(({ value }) => (typeof value === "string" ? value.split(",").map((s) => s.trim()).filter(Boolean) : value))
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @IsIn(ANALYTICS_EVENTS, { each: true })
  steps!: AnalyticsEventName[];
  /** Each person has this many days from their first step to finish (default 7). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) within?: number;
}

class RetentionQuery {
  @IsOptional() @IsMongoId() cohort?: string;
  /** What counts as coming back (default: opening myHoodora). */
  @IsOptional() @IsIn(ANALYTICS_EVENTS) event?: AnalyticsEventName;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(26) weeks?: number;
  @IsOptional() @IsIn(EVERYONE) everyone?: string;
}

class FlowsQuery extends PeriodQuery {
  /** A screen pattern, e.g. "/for-sale/[id]" (default: the most viewed). */
  @IsOptional() @IsString() @MaxLength(120) screen?: string;
}

class TapsQuery extends PeriodQuery {
  @IsOptional() @IsString() @MaxLength(120) screen?: string;
  @IsOptional() @IsIn(VIEWS) view?: (typeof VIEWS)[number];
}

class TimelineQuery {
  /** Why staff are looking (a support ticket, a report): kept in the audit log. */
  @IsString() @Length(5, 200) reason!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(395) days?: number;
}

/** Screen views and session starts from the web and the app, sent only after the person said yes. */
@ApiTags("analytics")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Controller("analytics")
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly consent: ConsentService,
  ) {}

  @Post("consent")
  @Throttle({ medium: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Log a yes or no to \"Help improve myHoodora\" (a repeat of the same answer isn't logged again)" })
  async recordConsent(@CurrentViewer() viewer: Viewer, @Body() body: ConsentDto, @Headers("user-agent") userAgent: string | undefined) {
    const at = body.at ? eventTime(body.at, new Date()) : undefined;
    return this.consent.record(viewer, { choice: body.choice, policy: body.policy, via: body.via, at }, userAgent);
  }

  @Post("events")
  @HttpCode(204)
  @Throttle({ medium: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: "Record screen views and session starts (up to 50). Only sent by the web and the app after a yes to usage analytics" })
  @ApiNoContentResponse()
  record(@CurrentViewer() viewer: Viewer, @Body() body: ClientEventsDto, @Headers("user-agent") userAgent: string | undefined) {
    this.analytics.client(viewer, body.events, userAgent);
  }
}

/** Admin → Analytics (§59). Figures for any staff; one person's timeline for owner and admins, audited. */
@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("admin.access")
@Controller("admin/analytics")
export class AnalyticsAdminController {
  constructor(
    private readonly admin: AnalyticsAdminService,
    private readonly consent: ConsentService,
  ) {}

  @Get("consent")
  @ApiOperation({ summary: "How many said yes or no to \"Help improve myHoodora\" (latest answer per person), by platform and per day" })
  consentSummary(@Query() q: PeriodQuery) {
    return this.consent.summary(q.everyone === "true");
  }

  @Get("consent/people")
  @Can("analytics.person")
  @ApiOperation({ summary: "Who said no (or yes), latest answer first. Owner and admins" })
  consentPeople(@Query() q: ConsentPeopleQuery) {
    return this.consent.people(q.choice ?? "denied", q.page ?? 1, q.pageSize ?? 25, q.everyone === "true");
  }

  @Get("overview")
  @ApiOperation({ summary: "Active people per day and platform, DAU/WAU/MAU, sign-ups, verifications, top events and app versions (?days, ?everyone)" })
  overview(@Query() q: PeriodQuery) {
    return this.admin.overview(q.days ?? 30, scopeOf(q));
  }

  @Get("trend")
  @ApiOperation({ summary: "One event per day: how many times and how many people, optionally split by platform, Hood, app version or post category" })
  trend(@Query() q: TrendQuery) {
    return this.admin.trend(q.event, q.days ?? 30, q.breakdown ?? "none", scopeOf(q));
  }

  @Get("funnel")
  @ApiOperation({ summary: "How many people did each step in order, each within ?within days of their first step" })
  funnel(@Query() q: FunnelQuery) {
    return this.admin.funnel(q.steps, q.days ?? 30, q.within ?? 7, scopeOf(q));
  }

  @Get("retention")
  @ApiOperation({ summary: "Of the people who signed up each week, how many came back (or did ?event) in each week after" })
  retention(@Query() q: RetentionQuery) {
    return this.admin.retention(q.event ?? "active", q.weeks ?? 8, scopeOf(q));
  }

  @Get("screens")
  @ApiOperation({ summary: "The most viewed screens (from people who said yes to usage analytics), and screens per session" })
  screens(@Query() q: PeriodQuery) {
    return this.admin.screens(q.days ?? 30, scopeOf(q));
  }

  @Get("flows")
  @ApiOperation({ summary: "Paths between screens: the most common steps, and for ?screen where people came from and went next (or left)" })
  flows(@Query() q: FlowsQuery) {
    return this.admin.flows(q.days ?? 30, scopeOf(q), q.screen);
  }

  @Get("taps")
  @ApiOperation({ summary: "Taps on a screen: the buttons and links hit most, rage taps, taps on nothing, and a grid of where taps land (?screen, ?view=phone|tablet|desktop)" })
  taps(@Query() q: TapsQuery) {
    return this.admin.taps(q.days ?? 30, scopeOf(q), q.screen, q.view);
  }

  @Get("findings")
  @ApiOperation({ summary: "Plain-words findings worked out from the figures by fixed rules: where visits end, screens left in seconds, platforms, the sign-up funnel, coming back" })
  findings(@Query() q: PeriodQuery) {
    return this.admin.findings(q.days ?? 30, scopeOf(q));
  }

  @Get("people/:uid")
  @Can("analytics.person")
  @ApiOperation({ summary: "One person's activity, newest first, for a support or abuse case. Owner and admins only; ?reason is required and every look is in the audit log" })
  @ApiNotFound("Account")
  timeline(@CurrentViewer() viewer: Viewer, @Param("uid") uid: string, @Query() q: TimelineQuery) {
    return this.admin.timeline(viewer, uid, q.reason.trim(), q.days ?? 30);
  }
}

/**
 * Product analytics (§59). Global: AudienceService is the one definition of who the admin's figures are
 * about, used by every figure.
 */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AnalyticsEvent.name, schema: AnalyticsEventSchema },
      { name: AnalyticsConsent.name, schema: AnalyticsConsentSchema },
      { name: AnalyticsCohort.name, schema: AnalyticsCohortSchema },
      { name: AnalyticsChart.name, schema: AnalyticsChartSchema },
    ]),
  ],
  controllers: [AnalyticsController, AnalyticsAdminController, CohortsController, ChartsController],
  providers: [AnalyticsService, AnalyticsAdminService, AudienceService, ConsentService, CohortsService, ChartsService, { provide: APP_INTERCEPTOR, useClass: AnalyticsInterceptor }],
  exports: [AnalyticsService, AudienceService, CohortsService],
})
export class AnalyticsModule {}
