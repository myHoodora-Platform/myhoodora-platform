import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsMongoId,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  MaxLength,
  Matches,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { ALERT_CATEGORIES, APP_VERSION_PATTERN, HOODORA_AI_TARGETS, MAX_ANALYTICS_REASK_DAYS, REPORT_REASONS } from "../platform/platform-settings.schema";
import { POST_CATEGORIES } from "../posts/domain/post-meta";
import { ACCOUNT_STATUSES, ROLES, VERIFICATION_STATUSES } from "../shared/authz/roles";
import { PageQuery } from "../shared/http/pagination";
import { MAX_REQUIRE_AFTER_DAYS } from "../platform/app-version-rules";
import { MAX_BLOCKED_TERM_LENGTH, MAX_BLOCKED_TERMS } from "../moderation/content-filter";
import { MAX_BLOCKED_SITES } from "../moderation/blocked-sites";
import { HOOD_STATUSES, NIGERIAN_STATES } from "../hoods/schemas/hood.schema";
import { TARGET_TYPES } from "../moderation/moderation-registry";
import { CASE_STATUSES, MODERATION_ACTIONS } from "../moderation/moderation.schemas";
import { BROADCAST_CHANNELS, BROADCAST_PLACES, type BroadcastChannel } from "./broadcast-rules";

const boolean = ({ value }: { value: unknown }) => value === true || value === "true";

export class AdminReportQuery extends PageQuery {
  @IsOptional() @IsIn([...CASE_STATUSES, "active", "all"]) status?: (typeof CASE_STATUSES)[number] | "active" | "all";
  @IsOptional() @IsIn(TARGET_TYPES) type?: (typeof TARGET_TYPES)[number];
  @IsOptional() @IsIn(REPORT_REASONS) reason?: (typeof REPORT_REASONS)[number];
  @IsOptional() @IsMongoId() hoodId?: string;
  @IsOptional() @IsString() @MaxLength(128) authorUid?: string;
  @IsOptional() @IsIn(["high", "medium", "low"]) severity?: "high" | "medium" | "low";
}

export class DecisionDto {
  @IsIn(MODERATION_ACTIONS) action!: (typeof MODERATION_ACTIONS)[number];
  @IsString() @Length(2, 200) reason!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsInt() @Min(1) @Max(30) restrictDays?: number;
}

export class AuditQueryDto extends PageQuery {
  @IsOptional() @IsString() @MaxLength(128) actorUid?: string;
  @IsOptional() @IsString() @MaxLength(40) action?: string;
  @IsOptional() @IsString() @MaxLength(40) targetType?: string;
}

export class NeighbourQueryDto extends PageQuery {
  @IsOptional() @IsMongoId() hoodId?: string;
  @IsOptional() @IsIn(VERIFICATION_STATUSES) verification?: (typeof VERIFICATION_STATUSES)[number];
  @IsOptional() @IsIn(ACCOUNT_STATUSES) account?: (typeof ACCOUNT_STATUSES)[number];
  @IsOptional() @IsIn(ROLES) role?: (typeof ROLES)[number];
}

const NEIGHBOUR_ACTIONS = ["verify", "reject_verification", "change_hood", "warn", "restrict", "suspend", "reinstate"] as const;

export class NeighbourActionDto {
  @IsIn(NEIGHBOUR_ACTIONS) action!: (typeof NEIGHBOUR_ACTIONS)[number];
  @IsOptional() @IsMongoId() hoodId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(30) days?: number;
  @IsString() @Length(2, 200) reason!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class BulkNeighbourDto extends NeighbourActionDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true }) uids!: string[];
}

export class VerificationQueryDto extends PageQuery {
  @IsOptional() @IsIn(["pending_review", "failed"]) status?: "pending_review" | "failed";
}

export class HoodQueryDto extends PageQuery {
  @IsOptional() @IsIn(NIGERIAN_STATES) state?: (typeof NIGERIAN_STATES)[number];
  @IsOptional() @IsString() @MaxLength(60) city?: string;
  @IsOptional() @IsIn(HOOD_STATUSES) status?: (typeof HOOD_STATUSES)[number];
}

/** A point: the Hoods around it (GET /admin/hoods/near). */
export class HoodsNearQuery {
  @Type(() => Number) @IsLatitude() lat!: number;
  @Type(() => Number) @IsLongitude() lng!: number;
}

export class AdminPostQuery extends PageQuery {
  @IsOptional() @IsMongoId() hoodId?: string;
  @IsOptional() @IsIn(POST_CATEGORIES) category?: string;
  @IsOptional() @IsString() @MaxLength(128) authorUid?: string;
  @IsOptional() @IsIn(["visible", "removed"]) status?: "visible" | "removed";
  @IsOptional() @Type(() => String) @IsIn(["true", "false"]) reported?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class ContentActionDto {
  @IsIn(["remove", "restore"]) action!: "remove" | "restore";
  @IsString() @Length(2, 200) reason!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class AlertQueryDto extends PageQuery {
  @IsOptional() @IsIn(["live", "urgent", "active", "resolved", "ended"]) level?: "live" | "urgent" | "active" | "resolved" | "ended";
  @IsOptional() @IsMongoId() hoodId?: string;
}

export class AlertActionDto {
  @IsIn(["end", "downgrade", "remove"]) action!: "end" | "downgrade" | "remove";
  @IsString() @Length(2, 200) reason!: string;
}

/** §5.4 of the myHoodora AI contract: grant or revoke the myHoodoraAI operator role. */
export class AiOperatorDto {
  @IsBoolean() grant!: boolean;
  @IsString() @Length(2, 200) reason!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class TeamRoleDto {
  @IsIn(ROLES) role!: (typeof ROLES)[number];
}

class ReasonSettingDto {
  @IsIn(REPORT_REASONS) id!: (typeof REPORT_REASONS)[number];
  /** Sent back by the web form; labels are fixed server-side and ignored. */
  @IsOptional() @IsString() @MaxLength(80) label?: string;
  @IsIn(["high", "medium", "low"]) severity!: "high" | "medium" | "low";
  @IsBoolean() staffOnly!: boolean;
}

class HoodoraAiLinkDto {
  @IsIn(HOODORA_AI_TARGETS) target!: (typeof HOODORA_AI_TARGETS)[number];
  /** Kept while the page is chosen, so switching back needs no retyping. */
  @IsUrl({ protocols: ["https"], require_protocol: true }) @MaxLength(300) studioUrl!: string;
}

class AppVersionRuleDto {
  @Matches(APP_VERSION_PATTERN, { message: "Versions look like 1.2.0." }) latest!: string;
  @Matches(APP_VERSION_PATTERN, { message: "Versions look like 1.2.0." }) minimum!: string;
  /** Empty while the app isn't in that store. */
  @IsString() @MaxLength(300) @ValidateIf((o: AppVersionRuleDto) => o.storeUrl !== "") @IsUrl({ protocols: ["https"], require_protocol: true }) storeUrl!: string;
  /** Read-only (set by the API); accepted so the web can send the whole object back, then ignored. */
  @IsOptional() latestSince?: unknown;
}

class AppUpdatesAutoDto {
  @IsBoolean() fromStores!: boolean;
  @IsInt() @Min(0) @Max(MAX_REQUIRE_AFTER_DAYS) requireAfterDays!: number;
}

class AppUpdatesDto {
  @ValidateNested() @Type(() => AppVersionRuleDto) android!: AppVersionRuleDto;
  @ValidateNested() @Type(() => AppVersionRuleDto) ios!: AppVersionRuleDto;
}

export class AppPromptsDto {
  @IsBoolean() banner!: boolean;
  @IsBoolean() sheet!: boolean;
  @Type(() => Number) @IsInt() @Min(1) @Max(90) sheetEveryDays!: number;
}

export class SettingsDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReasonSettingDto)
  reportReasons?: ReasonSettingDto[];

  /** Hours per alert category (editable alert windows). */
  @IsOptional()
  alertWindows?: Partial<Record<(typeof ALERT_CATEGORIES)[number], number>>;

  /** Days before the app asks again someone who said no to usage analytics; 0 never asks again. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_ANALYTICS_REASK_DAYS)
  analyticsReaskDays?: number;

  /** Where "myHoodora AI" links go: our /ai page or the AI Studio site. */
  @IsOptional()
  @ValidateNested()
  @Type(() => HoodoraAiLinkDto)
  hoodoraAi?: HoodoraAiLinkDto;

  /** Latest and minimum app store versions per platform, and each store page. */
  @IsOptional()
  @ValidateNested()
  @Type(() => AppUpdatesDto)
  appUpdates?: AppUpdatesDto;

  /** Whether Latest follows the stores, and the days before Minimum follows Latest (0: never by itself). */
  @IsOptional()
  @ValidateNested()
  @Type(() => AppUpdatesAutoDto)
  appUpdatesAuto?: AppUpdatesAutoDto;

  /** Admins' extra blocked words and phrases for the content filter ("word*" also blocks longer words starting with it). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_TERMS)
  @IsString({ each: true })
  @MaxLength(MAX_BLOCKED_TERM_LENGTH, { each: true })
  blockedTerms?: string[];

  /** Admins' extra Kindness Reminder words: the writer is asked to think again, and can still post. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_TERMS)
  @IsString({ each: true })
  @MaxLength(MAX_BLOCKED_TERM_LENGTH, { each: true })
  nudgeTerms?: string[];

  /**
   * Sites people can't link to. Posts, comments and messages linking there are refused, and they never get a
   * preview card. Any form is fine (`https://www.scam.ng/win`): it's kept as the bare site, which covers its subdomains.
   * @example ["scam.ng"]
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_SITES)
  @IsString({ each: true })
  @MaxLength(253, { each: true })
  blockedSites?: string[];

  /** Send the daily/weekly neighbourhood digest email (contract §58). Off until switched on. */
  @IsOptional()
  @IsBoolean()
  digestOn?: boolean;

  /** "Get the app" prompts on the mobile website. */
  @IsOptional()
  @ValidateNested()
  @Type(() => AppPromptsDto)
  appPrompts?: AppPromptsDto;

  /** Read-only (the last store check); accepted so the web can send the whole object back, then ignored. */
  @IsOptional()
  appStoreStatus?: unknown;

  /** Read-only (derived from Hoods); accepted so the web can send the whole object back, then ignored. */
  @IsOptional()
  @IsArray()
  coverageCities?: unknown[];
}

class AudienceDto {
  @IsIn(["all", "hood", "user", "unverified"]) type!: "all" | "hood" | "user" | "unverified";
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsMongoId({ each: true }) hoodIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) uids?: string[];
}

export class BroadcastDto {
  @IsString() @Length(3, 60) title!: string;
  @IsString() @Length(10, 1000) body!: string;
  @ValidateNested() @Type(() => AudienceDto) audience!: AudienceDto;
  /** "app": notifications list and push (the default). "email": only people who said yes to news by email. */
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayUnique() @IsIn(BROADCAST_CHANNELS, { each: true }) channels?: BroadcastChannel[];
  /** Where tapping it goes. Default: the notifications list. */
  @IsOptional() @IsIn(BROADCAST_PLACES) href?: string;
}

export class BroadcastTestDto {
  @IsString() @Length(3, 60) title!: string;
  @IsString() @Length(10, 1000) body!: string;
  @IsOptional() @IsIn(BROADCAST_PLACES) href?: string;
}

export class EstimateDto {
  @ValidateNested() @Type(() => AudienceDto) audience!: AudienceDto;
}

export { boolean };

export class AdminListingQuery extends PageQuery {
  @IsOptional() @IsIn(["active", "sold", "removed"]) status?: "active" | "sold" | "removed";
  @IsOptional() @IsMongoId() hoodId?: string;
  @IsOptional() @Type(() => String) @IsIn(["true", "false"]) reported?: string;
}

export class AdminGroupQuery extends PageQuery {
  @IsOptional() @IsIn(["active", "archived"]) status?: "active" | "archived";
  @IsOptional() @IsMongoId() hoodId?: string;
  @IsOptional() @IsIn(["open", "private"]) privacy?: "open" | "private";
  @IsOptional() @Type(() => String) @IsIn(["true", "false"]) reported?: string;
}

export class AppealQuery extends PageQuery {
  @IsOptional() @IsIn(["open", "upheld", "overturned"]) status?: "open" | "upheld" | "overturned";
}

export class AppealDecisionDto {
  @IsIn(["upheld", "overturned"]) outcome!: "upheld" | "overturned";
  /** Shown to the person who appealed. */
  @IsString() @Length(5, 500) reason!: string;
}

export class HoodLeadsDto {
  @IsArray() @ArrayMaxSize(15) @IsString({ each: true }) uids!: string[];
}

/** `POST /admin/settings/words/check`: try a sentence against the word lists. Nothing is stored. */
export class WordsCheckDto {
  @IsString()
  @MaxLength(2000)
  text!: string;

  /** Unsaved blocked words to try in place of the saved ones. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_TERMS)
  @IsString({ each: true })
  @MaxLength(MAX_BLOCKED_TERM_LENGTH, { each: true })
  blockedTerms?: string[];

  /** Unsaved nudge words to try in place of the saved ones. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_TERMS)
  @IsString({ each: true })
  @MaxLength(MAX_BLOCKED_TERM_LENGTH, { each: true })
  nudgeTerms?: string[];
}
