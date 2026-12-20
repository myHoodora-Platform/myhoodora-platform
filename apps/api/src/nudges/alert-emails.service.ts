import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { CommunicationsService } from "../communications/communications.service";
import { urgentAlertEmail } from "../communications/templates/email-templates";
import { HoodsService } from "../hoods/hoods.service";
import { JobsService } from "../jobs/jobs.service";
import { PostsService } from "../posts/posts.service";
import { User, type UserDocument } from "../users/schemas/user.schema";
import { ALERT_EMAIL_JOB } from "./nudge-jobs";
import { MAY_EMAIL_ACTIVITY } from "./message-emails.service";

/** Neighbours read per page. */
const PAGE = 200;
/** Between emails, like broadcasts: the provider allows a few a second. */
export const EMAIL_PAUSE_MS = process.env.NODE_ENV === "test" ? 0 : 550;
/** An alert older than this isn't emailed about any more (a job that waited out an outage). */
const TOO_LATE_MS = 6 * 3_600_000;

/**
 * Urgent alerts by email (docs/api-contract.md §58): a second channel for neighbours who haven't seen
 * the alert in the app. Runs after the pushes (posts.service.ts fanOutAlert records it), a page at a
 * time, and stops if the alert is ended, downgraded or removed meanwhile. Safe to repeat: one key per
 * alert and person.
 */
@Injectable()
export class AlertEmailsService implements OnModuleInit {
  private readonly logger = new Logger("AlertEmails");
  private readonly appUrl: string;

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly posts: PostsService,
    private readonly hoods: HoodsService,
    private readonly comms: CommunicationsService,
    private readonly jobs: JobsService,
    config: ConfigService,
  ) {
    this.appUrl = config.get<string>("appUrl") ?? "";
  }

  onModuleInit() {
    this.jobs.register(ALERT_EMAIL_JOB, (p) => this.run(String(p.postId)).then(() => undefined));
  }

  async run(postId: string, now = new Date()): Promise<number> {
    let p = await this.posts.findRaw(postId);
    if (!p || !this.stillUrgent(p, now)) return 0;
    const postedAt = p.createdAt ?? now;
    const { message } = this.posts.read(p);
    const hood = await this.hoods.findById(p.neighborhoodId).then((h) => h.name, () => undefined);
    const href = `${this.appUrl}/p/${postId}`;
    let after = "";
    let sent = 0;
    for (;;) {
      const page = await this.users
        .find({
          ...MAY_EMAIL_ACTIVITY,
          $or: [{ neighborhoodId: p.neighborhoodId }, { "secondaryHoods.id": p.neighborhoodId }],
          verificationStatus: "verified",
          uid: { $gt: after, $ne: p.authorUid },
          blockedUids: { $ne: p.authorUid },
          "preferences.notifications.urgent_alerts.email": { $ne: false },
          // Seen it already: they opened myHoodora after it went up.
          $and: [{ $or: [{ lastSeenAt: null }, { lastSeenAt: { $lt: postedAt } }] }],
        })
        .sort({ uid: 1 })
        .select({ uid: 1, email: 1, displayName: 1 })
        .limit(PAGE)
        .lean<Pick<User, "uid" | "email" | "displayName">[]>()
        .exec();
      for (const u of page) {
        await this.comms.sendEmail({
          uid: u.uid,
          to: u.email,
          type: "urgent_alert",
          email: urgentAlertEmail({ name: u.displayName, alertCategory: p.alertCategory ?? "safety", hood, message, href, settingsUrl: `${this.appUrl}/settings/notifications` }),
          idempotencyKey: `urgent-alert:${postId}:${u.uid}`,
        });
        sent++;
        if (EMAIL_PAUSE_MS) await new Promise((r) => setTimeout(r, EMAIL_PAUSE_MS));
      }
      if (page.length < PAGE) break;
      after = page[page.length - 1]!.uid;
      // Ended or removed while we were sending: the rest aren't told about something that's over.
      p = await this.posts.findRaw(postId);
      if (!p || !this.stillUrgent(p, now)) break;
    }
    if (sent) this.logger.log(`Emailed ${sent} neighbour(s) about urgent alert ${postId}.`);
    return sent;
  }

  private stillUrgent(p: { category?: string; urgent?: boolean; isActive?: boolean; removedAt?: Date | null; resolvedAt?: Date | null; createdAt?: Date }, now: Date): boolean {
    return p.category === "alert" && !!p.urgent && p.isActive !== false && !p.removedAt && !p.resolvedAt && now.getTime() - (p.createdAt ?? now).getTime() < TOO_LATE_MS;
  }
}
