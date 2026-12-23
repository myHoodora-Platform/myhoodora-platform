import { searchRegex } from "../shared/http/pagination";
import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import type { DecodedIdToken } from "firebase-admin/auth";
import { Connection, Model } from "mongoose";
import { AuthService } from "../auth/auth.service";
import { getFirebaseAdmin } from "../config/firebase.config";
import { AuditService } from "../audit/audit.service";
import { HoodsService, isOpenHood, type NearbyHood } from "../hoods/hoods.service";
import { NotificationsService } from "../notifications/notifications.service";
import { RealtimeService } from "../realtime/realtime.service";
import { StorageService } from "../storage/storage.service";
import type { Viewer } from "../shared/auth/viewer";
import { withTransaction } from "../shared/db/transaction";
import { EmailVerificationService } from "../verification/email-verification.service";
import { JobsService } from "../jobs/jobs.service";
import { SUPPORT_WELCOME_JOB } from "../inbound/support-welcome";
import { AchievementsService, type AchievementView } from "../achievements/achievements.module";
import { mergePreferences, type Preferences } from "./domain/preferences";
import { AccountDeletionService } from "./account-deletion.service";
import { IntegrationEventsService } from "../oauth/integration-events.service";
import { ageVerdict } from "./domain/age";
import { CURRENT_LEGAL, LEGAL_RECORDS_KEPT } from "./domain/legal";
import { AccountLifecycle, DELETED_USER_NAME, DELETED_USER_UID, DELETION_GRACE_MS, LEGACY_DELETION_GRACE_MS } from "./account-lifecycle";
import type { DeactivateDto, LegalAcceptDto, OnboardingDto, PreferencesDto, UpdateMeDto, VerifyLocationDto } from "./dto/users.dto";
import { User, UserDocument } from "./schemas/user.schema";

const MAX_BLOCKS = 500;
/** The name shown in place of someone who has deactivated their account. */
export const FORMER_NEIGHBOUR = "Former neighbour";
const MAX_ATTEMPTS_KEPT = 10;
/** How recent a sign-in must be to change the email (the app asks for the password again first). */
const RECENT_SIGN_IN_S = 5 * 60;
export const REAUTH_MESSAGE = "For your security, enter your password again to change your email.";
const EMAIL_TAKEN = "That email address is already used by another account.";

export interface MeResponse {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  photoURL?: string;
  bio?: string;
  neighborhoodId?: string;
  isOnboarded: boolean;
  /** Passed the age check (18 or over). Until then clients ask before anything else, and the API allows nothing but account management. */
  ageConfirmed: boolean;
  role: User["role"];
  verificationStatus: User["verificationStatus"];
  accountStatus: User["accountStatus"];
  restrictedUntil?: string | null;
  location?: User["location"];
  /** Set while waiting for staff to approve a join request (contract §16). */
  requestedHood: { id: string; name: string; requestedAt: string } | null;
  /** Hoods they may read and hear alerts from besides home (contract §31). */
  secondaryHoods: { id: string; name: string; city?: string; since: string }[];
  createdAt?: string;
  /**
   * Set while the account is closed: deactivated (until they reactivate), or deleting on `deleteAt`
   * unless they cancel. Clients show the "welcome back" screen instead of the app.
   */
  closure: AccountClosure | null;
  /** The newest Terms and Privacy Policy versions they agreed to; null: never. Clients compare with the current ones. */
  legal: { terms: string | null; privacy: string | null };
  /** Earned for good, newest first (contract §53), as on the public profile. Absent when there are none. */
  achievements?: AchievementView[];
}

export type AccountClosure = { kind: "deactivated"; since: string } | { kind: "deleting"; since: string; deleteAt: string };

const isUnderAgeClosure = (u: Pick<User, "deactivation">) => u.deactivation?.reason === "under_age";

function legalOf(u: User): MeResponse["legal"] {
  const newest = (doc: "terms" | "privacy") =>
    (u.legalAcceptances ?? []).filter((a) => a.doc === doc).reduce<string | null>((best, a) => (!best || a.version > best ? a.version : best), null);
  return { terms: newest("terms"), privacy: newest("privacy") };
}

function closureOf(u: User): AccountClosure | null {
  if (!u.deactivatedAt) return null;
  const since = u.deactivatedAt.toISOString();
  return u.deletionDueAt ? { kind: "deleting", since, deleteAt: u.deletionDueAt.toISOString() } : { kind: "deactivated", since };
}

/** POST /users/me/verify-location/preview: what verifying at a point would do (contract §29). */
export interface LocationPreview {
  /** The Hood the point would join, or null when it's outside every Hood. */
  hood: { id: string; name: string; city: string } | null;
  distanceMeters?: number;
  /** Outside every Hood: the close ones, to ask to join (§16). */
  nearbyHoods: NearbyHood[];
  /** Why joining `hood` would be refused: a verified neighbour moving Hood too soon (§26). */
  cannotJoin?: string;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  neighborhoodName?: string;
  neighbourSince?: string;
  bio?: string;
  verified: boolean;
  kind?: "neighbour" | "organisation" | "team";
  /** Hood Builder mascot and streak ring (contract §42); already empty when badges are switched off. */
  badge?: { builder?: true; tier?: "bronze" | "silver" | "gold"; streak?: number };
  /** Earned for good, newest first (contract §53). Absent when there are none. */
  achievements?: AchievementView[];
}

/** Who wrote a post or comment, as neighbours see them (UsersService.authorCards). */
export interface AuthorCard {
  uid: string;
  displayName: string;
  photoURL?: string;
  neighborhoodId?: string;
  /** "team": the official Hood Team account (hood-content/domain/hood-team.ts). */
  kind?: "team";
  /** A myHoodora staff member (moderator, admin, owner). */
  staff?: boolean;
  /** Hood Builder mascot and streak ring on their avatar (engagement.service.ts). */
  badge?: { builder?: true; tier?: "bronze" | "silver" | "gold"; streak?: number };
}

export function toMe(u: User): MeResponse {
  return {
    uid: u.uid,
    email: u.email,
    emailVerified: Boolean(u.emailVerifiedAt),
    displayName: u.displayName,
    photoURL: u.photoURL,
    bio: u.bio,
    neighborhoodId: u.neighborhoodId,
    isOnboarded: u.isOnboarded,
    ageConfirmed: Boolean(u.ageConfirmedAt),
    role: u.role,
    verificationStatus: u.verificationStatus,
    accountStatus: u.accountStatus,
    restrictedUntil: u.restrictedUntil?.toISOString() ?? null,
    location: u.location,
    requestedHood: u.requestedHood ? { id: u.requestedHood.id, name: u.requestedHood.name, requestedAt: u.requestedHood.requestedAt.toISOString() } : null,
    secondaryHoods: (u.secondaryHoods ?? []).map((h) => ({ id: h.id, name: h.name, city: h.city, since: new Date(h.since).toISOString() })),
    createdAt: u.createdAt?.toISOString(),
    closure: closureOf(u),
    legal: legalOf(u),
  };
}

/** Self-service account operations (the signed-in neighbour acting on themselves). */
@Injectable()
export class UsersService implements OnModuleInit {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly hoods: HoodsService,
    private readonly emailVerification: EmailVerificationService,
    private readonly notifications: NotificationsService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly config: ConfigService,
    private readonly storage: StorageService,
    private readonly lifecycle: AccountLifecycle,
    private readonly deletion: AccountDeletionService,
    private readonly jobs: JobsService,
    private readonly achievements: AchievementsService,
    @Optional() private readonly events?: IntegrationEventsService,
  ) {}

  onModuleInit() {
    // A profile photo is in use for as long as it is someone's photo (StorageService.sweepUnreferenced).
    this.storage.registerReferenceSource({
      name: "users",
      inUse: async (urls) => (await this.users.find({ photoURL: { $in: urls } }).select({ photoURL: 1 }).lean<Pick<User, "photoURL">[]>().exec()).map((u) => u.photoURL!),
    });
  }

  findByUid(uid: string): Promise<UserDocument | null> {
    return this.users.findOne({ uid }).exec();
  }

  /**
   * GET /users/me. First call creates the account and its verification token
   * in one transaction, then (after commit) sends the welcome email once.
   * Later calls — every sign-in — just return the profile.
   */
  async getOrCreateMe(token: DecodedIdToken): Promise<MeResponse> {
    // A provider like Google has already proven the address is theirs.
    const providerVerified = token.email_verified === true && token.firebase?.sign_in_provider !== "password";
    const existing = await this.findByUid(token.uid);
    if (existing) {
      // An existing account is never recreated or overwritten by signing in, whichever method is used:
      // name, photo, Hood, role and onboarding stay exactly as they are. Only two things can change here.
      let changed = false;
      // Deleted for good. (Their Firebase sign-in went with it; this covers a token issued just before.)
      if (existing.purgedAt) throw new GoneException("This account has been deleted.");
      // Closed because they're under 18: never restored, whatever the deletion mode (docs/compliance/ndpa.md §1).
      if (isUnderAgeClosure(existing) && existing.deletionDueAt) throw new GoneException("This account has been closed and is being deleted.");
      // Past its deletion date, with deletion running: it is about to go, and must not be half-restored meanwhile.
      if (existing.deletionDueAt && existing.deletionDueAt.getTime() <= Date.now() && this.config.get<string>("deletion.mode") === "live") {
        throw new GoneException("This account has been deleted.");
      }
      // A closed account stays closed when they sign in: `closure` tells the client to offer
      // "Reactivate" (POST /users/me/reactivate), as Nextdoor does, rather than restoring it silently.
      if (!existing.emailVerifiedAt && providerVerified) {
        // They signed up with a password and now use Google with the same address: no need to ask them to confirm it.
        existing.emailVerifiedAt = new Date();
        changed = true;
      }
      if (changed) {
        await existing.save();
        await this.events?.accountChanged(existing.uid);
      }
      return this.withAchievements(toMe(existing));
    }

    // No account for this sign-in, but maybe one for this address: someone whose Firebase sign-in was
    // deleted (by hand, in the Firebase console) and who signed in again, getting a new uid.
    if (token.email && (await this.takeOverOrphanedAccount(token))) return this.getOrCreateMe(token);

    let rawToken: string | undefined;
    let created: UserDocument;
    try {
      created = await withTransaction(this.connection, async (session) => {
        const [user] = await this.users.create(
          [
            {
              uid: token.uid,
              email: token.email ?? `${token.uid}@users.myhoodora.invalid`,
              displayName: token.name,
              photoURL: token.picture,
              provider: token.firebase?.sign_in_provider ?? "password",
              emailVerifiedAt: providerVerified ? new Date() : null,
            },
          ],
          { session },
        );
        if (!providerVerified && token.email) rawToken = await this.emailVerification.issue(token.uid, session);
        return user!;
      });
    } catch (err) {
      // Two first requests raced; the other one created the account.
      if ((err as { code?: number }).code === 11000) {
        const again = await this.findByUid(token.uid);
        if (again) return toMe(again);
        // Not this sign-in's own race: the address was taken by another account in the same moment.
        throw new ConflictException(EMAIL_TAKEN);
      }
      throw err;
    }

    if (token.email) {
      // After commit, outside the transaction; failures are recorded, not thrown.
      await this.emailVerification.sendWelcome(created, rawToken).catch(() => this.logger.warn("Welcome email could not be queued."));
    }
    return toMe(created);
  }

  /**
   * One account per email address. A sign-in with a new uid and an address that already has an account
   * takes that account over, keeping its profile, Hood, role and settings, but only if:
   * - the address is confirmed for the new sign-in (otherwise anyone could type it in and get the account);
   * - the old uid no longer exists in Firebase (Firebase allows one sign-in per address, so a live old uid
   *   means something is wrong, and nothing is changed).
   * Posts, messages and other content stay under the old uid. Returns whether it took one over.
   */
  private async takeOverOrphanedAccount(token: DecodedIdToken): Promise<boolean> {
    const email = token.email!.trim().toLowerCase();
    const holder = await this.users.findOne({ email, uid: { $ne: token.uid } }).exec();
    if (!holder) return false;
    if (token.email_verified !== true) {
      throw new ConflictException("This email address already has a myHoodora account. Confirm the address from the email we sent, or contact support.");
    }
    try {
      await getFirebaseAdmin().auth().getUser(holder.uid);
      this.logger.error(`Two Firebase sign-ins hold ${email}: ${holder.uid} and ${token.uid}. Nothing was changed.`);
      throw new ConflictException("This email address belongs to another myHoodora sign-in. Contact support and we'll sort it out.");
    } catch (err) {
      if (err instanceof ConflictException) throw err;
      if ((err as { code?: string }).code !== "auth/user-not-found") throw new ServiceUnavailableException("We couldn't check your account just now. Try again in a moment.");
    }
    const provider = token.firebase?.sign_in_provider ?? holder.provider;
    const moved = await withTransaction(this.connection, async (s) => {
      // Only while it still has the old uid: two first requests racing take it over once.
      const res = await this.users
        .updateOne({ _id: holder._id, uid: holder.uid }, { $set: { uid: token.uid, provider, ...(holder.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }) } }, { session: s })
        .exec();
      if (res.modifiedCount === 0) return false;
      await this.audit.record(
        { uid: token.uid, displayName: holder.displayName ?? email, role: holder.role } as Viewer,
        "account_relink",
        { type: "user", id: token.uid, label: holder.displayName ?? email },
        { reason: `Signed in again after the old Firebase sign-in (${holder.uid}) was deleted` },
        s,
      );
      return true;
    });
    if (moved) {
      this.logger.warn(`Account for ${email} moved from deleted Firebase uid ${holder.uid} to ${token.uid}.`);
      await this.events?.accountChanged(token.uid);
    }
    return true;
  }

  async me(uid: string): Promise<MeResponse> {
    const user = await this.findByUid(uid);
    if (!user) throw new NotFoundException("Profile not found. Sign in again to create it.");
    return this.withAchievements(toMe(user));
  }

  /** Their badges on their own profile, so the apps needn't ask for their public one as well. */
  private async withAchievements(me: MeResponse): Promise<MeResponse> {
    const achievements = await this.achievements.of(me.uid);
    return achievements.length ? { ...me, achievements } : me;
  }

  /**
   * PATCH /users/me — display name, bio, photo only. `photoURL: null` removes
   * the photo. A replaced or removed photo we stored is deleted afterwards.
   */
  async updateMe(uid: string, dto: UpdateMeDto): Promise<MeResponse> {
    const { photoURL, ...rest } = dto;
    const update = {
      $set: { ...rest, ...(photoURL && { photoURL }) },
      ...(photoURL === null && { $unset: { photoURL: 1 } }),
    };
    const before = await this.users.findOneAndUpdate({ uid }, update, { returnDocument: "before", runValidators: true }).exec();
    if (!before) throw new NotFoundException("Profile not found.");
    if (photoURL !== undefined && before.photoURL && before.photoURL !== photoURL) {
      // Only files this person uploaded through us are touched; Google/Apple photos are left alone.
      void this.storage.discardByUrl(uid, before.photoURL);
    }
    return toMe((await this.findByUid(uid))!);
  }

  /**
   * POST /users/me/email: change an address that was never confirmed (a typo at sign-up, or one they
   * can't reach). A confirmed address is the account's proven identity and can't be changed here.
   *
   * - Email-and-password sign-ins only (Google proves its own address, and it's confirmed already).
   * - A recent sign-in (the app asks for the password again first), so a phone left unlocked can't
   *   be used to take the account over.
   * - Firebase (where people sign in) and our record change together: if ours fails, Firebase is put
   *   back. Links sent to the old address are deleted and the new address gets its own.
   */
  async changeEmail(viewer: Viewer, token: DecodedIdToken, rawEmail: string): Promise<MeResponse> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.findByUid(viewer.uid);
    if (!user) throw new NotFoundException("Profile not found.");
    if (user.emailVerifiedAt || token.email_verified) throw new ConflictException("Your email address is confirmed, so it can't be changed.");
    if (token.firebase?.sign_in_provider !== "password") throw new BadRequestException("Your email comes from the account you sign in with, so it can't be changed here.");
    if (Date.now() / 1000 - token.auth_time > RECENT_SIGN_IN_S) throw new ForbiddenException(REAUTH_MESSAGE);
    if (email === user.email) throw new BadRequestException("That's already your email address.");
    if (await this.users.exists({ email, uid: { $ne: viewer.uid } })) throw new ConflictException(EMAIL_TAKEN);

    const firebase = getFirebaseAdmin().auth();
    try {
      await firebase.updateUser(viewer.uid, { email, emailVerified: false });
    } catch (err) {
      if ((err as { code?: string }).code === "auth/email-already-exists") throw new ConflictException(EMAIL_TAKEN);
      throw err;
    }
    try {
      await withTransaction(this.connection, async (s) => {
        await this.users.updateOne({ uid: viewer.uid }, { $set: { email, emailVerifiedAt: null } }, { session: s }).exec();
        await this.audit.record(viewer, "email_change", { type: "user", id: viewer.uid, label: user.displayName ?? viewer.uid }, { reason: "Changed before it was confirmed" }, s);
      });
    } catch (err) {
      // Never leave the two disagreeing: sign-in would use one address and our emails the other.
      await firebase.updateUser(viewer.uid, { email: user.email }).catch(() => this.logger.error(`Email change for ${viewer.uid} failed half-way; Firebase still has the new address.`));
      // Someone else took the address in the moment between the check above and this write.
      if ((err as { code?: number }).code === 11000) throw new ConflictException(EMAIL_TAKEN);
      throw err;
    }
    const updated = (await this.findByUid(viewer.uid))!;
    // myHoodora AI keeps the address it knows up to date (docs/integrations/myhoodora-ai.md §8).
    await this.events?.accountChanged(viewer.uid);
    await this.emailVerification.restartFor(updated).catch(() => this.logger.warn("Confirmation email for a changed address could not be queued."));
    return toMe(updated);
  }

  /**
   * Account writes before the first GET /users/me can find no document (it
   * failed or never ran). Create it from the token, exactly as sign-in would.
   */
  async ensureAccount(viewer: Viewer, token: DecodedIdToken): Promise<void> {
    if (!viewer.exists) await this.getOrCreateMe(token);
  }

  async completeOnboarding(uid: string, dto: OnboardingDto): Promise<MeResponse> {
    const set: Partial<User> = { isOnboarded: true };
    if (dto.displayName !== undefined) set.displayName = dto.displayName;
    if (dto.location !== undefined) set.location = dto.location;
    const firstTime = Boolean(await this.users.exists({ uid, isOnboarded: { $ne: true } }).exec());
    const user = await this.users.findOneAndUpdate({ uid }, { $set: set }, { returnDocument: "after", runValidators: true }).exec();
    if (!user) throw new NotFoundException("Profile not found.");
    if (firstTime) await this.queueWelcome(uid);
    return toMe(user);
  }

  /**
   * The team's welcome (contract §18), a few minutes from now so the app has registered the phone and
   * it also arrives as a push. One per person (the key, and the handler checks too); a problem here is
   * logged and never fails onboarding.
   */
  private async queueWelcome(uid: string): Promise<void> {
    if (!this.config.get<boolean>("supportWelcome.enabled")) return;
    const delayMs = this.config.get<number>("supportWelcome.delayMs") ?? 0;
    await this.jobs
      .enqueue(SUPPORT_WELCOME_JOB, { uid }, { dedupeKey: `${SUPPORT_WELCOME_JOB}:${uid}`, runAt: new Date(Date.now() + delayMs) })
      .catch((err: unknown) => this.logger.warn(`Couldn't queue the welcome for ${uid}: ${err instanceof Error ? err.message : String(err)}`));
  }

  /**
   * Address verification: match the point to an open Hood. Records every
   * attempt (last 10) so staff can review failures in the verification queue.
   * Outside every Hood, offers the close ones to ask to join (contract §16).
   *
   * The coordinates come from the caller, so this is only as strong as their honesty. It must at least
   * not let a verified neighbour walk from Hood to Hood: a point in a *different* Hood is 409 and they
   * stay where they are. Moving is a request staff review (contract §31), done with change_hood.
   */
  async verifyLocation(viewer: Viewer, dto: VerifyLocationDto) {
    const user = await this.findByUid(viewer.uid);
    if (!user) throw new NotFoundException("Profile not found.");
    if (user.verificationStatus === "rejected") {
      throw new ForbiddenException("Your address couldn't be verified. Contact support if you think that's wrong.");
    }
    const match = await this.hoods.findVerifiedMatch(dto.lng, dto.lat);
    // The neighbour confirmed a Hood (from the preview): never put them anywhere else.
    if (dto.neighborhoodId !== undefined && match?.neighborhoodId !== dto.neighborhoodId) {
      const hoods = await this.hoods.findManyByIds(match ? [dto.neighborhoodId, match.neighborhoodId] : [dto.neighborhoodId]);
      const chosen = hoods.get(dto.neighborhoodId)?.name ?? "the neighbourhood you chose";
      const actual = match && hoods.get(match.neighborhoodId)?.name;
      throw new ConflictException(actual ? `That pin is in ${actual}, not ${chosen}. Check it and confirm again.` : `That pin isn't in ${chosen} any more. Check it and confirm again.`);
    }
    const { movingFrom, tooSoon } = this.hoodMove(user, match?.neighborhoodId);

    const result = !match ? ("outside_coverage" as const) : tooSoon ? ("mismatch" as const) : ("matched" as const);
    // `source` only when the client sent it: a missing one stays missing (contract §47).
    const attempt = { at: new Date(), lat: dto.lat, lng: dto.lng, address: dto.address, ...(dto.source && { source: dto.source }), result };
    const attempts = [...(user.verificationAttempts ?? []), attempt].slice(-MAX_ATTEMPTS_KEPT);

    if (!match || tooSoon) {
      await this.users.updateOne({ uid: viewer.uid }, { $set: { lastKnownLocation: { lat: dto.lat, lng: dto.lng }, verificationAttempts: attempts } }).exec();
      if (tooSoon) throw new ConflictException(await this.tooSoonMessage(movingFrom!));
      return {
        verificationStatus: user.verificationStatus === "verified" ? "verified" : "unverified",
        reason: "outside_coverage" as const,
        nearbyHoods: await this.nearbyHoods(dto.lng, dto.lat),
      };
    }

    const changedHood = user.neighborhoodId !== match.neighborhoodId;
    const update = {
      $set: {
        neighborhoodId: match.neighborhoodId,
        verificationStatus: "verified" as const,
        verifiedAt: changedHood || !user.verifiedAt ? new Date() : user.verifiedAt,
        lastKnownLocation: { lat: dto.lat, lng: dto.lng },
        verificationAttempts: attempts,
        requestedHood: null,
      },
    };
    if (movingFrom) {
      // A neighbour moving themselves is recorded with the move, so staff can see it (and a pattern of it).
      const hoods = await this.hoods.findManyByIds([movingFrom, match.neighborhoodId]);
      const from = hoods.get(movingFrom)?.name ?? "another Hood";
      await withTransaction(this.connection, async (s) => {
        await this.users.updateOne({ uid: viewer.uid }, update, { session: s }).exec();
        await this.audit.record(
          viewer,
          "hood_self_change",
          { type: "user", id: viewer.uid, label: hoods.get(match.neighborhoodId)?.name ?? "another Hood" },
          { reason: dto.address ? `From ${from} · ${dto.address}` : `From ${from}` },
          s,
        );
      });
    } else {
      await this.users.updateOne({ uid: viewer.uid }, update).exec();
    }
    if (user.verificationStatus !== "verified") {
      await this.notifications.notify({ uids: [viewer.uid], type: "verification", title: "You're a verified neighbour", body: "Welcome to your Hood.", href: "/news-feed" });
    }
    return { verificationStatus: "verified" as const, neighborhoodId: match.neighborhoodId, distanceMeters: Math.round(match.distanceMeters) };
  }

  /**
   * What verifyLocation would do with a point, without doing it or recording anything: the Hood it
   * would join, or the Hoods near it to ask to join. The app shows this so the neighbour sees (and can
   * correct) their Hood before committing, then passes `hood.id` to verifyLocation (contract §29).
   */
  async previewLocation(viewer: Viewer, point: { lat: number; lng: number }): Promise<LocationPreview> {
    const match = await this.hoods.findVerifiedMatch(point.lng, point.lat);
    if (!match) return { hood: null, nearbyHoods: await this.nearbyHoods(point.lng, point.lat) };
    const [user, hood] = await Promise.all([this.findByUid(viewer.uid), this.hoods.findById(match.neighborhoodId)]);
    const move = user ? this.hoodMove(user, match.neighborhoodId) : null;
    return {
      hood: { id: match.neighborhoodId, name: hood.name, city: hood.city },
      distanceMeters: Math.round(match.distanceMeters),
      nearbyHoods: [],
      ...(move?.tooSoon && { cannotJoin: await this.tooSoonMessage(move.movingFrom!) }),
    };
  }

  /** Whether joining `matchId` would move a verified neighbour out of their Hood, and whether that is too soon (§26). */
  private hoodMove(user: Pick<User, "verificationStatus" | "neighborhoodId" | "verifiedAt">, matchId: string | undefined) {
    const movingFrom = matchId && user.verificationStatus === "verified" && user.neighborhoodId && user.neighborhoodId !== matchId ? user.neighborhoodId : undefined;
    // Since §31 a verified neighbour never moves themselves: they ask, and staff move them.
    const tooSoon = Boolean(movingFrom) && this.config.get<boolean>("verification.strictHoodAccess") !== false;
    return { movingFrom, tooSoon };
  }

  private async tooSoonMessage(movingFrom: string) {
    const current = (await this.hoods.findManyByIds([movingFrom])).get(movingFrom);
    return `You're a verified neighbour in ${current?.name ?? "another neighbourhood"}. If you've moved, ask us to move you: in the myHoodora app go to Your neighbourhoods, or contact us from Help, and our team will take care of it.`;
  }

  private nearbyHoods(lng: number, lat: number): Promise<NearbyHood[]> {
    return this.hoods.nearbyForJoin(lng, lat, this.config.get<number>("verification.nearbyBufferMeters") ?? 3000);
  }

  /**
   * Ask to join a Hood near your last address check. The Hood must be one the
   * server offers for that point (never trusted from the client). Puts you in
   * the staff verification queue; re-requesting replaces the request.
   */
  async requestHood(viewer: Viewer, hoodId: string): Promise<MeResponse> {
    const user = await this.findByUid(viewer.uid);
    if (!user) throw new NotFoundException("Profile not found.");
    if (user.verificationStatus === "verified") throw new ConflictException("You're already a verified neighbour.");
    if (user.verificationStatus === "rejected") {
      throw new ForbiddenException("Your address couldn't be verified. Contact support if you think that's wrong.");
    }
    const last = user.verificationAttempts?.[user.verificationAttempts.length - 1];
    const hood = last ? (await this.nearbyHoods(last.lng, last.lat)).find((h) => h.id === hoodId) : undefined;
    if (!hood) {
      const known = (await this.hoods.findManyByIds([hoodId])).get(hoodId);
      if (known && !isOpenHood(known)) throw new BadRequestException("That neighbourhood isn't taking new neighbours right now.");
      throw new BadRequestException("That neighbourhood isn't near your address.");
    }
    const updated = await withTransaction(this.connection, async (s) => {
      const doc = await this.users
        .findOneAndUpdate(
          { uid: viewer.uid, verificationStatus: { $in: ["unverified", "pending_review"] } },
          { $set: { verificationStatus: "pending_review", requestedHood: { id: hood.id, name: hood.name, requestedAt: new Date() } } },
          { returnDocument: "after", session: s },
        )
        .exec();
      if (!doc) throw new ConflictException("Your verification status just changed. Refresh and try again.");
      await this.audit.record(viewer, "hood_request", { type: "user", id: viewer.uid, label: hood.name }, { reason: last?.address }, s);
      return doc;
    });
    this.realtime.toStaff("queue.changed");
    return toMe(updated);
  }

  /** Withdraw a pending join request; 409 if nothing is pending. */
  async cancelHoodRequest(viewer: Viewer): Promise<MeResponse> {
    const updated = await withTransaction(this.connection, async (s) => {
      const before = await this.users
        .findOneAndUpdate(
          { uid: viewer.uid, verificationStatus: "pending_review", requestedHood: { $ne: null } },
          { $set: { verificationStatus: "unverified", requestedHood: null } },
          { session: s },
        )
        .exec();
      if (!before) throw new ConflictException("You don't have a pending request to join a neighbourhood.");
      await this.audit.record(viewer, "hood_request_cancel", { type: "user", id: viewer.uid, label: before.requestedHood!.name }, {}, s);
      return this.users.findOne({ uid: viewer.uid }).session(s).exec();
    });
    this.realtime.toStaff("queue.changed");
    return toMe(updated!);
  }

  /**
   * GET /users/:uid/public — name, Hood name, badge, bio. Never email,
   * address or coordinates. 410 for deactivated people, 404 for blocks (never say who blocked whom).
   * Visible to neighbours of their own Hood and, with "Nearby neighbourhoods too"
   * (privacy.profileVisibility), verified neighbours of the Hoods near it. Staff excepted. Beyond
   * that: 403 "restricted" when the viewer is in a nearby Hood and the owner kept it closed, and
   * 404 "outside your coverage" when the viewer is simply too far away for the owner's choice to matter.
   */
  async publicProfile(viewer: Viewer, uid: string): Promise<PublicProfile> {
    const target = await this.users.findOne({ uid }).lean<User>().exec();
    const staff = viewer.capabilities.includes("admin.access");
    if (!target) throw new NotFoundException("This neighbour isn't available.");
    if (target.deactivatedAt || target.purgedAt) throw new GoneException("This account has been deactivated.");
    // The official Hood Team account posts in every Hood, so anyone can see who it is.
    if (target.accountKind === "team") {
      return { uid: target.uid, displayName: target.displayName ?? "myHoodora Hood Team", photoURL: target.photoURL, bio: target.bio, verified: true, kind: "team" };
    }
    if (!staff && uid !== viewer.uid) {
      // `viewer.hoodId` is only set for a verified neighbour, so nobody else gets past here.
      const sameHood = Boolean(viewer.hoodId) && target.neighborhoodId === viewer.hoodId;
      if (!sameHood) {
        const inReach = Boolean(viewer.hoodId) && Boolean(target.neighborhoodId) && target.verificationStatus === "verified" && (await this.hoods.nearbyHoodIds(target.neighborhoodId!)).includes(viewer.hoodId!);
        const name = target.displayName ?? "This neighbour";
        if (!inReach) {
          // Nothing the owner chose: they simply live outside the viewer's neighbourhoods.
          throw new NotFoundException(`${name} is outside your neighbourhood coverage, so their profile isn't available to you.`);
        }
        if (target.preferences?.privacy?.profileVisibility !== "nearby") {
          throw new ForbiddenException(`${name} has restricted who can see their profile, so you can't view it.`);
        }
      }
    }
    if (uid !== viewer.uid && !staff) {
      const me = await this.users.findOne({ uid: viewer.uid }).select({ blockedUids: 1 }).lean<Pick<User, "blockedUids">>().exec();
      if (me?.blockedUids?.includes(uid) || target.blockedUids?.includes(viewer.uid)) throw new NotFoundException("This neighbour isn't available.");
    }
    const hood = target.neighborhoodId ? (await this.hoods.findManyByIds([target.neighborhoodId])).get(target.neighborhoodId) : undefined;
    const achievements = await this.achievements.of(uid);
    const showSince = target.preferences?.privacy?.showNeighbourSince !== false;
    return {
      uid: target.uid,
      displayName: target.displayName ?? "Neighbour",
      photoURL: target.photoURL,
      neighborhoodName: hood?.name,
      neighbourSince: showSince ? target.verifiedAt?.toISOString() : undefined,
      bio: target.bio,
      verified: target.verificationStatus === "verified",
      kind: "neighbour",
      ...(target.engagement?.badge && { badge: target.engagement.badge }),
      ...(achievements.length && { achievements }),
    };
  }

  /**
   * GET /users/search (contract §8 invites): verified, active neighbours in
   * the caller's own Hood, A to Z, or only those whose name matches. Blocks either way are hidden.
   */
  async search(viewer: Viewer, q: string, page: { skip?: number; limit?: number; messageable?: boolean } = {}): Promise<PublicProfile[]> {
    if (!viewer.hoodId) return [];
    const re = searchRegex(q);
    const hidden = await this.hiddenAuthorsFor(viewer.uid);
    const rows = await this.users
      .find({
        neighborhoodId: viewer.hoodId,
        verificationStatus: "verified",
        deactivatedAt: null,
        accountStatus: { $ne: "suspended" },
        uid: { $nin: [viewer.uid, ...hidden] },
        ...(re && { displayName: re }),
        ...(page.messageable && { "preferences.privacy.messaging": { $nin: ["nobody", "contacts"] } }),
      })
      // "ada" sorts beside "Ada", and the uid keeps two people of one name in the same order on every page.
      .collation({ locale: "en", strength: 2 })
      .sort({ displayName: 1, uid: 1 })
      .skip(page.skip ?? 0)
      .limit(page.limit ?? 20)
      .lean<User[]>()
      .exec();
    const hood = (await this.hoods.findManyByIds([viewer.hoodId])).get(viewer.hoodId);
    return rows.map((u) => ({
      uid: u.uid,
      displayName: u.displayName ?? "Neighbour",
      photoURL: u.photoURL,
      neighborhoodName: hood?.name,
      verified: true,
      kind: "neighbour" as const,
    }));
  }

  async getPreferences(uid: string): Promise<Preferences> {
    const user = await this.users.findOne({ uid }).select({ preferences: 1 }).lean<Pick<User, "preferences">>().exec();
    return mergePreferences(user?.preferences, {});
  }

  async updatePreferences(uid: string, dto: PreferencesDto): Promise<Preferences> {
    const current = await this.getPreferences(uid);
    const next = mergePreferences(current, dto as Partial<Preferences>);
    await this.users.updateOne({ uid }, { $set: { preferences: next } }).exec();
    return next;
  }

  async listBlocks(uid: string): Promise<string[]> {
    const user = await this.users.findOne({ uid }).select({ blockedUids: 1 }).lean<Pick<User, "blockedUids">>().exec();
    return user?.blockedUids ?? [];
  }

  async block(uid: string, target: string): Promise<string[]> {
    if (target === uid) throw new BadRequestException("You can't block yourself.");
    const user = await this.users
      .findOneAndUpdate({ uid, [`blockedUids.${MAX_BLOCKS - 1}`]: { $exists: false } }, { $addToSet: { blockedUids: target } }, { returnDocument: "after" })
      .exec();
    if (!user) throw new BadRequestException(`You can block up to ${MAX_BLOCKS} people.`);
    return user.blockedUids;
  }

  async unblock(uid: string, target: string): Promise<void> {
    await this.users.updateOne({ uid }, { $pull: { blockedUids: target } }).exec();
  }

  /**
   * Hide the account and everything it posted, and sign out everywhere; restored by signing in
   * within 30 days. Their posts and listings are hidden outright; what they wrote in other people's
   * threads stays, without their name or photo (authorCards). Safe to repeat: if hiding fails the
   * request fails with the sessions still live, so the app can simply try again.
   */
  /**
   * POST /users/me/deactivate. Either way the account closes now: content hidden, emails and pushes
   * stop, every session ends. "deactivate" keeps it until they reactivate; "delete" schedules deletion
   * for good in 7 days (an earlier date already set stands). An under-18 closure can't be changed here.
   */
  async deactivate(uid: string, dto: DeactivateDto): Promise<void> {
    const user = await this.users.findOne({ uid, purgedAt: null }).lean<User>().exec();
    if (!user) throw new GoneException("This account has been deleted.");
    if (isUnderAgeClosure(user)) throw new GoneException("This account has been closed and is being deleted.");
    const kind = dto.mode ?? "delete";
    const now = new Date();
    const deactivation = { reason: dto.reason, kind, ...(dto.details?.trim() && { details: dto.details.trim() }) };
    // The first time only: closing again doesn't change when it was closed.
    await this.users.updateOne({ uid, deactivatedAt: null }, { $set: { deactivatedAt: now } }).exec();
    if (kind === "deactivate") {
      // From "deleting" to just deactivated: that cancels the deletion.
      await this.users.updateOne({ uid }, { $set: { deactivation, deletionDueAt: null } }).exec();
    } else {
      const due = new Date(now.getTime() + (dto.mode ? DELETION_GRACE_MS : LEGACY_DELETION_GRACE_MS));
      await this.users.updateOne({ uid }, { $set: { deactivation } }).exec();
      // Never later than a date already set: asking again mustn't put the deletion off.
      await this.users.updateOne({ uid, $or: [{ deletionDueAt: null }, { deletionDueAt: { $gt: due } }] }, { $set: { deletionDueAt: due } }).exec();
    }
    await this.lifecycle.hide(uid);
    this.logger.log(`Account ${kind === "delete" ? "scheduled for deletion" : "deactivated"} (reason: ${dto.reason})`);
    await this.auth.revokeTokens(uid).catch(() => undefined);
    await this.events?.accountChanged(uid);
  }

  /**
   * POST /users/me/legal: they agreed to the Terms of Use and Privacy Policy. Only the current versions
   * can be agreed to (409 if either changed while they were reading). Each agreement is kept as a record.
   */
  async acceptLegal(uid: string, dto: LegalAcceptDto): Promise<MeResponse> {
    if (dto.terms !== CURRENT_LEGAL.terms || dto.privacy !== CURRENT_LEGAL.privacy) {
      throw new ConflictException("Our Terms or Privacy Policy changed while you were reading. Please read the latest version.");
    }
    const at = new Date();
    const via = dto.via ?? "prompt";
    const user = await this.users
      .findOneAndUpdate(
        { uid, purgedAt: null },
        {
          $push: {
            legalAcceptances: {
              $each: [
                { doc: "terms", version: dto.terms, at, via },
                { doc: "privacy", version: dto.privacy, at, via },
              ],
              $slice: -LEGAL_RECORDS_KEPT,
            },
          },
        },
        { new: true },
      )
      .exec();
    if (!user) throw new GoneException("This account has been deleted.");
    return toMe(user);
  }

  /**
   * POST /users/me/reactivate: they chose to come back. Content returns, emails resume, and a scheduled
   * deletion is cancelled. Refused (410) once deleted, past the deletion date, or closed as under 18.
   */
  async reactivate(uid: string): Promise<MeResponse> {
    const user = await this.users.findOne({ uid, purgedAt: null }).exec();
    if (!user) throw new GoneException("This account has been deleted.");
    if (isUnderAgeClosure(user)) throw new GoneException("This account has been closed and is being deleted.");
    if (user.deletionDueAt && user.deletionDueAt.getTime() <= Date.now() && this.config.get<string>("deletion.mode") === "live") {
      throw new GoneException("This account has been deleted.");
    }
    if (!user.deactivatedAt) return toMe(user);
    // Content first: if that fails they are still closed, and trying again finishes it.
    await this.lifecycle.unhide(uid);
    user.deactivatedAt = null;
    user.deactivation = null;
    user.deletionDueAt = null;
    await user.save();
    this.logger.log("Account reactivated");
    await this.events?.accountChanged(uid);
    return toMe(user);
  }

  /**
   * POST /users/me/age: the age check, once, before onboarding. The date of birth is used here and
   * dropped: what's kept is when they passed and how. Under 18, the account is closed on the spot and
   * deleted without the usual 30 days (closeAsUnderAge). Asked again after passing, it changes nothing.
   */
  async confirmAge(viewer: Viewer, birthDate: string): Promise<{ adult: true; profile: MeResponse } | { adult: false }> {
    const user = await this.users.findOne({ uid: viewer.uid, purgedAt: null }).exec();
    if (!user || user.deletionDueAt) throw new GoneException("This account has been closed.");
    if (user.ageConfirmedAt) return { adult: true, profile: toMe(user) };
    const verdict = ageVerdict(birthDate);
    if (verdict === null) throw new BadRequestException("Enter a real date of birth.");
    if (verdict === "needs_date") throw new BadRequestException("Enter your full date of birth: day, month and year.");
    if (verdict === "child") {
      await this.closeAsUnderAge(viewer.uid, viewer, "Said they were under 18 at the age check");
      return { adult: false };
    }
    user.ageConfirmedAt = new Date();
    user.ageAssurance = "self_declared_dob";
    await user.save();
    return { adult: true, profile: toMe(user) };
  }

  /**
   * Someone turned out to be under 18 (they said so, or staff found out): the NDPA lets us keep none
   * of a child's data without a parent's consent, which we don't collect. Their content is hidden and
   * sign-in turned off at once, and the account is queued for deletion now rather than in 30 days.
   * With DATA_DELETION_MODE other than "live" it stays closed and hidden until deletion is turned on.
   */
  async closeAsUnderAge(uid: string, actor: Pick<Viewer, "uid" | "displayName" | "role">, reason: string): Promise<void> {
    const now = new Date();
    const user = await this.users.findOneAndUpdate({ uid, purgedAt: null }, { $set: { deletionDueAt: now, deactivation: { reason: "under_age", kind: "delete" } } }).lean<User>().exec();
    if (!user) return;
    // Out of neighbours' sight like any deactivated account (an earlier deactivation keeps its date).
    await this.users.updateOne({ uid, deactivatedAt: null }, { $set: { deactivatedAt: now } }).exec();
    await this.lifecycle.hide(uid);
    await getFirebaseAdmin()
      .auth()
      .updateUser(uid, { disabled: true })
      .catch((err: { code?: string }) => {
        if (err?.code !== "auth/user-not-found") throw err;
      });
    await this.auth.revokeTokens(uid).catch(() => undefined);
    // The uid and why, never the date of birth: enough to show the account was closed for this.
    await this.audit.record(actor, "account_closed_under_age", { type: "user", id: uid, label: user.displayName ?? uid }, { reason });
    await this.deletion.enqueue(uid);
    await this.events?.accountChanged(uid);
    this.logger.log(`Account ${uid} closed: under 18. Queued for deletion.`);
  }

  /** uids the viewer shouldn't see (blocked either way). */
  async hiddenAuthorsFor(uid: string): Promise<string[]> {
    const [me, blockers] = await Promise.all([
      this.users.findOne({ uid }).select({ blockedUids: 1 }).lean<Pick<User, "blockedUids">>().exec(),
      this.users.find({ blockedUids: uid }).select({ uid: 1 }).lean<Pick<User, "uid">[]>().exec(),
    ]);
    return [...new Set([...(me?.blockedUids ?? []), ...blockers.map((b) => b.uid)])];
  }

  /**
   * Active, verified members of a Hood, a page at a time in uid order (for Hood-wide notifications).
   * Pass the last uid of one page as `afterUid` for the next; "" starts from the beginning.
   */
  /**
   * A page of the people a Hood's alerts reach: its verified neighbours, and verified neighbours who
   * read it as a secondary Hood (contract §31).
   */
  async membersOfHoodPage(hoodId: string, afterUid: string, limit: number): Promise<string[]> {
    const rows = await this.users
      .find({
        $or: [{ neighborhoodId: hoodId }, { "secondaryHoods.id": hoodId }],
        verificationStatus: "verified",
        deactivatedAt: null,
        accountStatus: { $ne: "suspended" },
        uid: { $gt: afterUid },
      })
      .sort({ uid: 1 })
      .select({ uid: 1 })
      .limit(limit)
      .lean<Pick<User, "uid">[]>()
      .exec();
    return rows.map((r) => r.uid);
  }

  /**
   * Small author cards embedded on posts/comments (contract §3, avoids N+1).
   *
   * Someone who has deactivated is "Former neighbour" with no photo and no Hood: what they wrote in
   * other people's threads, groups and conversations stays readable, but not under their name.
   * `forStaff` keeps the real name, for admin screens where moderation has to know who it is.
   * Someone whose account has been deleted is "Deleted User" to everyone: there is no name left.
   */
  async authorCards(uids: string[], opts: { forStaff?: boolean } = {}): Promise<Map<string, AuthorCard>> {
    const rows = await this.users
      .find({ uid: { $in: [...new Set(uids)] } })
      .select({ uid: 1, displayName: 1, photoURL: 1, neighborhoodId: 1, deactivatedAt: 1, purgedAt: 1, role: 1, accountKind: 1, "engagement.badge": 1 })
      .lean<Pick<User, "uid" | "displayName" | "photoURL" | "neighborhoodId" | "deactivatedAt" | "purgedAt" | "role" | "accountKind" | "engagement">[]>()
      .exec();
    const cards = new Map<string, AuthorCard>(
      rows.map((r) => [
        r.uid,
        r.purgedAt
          ? { uid: r.uid, displayName: DELETED_USER_NAME }
          : r.deactivatedAt && !opts.forStaff
            ? { uid: r.uid, displayName: FORMER_NEIGHBOUR }
            : {
                uid: r.uid,
                displayName: r.displayName ?? "Neighbour",
                photoURL: r.photoURL,
                neighborhoodId: r.neighborhoodId,
                ...(r.accountKind === "team" && { kind: "team" as const }),
                // Staff are labelled where they speak, so neighbours know who is answering.
                ...(r.role && r.role !== "member" && r.accountKind !== "team" && { staff: true }),
                ...(r.engagement?.badge && { badge: r.engagement.badge }),
              },
      ]),
    );
    // The stand-in left in a conversation where a deleted person's uid used to be.
    if (uids.includes(DELETED_USER_UID)) cards.set(DELETED_USER_UID, { uid: DELETED_USER_UID, displayName: DELETED_USER_NAME });
    return cards;
  }
}
