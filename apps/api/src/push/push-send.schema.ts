import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";

/** How long push figures are kept. */
export const PUSH_STATS_DAYS = 180;

/**
 * One push, to however many phones: what it was about and how far it got. Counts only: never who got
 * it or what it said. Kept PUSH_STATS_DAYS days.
 */
@Schema({ collection: "push_sends" })
export class PushSend {
  /** The notification's type and kind ("comment", "event_reminder"), and what groups several sends ("broadcast:<id>"). */
  @Prop({ required: true }) type!: string;
  @Prop() kind?: string;
  @Prop() ref?: string;
  /** Lagos day, "2026-12-14". */
  @Prop({ required: true }) day!: string;
  /** People it was meant for, and how many of them have a phone registered. */
  @Prop({ default: 0 }) people!: number;
  @Prop({ default: 0 }) reachable!: number;
  /** Phones tried; taken by the push service; not taken (dead tokens included). */
  @Prop({ default: 0 }) devices!: number;
  @Prop({ default: 0 }) accepted!: number;
  @Prop({ default: 0 }) failed!: number;
  /** From receipts, about a quarter of an hour later: handed to Apple or Google, or turned down by them. */
  @Prop({ default: 0 }) handedOver!: number;
  @Prop({ default: 0 }) refused!: number;
  /** People who tapped it (each counted once). Only app versions that report taps. */
  @Prop({ default: 0 }) opened!: number;
  @Prop({ required: true }) createdAt!: Date;
}
export type PushSendDocument = HydratedDocument<PushSend>;
export const PushSendSchema = SchemaFactory.createForClass(PushSend);
PushSendSchema.index({ day: 1, type: 1 });
PushSendSchema.index({ ref: 1 }, { partialFilterExpression: { ref: { $type: "string" } } });
PushSendSchema.index({ createdAt: 1 }, { expireAfterSeconds: PUSH_STATS_DAYS * 24 * 3600 });

/** One person's tap on one push, so a second tap (or a second phone) isn't counted again. */
@Schema({ collection: "push_opens" })
export class PushOpen {
  @Prop({ required: true }) sendId!: string;
  @Prop({ required: true, index: true }) uid!: string;
  @Prop({ required: true }) at!: Date;
}
export const PushOpenSchema = SchemaFactory.createForClass(PushOpen);
PushOpenSchema.index({ sendId: 1, uid: 1 }, { unique: true });
PushOpenSchema.index({ at: 1 }, { expireAfterSeconds: PUSH_STATS_DAYS * 24 * 3600 });
