import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { CLAIM_STATUSES, PRIZE_TYPES, REWARD_FORMATS, REWARD_KINDS, type ClaimStatus, type PrizeType, type RewardFormat, type RewardKind } from "./domain/rewards";

/** The catalogue: everything the reveal can land on (contract §57). */
@Schema({ timestamps: true, collection: "reward_outcomes" })
export class RewardOutcome {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ required: true }) label!: string;
  @Prop({ default: "" }) description!: string;
  @Prop({ type: String, enum: REWARD_KINDS, required: true }) kind!: RewardKind;
  @Prop({ default: 0, min: 0 }) weight!: number;
  /** null: unlimited. Goes down by one with each prize given, in the play's transaction. */
  @Prop({ type: Number, default: null }) stock!: number | null;
  @Prop({ type: Number, default: null }) dailyCap!: number | null;
  @Prop({ default: false }) enabled!: boolean;
  @Prop({ type: String, enum: PRIZE_TYPES }) prizeType?: PrizeType;
  @Prop({ type: Number }) valueNaira?: number;
  /** Prizes only: given only to someone active on at least this many of the last 30 days. */
  @Prop({ type: Number, default: null }) minActiveDays?: number | null;
  @Prop({ default: 0 }) order!: number;
  /** Given per Lagos day ("YYYY-MM-DD" → count): the daily cap, checked and counted in the play's transaction. */
  @Prop({ type: Object, default: {} }) issuedOn!: Record<string, number>;
}
export const RewardOutcomeSchema = SchemaFactory.createForClass(RewardOutcome);

/** One row per play: one per person per Lagos day per campaign (`playKey` is unique). */
@Schema({ timestamps: true, collection: "reward_plays" })
export class RewardPlay {
  @Prop({ required: true, unique: true }) playKey!: string;
  @Prop({ required: true, index: true }) uid!: string;
  @Prop({ required: true }) campaignKey!: string;
  @Prop({ required: true, index: true }) day!: string;
  @Prop({ required: true }) clientId!: string;
  @Prop({ type: String, enum: REWARD_FORMATS, required: true }) format!: RewardFormat;
  @Prop({ required: true }) outcomeKey!: string;
  @Prop({ type: String, enum: REWARD_KINDS, required: true }) kind!: RewardKind;
  /** As it was when played, so a later edit to the catalogue doesn't change what they were told. */
  @Prop({ required: true }) label!: string;
  @Prop({ default: "" }) description!: string;
  @Prop({ type: String, enum: PRIZE_TYPES }) prizeType?: PrizeType;
  @Prop({ default: 0 }) valueNaira!: number;
  @Prop({ index: true }) deviceHash?: string;
  @Prop() ipHash?: string;
  @Prop({ default: false, index: true }) flagged!: boolean;
  @Prop({ type: [String], default: [] }) flagReasons!: string[];
  @Prop({ type: Object }) review?: { status: "pending" | "cleared" | "confirmed"; by?: string; reason?: string; at?: Date };
  createdAt?: Date;
}
export const RewardPlaySchema = SchemaFactory.createForClass(RewardPlay);
RewardPlaySchema.index({ campaignKey: 1, deviceHash: 1 });
RewardPlaySchema.index({ day: 1, ipHash: 1 });

/** A prize waiting for its winner's form and staff's check. Nothing pays out by code. */
@Schema({ timestamps: true, collection: "reward_claims" })
export class RewardClaim {
  @Prop({ required: true, unique: true }) playId!: string;
  @Prop({ required: true, index: true }) uid!: string;
  @Prop({ required: true }) outcomeKey!: string;
  @Prop({ required: true }) prize!: string;
  @Prop({ type: String, enum: PRIZE_TYPES, required: true }) prizeType!: PrizeType;
  @Prop({ required: true }) valueNaira!: number;
  @Prop({ type: String, enum: CLAIM_STATUSES, default: "pending", index: true }) status!: ClaimStatus;
  /** Last moment to send the form. */
  @Prop({ required: true }) expiresAt!: Date;
  /** The form: deleted (unset) on `detailsDeleteAt`, as promised on it. */
  @Prop({ type: Object }) details?: { fullName: string; phone?: string; email?: string };
  @Prop() consentAt?: Date;
  @Prop() consentText?: string;
  @Prop() submittedAt?: Date;
  @Prop({ required: true, index: true }) detailsDeleteAt!: Date;
  @Prop() detailsDeletedAt?: Date;
  @Prop({ type: [Object], default: [] }) decisions!: { status: ClaimStatus; reason: string; by: string; byName: string; at: Date }[];
  createdAt?: Date;
}
export const RewardClaimSchema = SchemaFactory.createForClass(RewardClaim);

/** One record: formats, money limits, the unlock, and the words printed once prizes are on. */
@Schema({ timestamps: true, collection: "reward_settings" })
export class RewardSettings {
  @Prop({ required: true, unique: true, default: "rewards" }) key!: string;
  @Prop({ type: Object, default: { wheel: true, scratch: true, box: true } }) formats!: Record<RewardFormat, boolean>;
  @Prop({ default: "badge_credit" }) fallbackKey!: string;
  @Prop({ default: 20_000 }) lifetimeCapNaira!: number;
  @Prop({ default: 0 }) dailyBudgetNaira!: number;
  @Prop({ default: 14 }) claimDays!: number;
  @Prop({ default: 30 }) retentionDays!: number;
  @Prop({ default: false }) prizesUnlocked!: boolean;
  @Prop({ type: String, default: null }) clearanceRef!: string | null;
  @Prop({ type: Date, default: null }) unlockExpiresAt!: Date | null;
  @Prop({ type: String, default: null }) unlockNote!: string | null;
  @Prop({ type: String, default: null }) unlockRequestedBy!: string | null;
  @Prop({ type: String, default: null }) unlockRequestedByName!: string | null;
  /** Naira given in prizes per Lagos day: the budget, checked and counted in the play's transaction. */
  @Prop({ type: Object, default: {} }) spentOn!: Record<string, number>;
  @Prop({ type: Object, default: { rules: "", noPurchase: "", sponsorDisclaimer: "", permitRef: "" } }) content!: { rules: string; noPurchase: string; sponsorDisclaimer: string; permitRef: string };
}
export const RewardSettingsSchema = SchemaFactory.createForClass(RewardSettings);
