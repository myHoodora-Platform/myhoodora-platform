import { ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectModel } from "@nestjs/mongoose";
import { randomBytes } from "node:crypto";
import { Model, type QueryFilter } from "mongoose";
import { CommunicationsService } from "../communications/communications.service";
import { newsEmail, type RenderedEmail } from "../communications/templates/email-templates";
import { User, type UserDocument } from "../users/schemas/user.schema";

/** Where a yes or no came from, kept with it as the record of consent (docs/compliance/ndpa.md §5). */
export const NEWS_EMAIL_VIA = ["settings", "ask_card", "unsubscribe_link", "unsubscribe_page", "complaint", "bounce"] as const;
export type NewsEmailVia = (typeof NEWS_EMAIL_VIA)[number];
/** Answers kept per person, newest last. */
const RECORDS_KEPT = 20;

/** Who may be sent news by email: said yes, proved the address is theirs, and the account is open. The only definition of it. */
export const MAY_EMAIL_NEWS: QueryFilter<User> = {
  "newsEmails.on": true,
  emailVerifiedAt: { $ne: null },
  deactivatedAt: null,
  purgedAt: null,
  accountStatus: { $ne: "suspended" as const },
};

/** Which emails an unsubscribe link is about. */
export const EMAIL_LISTS = ["news", "digest"] as const;
export type EmailList = (typeof EMAIL_LISTS)[number];

export interface LinkView {
  list: EmailList;
  on: boolean;
  /** Masked: "a•••@gmail.com". */
  email: string;
  /** The digest's current frequency, while it's on. */
  frequency?: "daily" | "weekly";
}

export interface NewsEmailsView {
  on: boolean;
  /** They have said yes or no at some point: don't ask again. */
  answered: boolean;
  /** Their address is confirmed, so they can say yes. */
  canTurnOn: boolean;
}

/**
 * News and greetings by email. Separate from every other email on purpose: nobody gets one unless
 * they said yes (the Privacy Policy promises it), each carries a one-click unsubscribe, and a no
 * takes effect at once. Broadcasts by email go through here (admin/broadcasts.service.ts).
 */
@Injectable()
export class NewsEmailsService implements OnModuleInit {
  private readonly logger = new Logger("NewsEmails");
  private readonly appUrl: string;

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly comms: CommunicationsService,
    config: ConfigService,
  ) {
    this.appUrl = config.get<string>("appUrl")!;
  }

  onModuleInit() {
    // Marked as spam, or the address doesn't exist: stop, as surely as if they had unsubscribed.
    this.comms.onUndeliverable(async (uid, type, status) => {
      if (type !== "broadcast") return;
      await this.record(uid, false, status === "complained" ? "complaint" : "bounce");
    });
  }

  async view(uid: string): Promise<NewsEmailsView> {
    const u = await this.users.findOne({ uid }).select({ newsEmails: 1, emailVerifiedAt: 1 }).lean<Pick<User, "newsEmails" | "emailVerifiedAt">>().exec();
    return { on: u?.newsEmails?.on ?? false, answered: Boolean(u?.newsEmails), canTurnOn: Boolean(u?.emailVerifiedAt) };
  }

  async set(uid: string, on: boolean, via: NewsEmailVia): Promise<NewsEmailsView> {
    // Saying yes for an address nobody has proved is theirs would let one person sign another up.
    if (on && !(await this.view(uid)).canTurnOn) throw new ConflictException("Confirm your email address first, then turn this on.");
    await this.record(uid, on, via);
    return this.view(uid);
  }

  private async record(uid: string, on: boolean, via: NewsEmailVia): Promise<void> {
    const now = new Date();
    await this.users
      .updateOne({ uid }, { $set: { newsEmails: { on, at: now, via } }, $push: { newsEmailRecords: { $each: [{ on, at: now, via }], $slice: -RECORDS_KEPT } } })
      .exec();
  }

  // ── The link in each email: works signed out ─────────────────────────────

  /**
   * What the unsubscribe page shows. The address is masked: the link may have been forwarded. The same
   * link stops news (`list` "news") or the neighbourhood digest (`list` "digest", nudges/digest.service.ts).
   */
  async byToken(token: string, list: EmailList = "news"): Promise<LinkView> {
    const u = await this.users.findOne({ newsEmailToken: token, purgedAt: null }).select({ email: 1, newsEmails: 1, preferences: 1 }).lean<User>().exec();
    if (!u) throw new NotFoundException("This link isn't valid any more.");
    const [name = "", domain = ""] = u.email.split("@");
    const email = `${name.slice(0, 1)}•••@${domain}`;
    if (list === "digest") {
      const digest = u.preferences?.digest ?? "daily";
      return { list, on: digest !== "off", email, ...(digest !== "off" && { frequency: digest }) };
    }
    return { list, on: u.newsEmails?.on ?? false, email };
  }

  /** `frequency`: what to go back to when they undo a digest unsubscribe (default daily). */
  async setByToken(token: string, on: boolean, via: "unsubscribe_link" | "unsubscribe_page", list: EmailList = "news", frequency?: "daily" | "weekly"): Promise<LinkView> {
    const u = await this.users.findOne({ newsEmailToken: token, purgedAt: null }).select({ uid: 1 }).lean<Pick<User, "uid">>().exec();
    if (!u) throw new NotFoundException("This link isn't valid any more.");
    if (list === "digest") await this.users.updateOne({ uid: u.uid }, { $set: { "preferences.digest": on ? (frequency ?? "daily") : "off" } }).exec();
    else await this.record(u.uid, on, via);
    return this.byToken(token, list);
  }

  // ── Sending ──────────────────────────────────────────────────────────────

  render(p: { title: string; body: string; name?: string; href?: string; token: string }): { email: RenderedEmail; headers: Record<string, string> } {
    const t = encodeURIComponent(p.token);
    return {
      email: newsEmail({
        subject: p.title,
        name: p.name,
        body: p.body,
        cta: { href: `${this.appUrl}${p.href ?? "/news-feed"}`, label: "Open myHoodora" },
        unsubscribeUrl: `${this.appUrl}/unsubscribe?t=${t}`,
        settingsUrl: `${this.appUrl}/settings/notifications`,
      }),
      // RFC 8058: Gmail, Yahoo and Apple Mail show their own Unsubscribe button and POST to this address.
      headers: { "List-Unsubscribe": `<${this.appUrl}/api/unsubscribe?t=${t}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    };
  }

  /** One news email to one person, if they may still have it at this moment. "skipped": not subscribed (any more). */
  async sendTo(uid: string, p: { title: string; body: string; href?: string; broadcastId: string }): Promise<"sent" | "failed" | "skipped"> {
    const u = await this.users.findOne({ ...MAY_EMAIL_NEWS, uid }).select({ uid: 1, email: 1, displayName: 1, newsEmailToken: 1 }).lean<User>().exec();
    if (!u) return "skipped";
    const token = u.newsEmailToken ?? (await this.makeToken(uid));
    const { email, headers } = this.render({ ...p, name: u.displayName, token });
    const row = await this.comms.sendEmail({ uid, to: u.email, type: "broadcast", email, headers, idempotencyKey: `broadcast:${p.broadcastId}:${uid}` });
    return row?.status === "failed" ? "failed" : "sent";
  }

  /** The admin's own copy, to check before sending. Not counted, and its link unsubscribes nobody. */
  async sendTest(to: { uid: string; email?: string; displayName?: string }, p: { title: string; body: string; href?: string }): Promise<void> {
    if (!to.email) throw new ConflictException("Your account has no email address.");
    const { email } = this.render({ ...p, name: to.displayName, token: "test" });
    const row = await this.comms.sendEmail({ uid: to.uid, to: to.email, type: "broadcast_test", email: { ...email, subject: `[Test] ${email.subject}` }, idempotencyKey: `broadcast-test:${to.uid}:${randomBytes(8).toString("hex")}` });
    if (row?.status === "failed") throw new ConflictException("The test email couldn't be sent. Check the email provider.");
  }

  /** Their unsubscribe secret, made the first time it's needed (the digest's link uses it too). */
  async tokenFor(uid: string): Promise<string> {
    const u = await this.users.findOne({ uid }).select({ newsEmailToken: 1 }).lean<Pick<User, "newsEmailToken">>().exec();
    return u?.newsEmailToken ?? this.makeToken(uid);
  }

  /** Made once per person, kept for good: links in old emails must keep working. */
  private async makeToken(uid: string): Promise<string> {
    const token = randomBytes(24).toString("base64url");
    await this.users.updateOne({ uid, newsEmailToken: { $exists: false } }, { $set: { newsEmailToken: token } }).exec();
    const u = await this.users.findOne({ uid }).select({ newsEmailToken: 1 }).lean<Pick<User, "newsEmailToken">>().exec();
    return u?.newsEmailToken ?? token;
  }
}
