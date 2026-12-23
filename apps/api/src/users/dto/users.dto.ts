import { Transform, Type } from "class-transformer";
import { IsBoolean, IsEmail, IsIn, IsInt, IsLatitude, IsLongitude, IsMongoId, IsOptional, IsString, IsUrl, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from "class-validator";
import { AllowedText } from "../../moderation/allowed-text.decorator";
import { VERIFICATION_SOURCES, type VerificationSource } from "../schemas/user.schema";

/** PATCH /users/me — profile fields only. `neighborhoodId` is NOT accepted (security: Hood changes go through verification or staff). */
export class UpdateMeDto {
  @IsOptional()
  @AllowedText()
  @IsString()
  @Length(2, 60)
  displayName?: string;

  @IsOptional()
  @AllowedText()
  @IsString()
  @MaxLength(160)
  bio?: string;

  /** An https URL (from POST /media), or null to remove the photo. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUrl({ protocols: ["https"], require_protocol: true })
  @MaxLength(500)
  photoURL?: string | null;
}

class OnboardingLocationDto {
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;
}

export class OnboardingDto {
  /**
   * Name neighbours see.
   * @example Ada Okafor
   */
  @IsOptional()
  @AllowedText()
  @IsString()
  @Length(2, 60)
  displayName?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => OnboardingLocationDto)
  location?: OnboardingLocationDto;
}

export class VerifyLocationDto {
  /**
   * @example 6.4474
   */
  @IsLatitude()
  lat!: number;

  /**
   * @example 3.472
   */
  @IsLongitude()
  lng!: number;

  /**
   * @example Admiralty Way, Lekki Phase 1, Lagos
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;

  /**
   * The Hood the neighbour confirmed, from `POST /users/me/verify-location/preview`. When the point
   * isn't in it (it moved, or the Hood's boundary changed), 409 and nothing changes.
   * @example 66f1a2b3c4d5e6f7a8b9c0d1
   */
  @IsOptional()
  @IsMongoId()
  neighborhoodId?: string;

  /**
   * How the point was found, kept on the attempt so we can see what works (contract §47). Optional:
   * builds that don't send it are still accepted, and their attempts have no source.
   * @example gps
   */
  @IsOptional()
  @IsIn(VERIFICATION_SOURCES)
  source?: VerificationSource;
}

/** A point to check without verifying: `POST /users/me/verify-location/preview`. */
export class LocationPointDto {
  /**
   * @example 6.4474
   */
  @IsLatitude()
  lat!: number;

  /**
   * @example 3.472
   */
  @IsLongitude()
  lng!: number;
}

/** Ask to join a Hood offered by the last address check (contract §16). */
export class HoodRequestDto {
  /**
   * One of the `nearbyHoods` ids from `POST /users/me/verify-location`.
   * @example 66f1a2b3c4d5e6f7a8b9c0d1
   */
  @IsMongoId({ message: "Choose a neighbourhood." })
  hoodId!: string;
}

class NotificationChannelDto {
  @IsOptional()
  @IsBoolean()
  push?: boolean;

  @IsOptional()
  @IsBoolean()
  email?: boolean;
}

class NotificationPrefsDto {
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) urgent_alerts?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) alerts?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) comments?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) messages?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) events?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) for_sale?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) groups?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) streaks?: NotificationChannelDto;
  @IsOptional() @ValidateNested() @Type(() => NotificationChannelDto) away?: NotificationChannelDto;
}

class PrivacyDto {
  @IsOptional()
  @IsIn(["neighbourhood", "nearby"])
  profileVisibility?: "neighbourhood" | "nearby";

  @IsOptional()
  @IsIn(["neighbourhood", "contacts", "nobody"])
  messaging?: "neighbourhood" | "contacts" | "nobody";

  @IsOptional()
  @IsBoolean()
  showNeighbourSince?: boolean;
}

export class PreferencesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationPrefsDto)
  notifications?: NotificationPrefsDto;

  @IsOptional()
  @IsIn(["daily", "weekly", "off"])
  digest?: "daily" | "weekly" | "off";

  @IsOptional()
  @ValidateNested()
  @Type(() => PrivacyDto)
  privacy?: PrivacyDto;
}

export class BlockDto {
  @IsString()
  @Length(1, 128)
  uid!: string;
}

/** POST /users/me/age. Used to work out the age, then dropped: never stored. */
export class AgeCheckDto {
  @IsString()
  /** "YYYY", or "YYYY-MM-DD" when the year alone can't settle it (docs/api-contract.md). */
  @Matches(/^\d{4}(-\d{2}-\d{2})?$/, { message: "birthDate must be YYYY or YYYY-MM-DD" })
  birthDate!: string;
}

export const DEACTIVATE_REASONS = ["moved", "not_useful", "privacy", "too_many_notifications", "negative", "few_neighbours", "duplicate", "other"] as const;

/** POST /users/me/legal: agreeing to the current Terms and Privacy Policy (docs/compliance/legal-versions.md). */
export class LegalAcceptDto {
  /** The version they read, "YYYY-MM-DD". Must be the current one. */
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  terms!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  privacy!: string;

  /** Where: the box on the sign-up form, or the "updated terms" screen. */
  @IsOptional()
  @IsIn(["signup", "prompt"])
  via?: "signup" | "prompt";
}

export const DEACTIVATE_MODES = ["deactivate", "delete"] as const;

export class DeactivateDto {
  @IsIn(DEACTIVATE_REASONS)
  reason!: (typeof DEACTIVATE_REASONS)[number];

  /**
   * "deactivate": closed until they reactivate, nothing deleted. "delete": deleted for good in 7 days
   * unless they cancel. Left out (app builds from before the choice): delete, in 30 days, as those promised.
   */
  @IsOptional()
  @IsIn(DEACTIVATE_MODES)
  mode?: (typeof DEACTIVATE_MODES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class UserSearchQuery {
  /** Name to search for (empty = first 20 neighbours). */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;

  /** How many to pass over, for the next page. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000)
  skip?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  /** "true": leave out people whose privacy setting stops a neighbour they haven't written to from messaging them. */
  @IsOptional()
  @IsIn(["true", "false"])
  messageable?: "true" | "false";
}

/** POST /users/me/email: a new address, while the current one is still unconfirmed. */
export class ChangeEmailDto {
  /** @example ada.okafor@example.com */
  // Phones' autofill often adds a space; the address itself is what's checked.
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsEmail({}, { message: "Enter a valid email address." })
  @MaxLength(254)
  email!: string;
}
