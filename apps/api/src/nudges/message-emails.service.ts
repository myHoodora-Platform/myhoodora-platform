import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { Conversation, type ConversationDocument } from "../chat/chat.schemas";
import { CommunicationsService } from "../communications/communications.service";
import { messageWaitingEmail } from "../communications/templates/email-templates";
import { JobsService } from "../jobs/jobs.service";
import { DEFAULT_PREFERENCES } from "../users/domain/preferences";
import { User, type UserDocument } from "../users/schemas/user.schema";
import { messageEmailKey, shouldEmailMessage } from "./domain/nudge-rules";
import { MESSAGE_EMAIL_JOB } from "./nudge-jobs";

/** Who may be emailed about their own activity: a confirmed address, an open account. */
export const MAY_EMAIL_ACTIVITY = {
  emailVerifiedAt: { $ne: null },
  deactivatedAt: null,
  purgedAt: null,
  accountStatus: { $ne: "suspended" as const },
  accountKind: { $ne: "team" as const },
};

/**
 * The email for a message nobody has read (docs/api-contract.md §58). Chat records a job when a message
 * is sent (nudge-jobs.ts); half an hour later this looks at each member: still unread, not muted, not a
 * request, and they haven't used myHoodora since? Then one email, at most one per conversation a day.
 */
@Injectable()
export class MessageEmailsService implements OnModuleInit {
  private readonly appUrl: string;

  constructor(
    @InjectModel(Conversation.name) private readonly conversations: Model<ConversationDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly comms: CommunicationsService,
    private readonly jobs: JobsService,
    config: ConfigService,
  ) {
    this.appUrl = config.get<string>("appUrl") ?? "";
  }

  onModuleInit() {
    this.jobs.register(MESSAGE_EMAIL_JOB, (p) => this.run(String(p.conversationId), new Date(String(p.messageAt))).then(() => undefined));
  }

  /** Returns how many were emailed. Safe to repeat: each email's key is per conversation, person and day. */
  async run(conversationId: string, messageAt: Date, now = new Date()): Promise<number> {
    const c = await this.conversations.findOne({ _id: conversationId, removedAt: null }).lean().exec();
    const last = c?.lastMessage;
    if (!c || !last || last.system) return 0;
    const waiting = c.members.filter((m) =>
      shouldEmailMessage({ unread: m.unread, lastReadAt: m.lastReadAt, lastSeenAt: null, messageAt, muted: !!m.mutedUntil && new Date(m.mutedUntil) > now, request: !!m.requestedAt }),
    );
    if (!waiting.length) return 0;
    const people = await this.users
      .find({ uid: { $in: [...waiting.map((m) => m.uid), last.senderUid] } })
      .select({ uid: 1, email: 1, displayName: 1, preferences: 1, lastSeenAt: 1, emailVerifiedAt: 1, deactivatedAt: 1, purgedAt: 1, accountStatus: 1, accountKind: 1, blockedUids: 1 })
      .lean<User[]>()
      .exec();
    const byUid = new Map(people.map((u) => [u.uid, u]));
    const from = byUid.get(last.senderUid)?.displayName ?? "A neighbour";
    const group = c.kind === "group" ? (c.title ?? "your group") : undefined;
    let sent = 0;
    for (const m of waiting) {
      const u = byUid.get(m.uid);
      if (!u || !mayEmail(u) || u.blockedUids?.includes(last.senderUid)) continue;
      if (!(u.preferences?.notifications?.messages?.email ?? DEFAULT_PREFERENCES.notifications.messages.email)) continue;
      if (!shouldEmailMessage({ unread: m.unread, lastReadAt: m.lastReadAt, lastSeenAt: u.lastSeenAt, messageAt, muted: false, request: false })) continue;
      await this.comms.sendEmail({
        uid: u.uid,
        to: u.email,
        type: "message_waiting",
        email: messageWaitingEmail({ name: u.displayName, from, group, count: m.unread, href: `${this.appUrl}/inbox/${conversationId}`, settingsUrl: `${this.appUrl}/settings/notifications` }),
        idempotencyKey: messageEmailKey(conversationId, u.uid, messageAt),
      });
      sent++;
    }
    return sent;
  }
}

/** The same test as MAY_EMAIL_ACTIVITY, for a person already loaded. */
export function mayEmail(u: Pick<User, "email" | "emailVerifiedAt" | "deactivatedAt" | "purgedAt" | "accountStatus" | "accountKind">): boolean {
  return Boolean(u.email && u.emailVerifiedAt && !u.deactivatedAt && !u.purgedAt && u.accountStatus !== "suspended" && u.accountKind !== "team");
}
