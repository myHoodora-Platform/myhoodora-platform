import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsMongoId,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { ALERT_CATEGORIES } from "../../platform/platform-settings.schema";
import { POST_CATEGORIES, POST_VISIBILITIES, type PostCategory, type PostVisibility } from "../domain/post-meta";
import { REACTION_TYPES, type ReactionType } from "../schemas/post.schema";
import { CursorQuery } from "../../shared/http/pagination";
import { AllowedText } from "../../moderation/allowed-text.decorator";

class PollOptionDto {
  @IsString()
  @Length(1, 20)
  id!: string;

  @AllowedText()
  @IsString()
  @Length(1, 60)
  text!: string;
}

class PollDto {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => PollOptionDto)
  options!: PollOptionDto[];

  @IsISO8601()
  closesAt!: string;
}

/** Where an alert is happening (2026-10-28): a pin, or an area the person typed, found on the map. */
class PointDto {
  @IsLatitude() lat!: number;
  @IsLongitude() lng!: number;
  /**
   * The place in words, shown with the pin.
   * @example Allen Avenue roundabout
   */
  @IsOptional() @AllowedText() @IsString() @MaxLength(120) label?: string;
}

/**
 * POST /posts. Accepts the current web payload (`content` with an encoded
 * meta prefix) and the first-class fields (contract §1). `neighborhoodId`
 * is optional and must match the caller's own Hood if sent.
 */
export class CreatePostDto {
  @IsOptional() @IsMongoId() neighborhoodId?: string;

  /**
   * Makes a retry safe. Generate one id per submission (a UUID is ideal) and send the same one if the
   * request has to be repeated, for example after a timeout: you get the post that was created the
   * first time, not a second one. Scoped to you; the rest of a repeated request is ignored.
   * @example 3f1c2a9e-5b7d-4e21-9a40-6c8f0d2b7e15
   */
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/, { message: "clientId must be 8 to 64 letters, digits, hyphens or underscores" }) clientId?: string;

  /** Legacy: message with optional `<!--mh:{…}-->` prefix. */
  @IsOptional() @AllowedText() @IsString() @Length(1, 9000) content?: string;

  /** @example Has anyone else lost power on Admiralty Way this evening? */
  @IsOptional() @AllowedText() @IsString() @Length(1, 8192) message?: string;

  @IsOptional() @IsIn(["text", "image", "event", "alert"]) type?: "text" | "image" | "event" | "alert";
  @IsOptional() @IsIn(POST_CATEGORIES) category?: PostCategory;
  @IsOptional() @IsIn(ALERT_CATEGORIES) alertCategory?: string;
  @IsOptional() @IsBoolean() urgent?: boolean;
  /**
   * ISO 8601 date-time (events).
   * @example 2026-10-12T16:00:00.000Z
   */
  @IsOptional() @IsDateString() eventDate?: string;
  @IsOptional() @AllowedText() @IsString() @MaxLength(200) eventLocation?: string;
  @IsOptional() @AllowedText() @IsString() @MaxLength(80) thankedName?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) priceNaira?: number | null;
  @IsOptional() @ValidateNested() @Type(() => PollDto) poll?: PollDto;
  @IsOptional() @IsIn(POST_VISIBILITIES) visibility?: PostVisibility;
  @IsOptional() @ValidateNested() @Type(() => PointDto) location?: PointDto;

  /** Nextdoor caps media at 10. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUrl({ protocols: ["https"], require_protocol: true }, { each: true })
  mediaUrls?: string[];

  /** false: the author removed the preview card for the post's first link (the composer's ✕). Absent: it gets one. */
  @IsOptional() @IsBoolean() linkPreview?: boolean;
}

export class FeedQuery extends CursorQuery {
  @IsOptional() @IsIn(POST_CATEGORIES) category?: PostCategory;
  /** Words to find in the post text (used by GET /search). */
  @IsOptional() @IsString() @Length(2, 100) q?: string;
  /** e.g. alerts from the last 7 days */
  @IsOptional() @IsDateString() since?: string;
}

export class ReactionDto {
  @IsIn(REACTION_TYPES) type!: ReactionType;
}

export class VoteDto {
  @IsString() @Length(1, 20) optionId!: string;
}

export class RsvpDto {
  @IsIn(["going", "interested"]) status!: "going" | "interested";
}

export class ResolveAlertDto {
  @IsBoolean() resolved!: boolean;
}

/** PATCH /posts/:id: the author changes the text, and/or narrows who can see it (never widens). */
export class EditPostDto {
  @IsOptional()
  @AllowedText()
  @IsString()
  @MaxLength(8192)
  message?: string;

  @IsOptional() @IsIn(POST_VISIBILITIES) visibility?: PostVisibility;

  /** false: remove the link's preview card. true: bring it back. */
  @IsOptional() @IsBoolean() linkPreview?: boolean;
}

/** PUT /posts/:id/follow: hear about new comments (true) or nothing more from this post (false). */
export class FollowPostDto {
  @IsBoolean()
  on!: boolean;
}

/** GET /posts/saved: newest saved first; `before` is the last one's `savedAt`. */
export class SavedQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;

  @IsOptional()
  @IsDateString()
  before?: string;
}
