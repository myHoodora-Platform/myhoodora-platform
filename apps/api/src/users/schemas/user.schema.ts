import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";
import { DEFAULT_PREFERENCES, type Preferences } from "../domain/preferences";
import { ACCOUNT_STATUSES, ROLES, VERIFICATION_STATUSES, type AccountStatus, type Role, type VerificationStatus } from "../../shared/authz/roles";

export type UserDocument = HydratedDocument<User>;

/**
 * How a verification attempt's point was found (contract §47), as the client says: the device's GPS, a pin
 * placed on the map, the typed street, only the typed area's middle, or a point saved on the account.
 * Missing on attempts from before §47 and from app builds that don't send it.
 */
export const VERIFICATION_SOURCES = ["gps", "pin", "street", "area", "saved"] as const;
export type VerificationSource = (typeof VERIFICATION_SOURCES)[number];

@Schema({ timestamps: true, collection: "users" })
export class User {
  @Prop({ required: true, unique: true, index: true })
  uid!: string; // Firebase UID

  @Prop({ required: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ trim: true, maxlength: 60 })
  displayName?: string;

  @Prop()
  photoURL?: string;

  @Prop({ trim: true, maxlength: 160 })
  bio?: string;

  /**
   * "team": the official myHoodora Hood Team account (hood-content/domain/hood-team.ts). A system
   * account nobody can sign in to: it posts welcome posts and prompts into Hoods, always labelled
   * "Official · Hood Team". Absent for everyone else.
   */
  @Prop({ type: String, enum: ["team"] })
  accountKind?: "team";

  @Prop({ default: "email" })
  provider!: string; // 'password' | 'google.com' | 'apple.com'

  /**
   * Home Hood. Only address verification or staff can set it. It grants access only while
   * `verificationStatus` is "verified" (AccountGuard); staff rejecting a verification clears it.
   */
  @Prop({ index: true })
  neighborhoodId?: string;

  /** The Hood they were in when staff rejected their verification. History for staff: it grants nothing. */
  @Prop()
  lastNeighborhoodId?: string;

  @Prop({ default: false })
  isOnboarded!: boolean;

  /** Private: shown to staff only, never to neighbours. */
  @Prop({ type: { lat: Number, lng: Number, address: String }, _id: false })
  location?: { lat?: number; lng?: number; address?: string };

  @Prop({ required: true, default: "member", enum: ROLES, index: true })
  role!: Role;

  /** Is this person really local? (address verification) */
  @Prop({ required: true, default: "unverified", enum: VERIFICATION_STATUSES, index: true })
  verificationStatus!: VerificationStatus;

  @Prop({ type: Date })
  verifiedAt?: Date;

  /** May this person take part? Separate from verification (admin decision #3). */
  @Prop({ required: true, default: "active", enum: ACCOUNT_STATUSES, index: true })
  accountStatus!: AccountStatus;

  @Prop({ type: Date, default: null })
  restrictedUntil?: Date | null;

  @Prop({ type: Date, default: null })
  emailVerifiedAt?: Date | null;

  @Prop({ type: Date, default: null })
  deactivatedAt?: Date | null;

  /**
   * When they passed the age check (18 or over, from the date of birth they gave). The date of
   * birth itself is never stored: this, and how it was checked, is all we keep (data minimisation).
   */
  @Prop({ type: Date, default: null })
  ageConfirmedAt?: Date | null;

  /** How the age was checked. Only "self_declared_dob" today; stronger methods would add values. */
  @Prop({ type: String, enum: ["self_declared_dob"] })
  ageAssurance?: "self_declared_dob";

  /**
   * The myHoodoraAI operator role (docs/integrations/myhoodora-ai.md §5.4): granted by admins and
   * owners only to someone who hasn't signed in to myHoodoraAI yet. Sent there as `hm_ai_role`.
   */
  @Prop({ type: { grantedAt: Date, grantedBy: String }, default: null, _id: false })
  aiOperator?: { grantedAt: Date; grantedBy: string } | null;

  /**
   * When the account is deleted for good (AccountDeletionService picks it up from then). Set when they
   * choose "Delete account" (7 days on, so they can cancel), and to now when someone turns out to be
   * under 18 (we must delete a child's data on discovery). Null while merely deactivated.
   */
  @Prop({ type: Date, default: null })
  deletionDueAt?: Date | null;

  /**
   * Set when the account was deleted for good, 30 days after it was deactivated
   * (AccountDeletionService). Nothing personal is left on the record by then: it remains so that
   * the uid on moderation and audit history still points at something, and can't be signed into.
   */
  @Prop({ type: Date, default: null })
  purgedAt?: Date | null;

  /**
   * Each time they agreed to the Terms of Use or the Privacy Policy: which version, when, and how
   * (ticking the box at sign-up, or the "updated terms" screen). The newest of each is what counts;
   * the rest are the record of consent (docs/compliance/legal-versions.md). Capped at LEGAL_RECORDS_KEPT.
   */
  @Prop({ type: [{ doc: String, version: String, at: Date, via: String }], _id: false, default: [] })
  legalAcceptances?: { doc: "terms" | "privacy"; version: string; at: Date; via: "signup" | "prompt" }[];

  /** What they told us when they left, and which way (deactivate or delete). Cleared if they come back. */
  @Prop({ type: { reason: String, details: String, kind: String }, _id: false, default: null })
  deactivation?: { reason: string; details?: string; kind?: "deactivate" | "delete" } | null;

  /**
   * When they last chose "sign out everywhere". Any token or session cookie from a sign-in before
   * this moment is refused (AccountGuard), on every API instance, at once.
   */
  @Prop({ type: Date, default: null })
  sessionsRevokedAt?: Date | null;

  @Prop({ type: Object, default: () => structuredClone(DEFAULT_PREFERENCES) })
  preferences!: Preferences;

  /** Capped in the service (MAX_BLOCKS). */
  @Prop({ type: [String], default: [] })
  blockedUids!: string[];

  @Prop({ type: { lat: Number, lng: Number }, _id: false })
  lastKnownLocation?: { lat?: number; lng?: number };

  /** Address-check history for staff review (bounded to the last 10). */
  @Prop({
    type: [{ at: Date, lat: Number, lng: Number, address: String, source: String, result: String, _id: false }],
    default: [],
  })
  verificationAttempts!: { at: Date; lat: number; lng: number; address?: string; source?: VerificationSource; result: "matched" | "outside_coverage" | "low_accuracy" | "mismatch" }[];

  /**
   * Hoods besides home that staff let this person read and hear alerts from (contract §31). Never
   * for posting, selling or messaging: those stay in `neighborhoodId`. At most two.
   */
  @Prop({ type: [{ id: String, name: String, city: String, since: Date, _id: false }], default: [] })
  secondaryHoods!: { id: string; name: string; city?: string; since: Date }[];

  /** A pending "ask to join" a nearby Hood (contract §16). Cleared on approve, reject, cancel or an address match. */
  @Prop({ type: { id: String, name: String, requestedAt: Date }, _id: false, default: null })
  requestedHood?: { id: string; name: string; requestedAt: Date } | null;

  /** Their personal invite code ("ADA7K"), made the first time they open Invite (InvitesService). */
  @Prop({ type: String })
  inviteCode?: string;

  /**
   * Who invited them, and how it reached them (WP-E). The first code wins; staff may void or reassign it
   * (audited). `vouched`: the inviter was a verified neighbour then, so staff review them first.
   */
  @Prop({
    type: { uid: String, code: String, via: String, at: Date, vouched: Boolean, by: String, deviceHash: String, ipHash: String, reviewedAt: Date, reviewedBy: String },
    _id: false,
    default: null,
  })
  invitedBy?: {
    uid: string;
    code: string;
    via: string;
    at: Date;
    vouched?: boolean;
    /** Staff who reassigned it. */
    by?: string;
    /** One-way hashes of the phone/browser and network it was claimed from (invite-flags.ts). Never the raw values. */
    deviceHash?: string;
    ipHash?: string;
    /** Staff looked at a flag and kept it. */
    reviewedAt?: Date;
    reviewedBy?: string;
  } | null;

  /**
   * Streak, challenge progress and the badge on their avatar (engagement.service.ts), kept here so feeds
   * show it without extra work. Recomputed when they open the app and nightly.
   */
  @Prop({ type: Object, default: null })
  engagement?: {
    streak: number;
    best: number;
    lastDay: string | null;
    tier: "bronze" | "silver" | "gold" | null;
    /** Days active in the launch challenge, and verified invites made in it. */
    challengeDays: number;
    challengeInvites: number;
    /** Hood Builder: earned (auto) or granted by staff; `builderRevoked` keeps an automatic one off. */
    builderAt?: Date | null;
    builderBy?: "auto" | "staff";
    builderRevoked?: boolean;
    /** What avatars show. */
    badge: { builder?: true; tier?: "bronze" | "silver" | "gold"; streak?: number } | null;
    computedAt: Date;
  } | null;

  /** One-way hash of the phone/browser they last opened Invite on: spots invites to their own second account. */
  @Prop({ type: String })
  inviteDeviceHash?: string;

  /** They closed the "Who invited you?" card without answering. */
  @Prop({ type: Date, default: null })
  inviteAskDismissedAt?: Date | null;

  /** When they last opened the app or the website, to about ten minutes (activity/activity.service.ts). */
  @Prop({ type: Date })
  lastSeenAt?: Date;

  /** A tester's or our own account: left out of Admin → Insights, so it doesn't pass for a neighbour. */
  @Prop()
  testAccount?: boolean;

  /**
   * News and greetings by email (news-emails/news-emails.service.ts): off until they say yes, apart from
   * every other preference because it needs its own consent. Absent: never answered.
   */
  @Prop({ type: { on: Boolean, at: Date, via: String }, _id: false })
  newsEmails?: { on: boolean; at: Date; via: string };

  /** Every yes and no to the above, newest last: the record of consent. */
  @Prop({ type: [{ on: Boolean, at: Date, via: String, _id: false }], default: undefined })
  newsEmailRecords?: { on: boolean; at: Date; via: string }[];

  /** The secret in their emails' unsubscribe links. */
  @Prop({ type: String })
  newsEmailToken?: string;

  /** Lagos day ("2026-11-17") of the last 18:00 streak reminder: at most one a day, even with several API instances. */
  @Prop({ type: String })
  streakRemindedDay?: string;

  /** The last "while you were away" push (contract §60): at most one a fortnight. */
  @Prop({ type: Date, default: null })
  awayNudgedAt?: Date | null;

  /** Lagos day of the last digest email (or the run that found nothing to send): at most one a day. */
  @Prop({ type: String })
  digestSentDay?: string;

  /** Lagos day of the last "new event" / "something free" push, per kind: at most one of each a day. */
  @Prop({ type: Object, default: undefined })
  nudgedDay?: { events?: string; free?: string };

  createdAt?: Date;
  updatedAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ createdAt: -1 });
// One account per email address. Addresses are stored lowercased; accounts without one, and deleted
// accounts, get a placeholder that contains their uid, so they never clash (users.service getOrCreateMe).
UserSchema.index({ email: 1 }, { unique: true });
// "Who has blocked this person?" (UsersService.hiddenAuthorsFor) runs on nearly every read.
UserSchema.index({ blockedUids: 1 });
// Alert fan-out also reaches people who read the Hood as a secondary one.
UserSchema.index({ "secondaryHoods.id": 1 });
UserSchema.index({ inviteCode: 1 }, { unique: true, sparse: true });
UserSchema.index({ newsEmailToken: 1 }, { unique: true, sparse: true });
// "Who joined with my code?" and the leaderboard.
UserSchema.index({ "invitedBy.uid": 1, createdAt: -1 });
// Builders for the challenge page and its export.
UserSchema.index({ "engagement.builderAt": 1 }, { sparse: true });
