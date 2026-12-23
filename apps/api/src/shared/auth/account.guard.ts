import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { InjectModel } from "@nestjs/mongoose";
import type { DecodedIdToken } from "firebase-admin/auth";
import { Model } from "mongoose";
import { ActivityService } from "../../activity/activity.service";
import { User, UserDocument } from "../../users/schemas/user.schema";
import { capabilitiesOf, effectiveAccountStatus } from "../authz/roles";
import { IS_PUBLIC_KEY } from "./public.decorator";
import { ALLOW_SUSPENDED_KEY, type Viewer } from "./viewer";

/**
 * Runs after FirebaseAuthGuard. Loads our user record once per request and
 * attaches `request.viewer` (role, account state, Hood, capabilities).
 * Suspended accounts are blocked everywhere except @AllowSuspended routes.
 *
 * `viewer.hoodId` is what every Hood-scoped read checks, so this is where "who may read a Hood" is
 * decided: only a verified neighbour has one. A Hood left on the record of someone unverified,
 * pending or rejected grants nothing (HOOD_ACCESS_STRICT=false restores the old rule: any Hood on record).
 */
@Injectable()
export class AccountGuard implements CanActivate {
  private readonly strictHoodAccess: boolean;
  private readonly requireConfirmedEmail: boolean;
  private readonly requireAgeCheck: boolean;

  constructor(
    private readonly reflector: Reflector,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    config: ConfigService,
    private readonly activity: ActivityService,
  ) {
    this.strictHoodAccess = config.get<boolean>("verification.strictHoodAccess") !== false;
    this.requireConfirmedEmail = config.get<boolean>("verification.requireConfirmedEmail") !== false;
    this.requireAgeCheck = config.get<boolean>("verification.requireAgeCheck") !== false;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    const req = context.switchToHttp().getRequest<{ user?: DecodedIdToken; viewer?: Viewer; path: string; headers: Record<string, string | string[] | undefined> }>();
    if (!req.user) return true; // FirebaseAuthGuard already rejected unauthenticated requests.

    const doc = await this.users.findOne({ uid: req.user.uid }).lean<User>().exec();
    // "Sign out everywhere": refused here from our own record, so it takes effect on every instance
    // at once without waiting for anything to be re-checked with Firebase.
    if (doc?.sessionsRevokedAt && req.user.auth_time * 1000 < doc.sessionsRevokedAt.getTime()) {
      throw new UnauthorizedException("Invalid or expired token");
    }
    const verificationStatus = doc?.verificationStatus ?? "unverified";
    // Confirmed with us (our emailed link), or already proved by the sign-in provider (Google).
    const emailVerified = Boolean(doc?.emailVerifiedAt) || req.user.email_verified === true;
    const subject = {
      role: doc?.role ?? "member",
      accountStatus: doc?.accountStatus ?? "active",
      verificationStatus,
      hoodId: (verificationStatus === "verified" || !this.strictHoodAccess ? doc?.neighborhoodId : null) || null,
      restrictedUntil: doc?.restrictedUntil ?? null,
      emailConfirmed: emailVerified || !this.requireConfirmedEmail,
      ageConfirmed: Boolean(doc?.ageConfirmedAt) || !this.requireAgeCheck,
    } as const;

    const viewer: Viewer = {
      uid: req.user.uid,
      email: doc?.email ?? req.user.email,
      emailVerified,
      displayName: doc?.displayName,
      role: subject.role,
      accountStatus: effectiveAccountStatus(subject),
      verificationStatus: subject.verificationStatus,
      hoodId: subject.hoodId,
      readableHoodIds: subject.hoodId ? [subject.hoodId, ...(doc?.secondaryHoods ?? []).map((h) => h.id).filter((id) => id !== subject.hoodId)] : [],
      capabilities: doc?.deactivatedAt ? [] : capabilitiesOf(subject),
      exists: Boolean(doc),
      ageConfirmed: subject.ageConfirmed,
    };
    req.viewer = viewer;

    const allowSuspended = this.reflector.getAllAndOverride<boolean>(ALLOW_SUSPENDED_KEY, [context.getHandler(), context.getClass()]);
    if (viewer.accountStatus === "suspended" && !allowSuspended) {
      throw new ForbiddenException("This account is suspended.");
    }
    // Closed by its owner: only the routes that let them see that and reactivate (or sign out) work.
    if (doc?.deactivatedAt && !allowSuspended) {
      throw new ForbiddenException("This account is deactivated. Reactivate it to use myHoodora again.");
    }
    if (doc && !doc.deactivatedAt && viewer.accountStatus !== "suspended") {
      this.activity.touch({ uid: viewer.uid, hoodId: viewer.hoodId, verified: verificationStatus === "verified" }, { path: req.path, userAgent: String(req.headers["user-agent"] ?? "") });
    }
    return true;
  }
}
