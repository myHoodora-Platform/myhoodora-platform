import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";

export const NOTIFICATION_TYPES = ["alert", "comment", "reaction", "message", "event", "group", "verification", "moderation", "system"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
/** Finer meaning for clients that act on a notification (e.g. the event-reminder pop-up). Optional. */
export const NOTIFICATION_KINDS = ["event_reminder", "event_reminder_final", "event_followup", "event_taken_down", "streak_reminder", "away_nudge"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationDocument = HydratedDocument<Notification>;

/** Persistent in-app notification (contract §6). */
@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: "notifications" })
export class Notification {
  @Prop({ required: true })
  uid!: string;

  @Prop({ required: true, enum: NOTIFICATION_TYPES })
  type!: NotificationType;

  @Prop()
  actorUid?: string;

  /** Everyone behind a grouped row, most recent first (capped), so it can say "Ada and 3 others". */
  @Prop({ type: [String], default: undefined })
  actorUids?: string[];

  @Prop({ required: true, maxlength: 140 })
  title!: string;

  /**
   * As long as the longest broadcast (MAX_BODY in notifications.service.ts): the list opens it in full.
   * Everything else is shortened to 280 before it gets here.
   */
  @Prop({ maxlength: 1000 })
  body?: string;

  /** In-app route, e.g. /p/<id>. */
  @Prop({ required: true })
  href!: string;

  @Prop({ enum: NOTIFICATION_KINDS })
  kind?: NotificationKind;

  /** What it's about (e.g. the event's post id), for clients that need to load it. */
  @Prop()
  subjectId?: string;

  /** Collapses repeats (e.g. several reactions on one post) into one row. */
  @Prop()
  groupKey?: string;

  /**
   * Set when the same notification could be written twice (a broadcast batch retried after a
   * restart): the unique index below makes the second write a no-op. Unset for everything else.
   */
  @Prop()
  dedupeKey?: string;

  @Prop({ type: Date, default: null })
  readAt?: Date | null;

  createdAt?: Date;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);
NotificationSchema.index({ uid: 1, createdAt: -1 });
NotificationSchema.index({ uid: 1, groupKey: 1, readAt: 1 });
NotificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } });
// Keep notifications for 90 days.
NotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });
