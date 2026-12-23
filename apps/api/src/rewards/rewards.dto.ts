import { Type } from "class-transformer";
import { Equals, IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from "class-validator";
import { PageQuery } from "../shared/http/pagination";
import { CLAIM_STATUSES, PRIZE_TYPES, REWARD_FORMATS, type ClaimStatus, type PrizeType, type RewardFormat } from "./domain/rewards";

/** `POST /campaigns/play`. Nothing here can choose or nudge the result: the server picks. */
export class PlayDto {
  /** How it's shown; never changes the odds. */
  @IsIn(REWARD_FORMATS) format!: RewardFormat;
  /**
   * One id per press of the button: a retry with it gets the same result.
   * @example k3J9xQ2mW8pL
   */
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/) clientId!: string;
  /** This phone or browser's id (as for invites): the API keeps only a salted hash. */
  @IsOptional() @IsString() @Length(8, 64) device?: string;
}

export class ClaimFormDto {
  /** @example "Ada Okafor" */
  @IsString() @Length(2, 80) fullName!: string;
  /** Airtime and data only. @example "0803 123 4567" */
  @IsOptional() @IsString() @Length(7, 20) phone?: string;
  @Equals(true) consent!: true;
}

class FormatsDto {
  @IsOptional() @IsBoolean() wheel?: boolean;
  @IsOptional() @IsBoolean() scratch?: boolean;
  @IsOptional() @IsBoolean() box?: boolean;
}

class ContentDto {
  @IsOptional() @IsString() @Length(0, 6000) rules?: string;
  @IsOptional() @IsString() @Length(0, 400) noPurchase?: string;
  @IsOptional() @IsString() @Length(0, 400) sponsorDisclaimer?: string;
  @IsOptional() @IsString() @Length(0, 120) permitRef?: string;
}

export class RewardSettingsDto {
  @IsOptional() @IsObject() @ValidateNested() @Type(() => FormatsDto) formats?: FormatsDto;
  @IsOptional() @IsString() @Length(2, 40) fallbackKey?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) lifetimeCapNaira?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) dailyBudgetNaira?: number;
  @IsOptional() @IsInt() @Min(1) @Max(90) claimDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(365) retentionDays?: number;
  @IsOptional() @IsObject() @ValidateNested() @Type(() => ContentDto) content?: ContentDto;
}

export class OutcomeUpdateDto {
  @IsOptional() @IsString() @Length(2, 60) label?: string;
  @IsOptional() @IsString() @Length(0, 200) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) weight?: number;
  /** null: unlimited. */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) stock?: number | null;
  /** null: no daily limit. */
  @IsOptional() @IsInt() @Min(0) @Max(100_000) dailyCap?: number | null;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) valueNaira?: number;
  /** Prizes only: active on at least this many of the last 30 days. null: anyone. @example 20 */
  @IsOptional() @IsInt() @Min(1) @Max(30) minActiveDays?: number | null;
}

export class UnlockDto {
  /** Counsel's clearance or the regulator's permit reference. @example "NLRC/SP/2026/0412" */
  @IsString() @Length(3, 120) clearanceRef!: string;
  /** When the clearance stops covering this. */
  @IsDateString() expiresAt!: string;
  @IsString() @Length(5, 1000) note!: string;
}

export class LockDto {
  @IsString() @Length(3, 500) reason!: string;
}

export class PlayReviewDto {
  @IsIn(["cleared", "confirmed"]) decision!: "cleared" | "confirmed";
  @IsString() @Length(3, 500) reason!: string;
}

export class ClaimDecisionDto {
  @IsIn(["approved", "rejected", "fulfilled"]) status!: Extract<ClaimStatus, "approved" | "rejected" | "fulfilled">;
  @IsString() @Length(3, 500) reason!: string;
}

export class ClaimListQuery extends PageQuery {
  @IsOptional() @IsIn(CLAIM_STATUSES) status?: ClaimStatus;
  @IsOptional() @IsIn(PRIZE_TYPES) prizeType?: PrizeType;
  /** "csv" for a spreadsheet (audited). */
  @IsOptional() @IsIn(["csv"]) format?: "csv";
}

export class FlaggedQuery {
  @IsOptional() @IsIn(["pending", "cleared", "confirmed"]) review?: "pending" | "cleared" | "confirmed";
}
