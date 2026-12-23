import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";

/** Where someone opened myHoodora. */
export const CLIENT_PLATFORMS = ["web", "android", "ios"] as const;
export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];

/** Long enough to compare this December with the next. */
export const ACTIVITY_DAYS = 400;

/**
 * One row per person per Lagos day on which they opened the app or the website: what daily and weekly
 * figures and "do people come back?" are counted from. That they came, and on what; never what they
 * looked at. Deleted with the account, and after ACTIVITY_DAYS days.
 */
@Schema({ collection: "daily_activity" })
export class DailyActivity {
  @Prop({ required: true }) day!: string;
  @Prop({ required: true }) uid!: string;
  @Prop({ type: [String], enum: CLIENT_PLATFORMS, default: [] }) platforms!: ClientPlatform[];
  /** Their Hood that day, and whether they were a verified neighbour by the end of it. */
  @Prop() hoodId?: string;
  @Prop({ default: false }) verified!: boolean;
  @Prop({ required: true }) firstAt!: Date;
  @Prop({ required: true }) lastAt!: Date;
}
export const DailyActivitySchema = SchemaFactory.createForClass(DailyActivity);
DailyActivitySchema.index({ day: 1, uid: 1 }, { unique: true });
DailyActivitySchema.index({ uid: 1, day: 1 });
DailyActivitySchema.index({ firstAt: 1 }, { expireAfterSeconds: ACTIVITY_DAYS * 24 * 3600 });
