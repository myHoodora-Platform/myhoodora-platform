import { BadRequestException, Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { isValidObjectId, Model, Types } from "mongoose";
import { PUSH_PROVIDER, type PushProvider } from "../communications/providers/providers";
import { lagosDay } from "../engagement/domain/streak";
import { JobsService } from "../jobs/jobs.service";
import { AccountLifecycle } from "../users/account-lifecycle";
import { PushDevice, PushDeviceDocument, type PushPlatform } from "./push-device.schema";
import { PushOpen, PushSend, type PushSendDocument } from "./push-send.schema";

/** Phones one person can have registered; registering another drops the one unused longest. */
export const MAX_DEVICES_PER_PERSON = 10;
/** Recipients whose devices are looked up per database round trip. */
const LOOKUP_BATCH = 1_000;
/** Expo has most receipts ready after 15 minutes and keeps them a day. */
const RECEIPTS_AFTER_MS = 15 * 60_000;
const RECEIPTS_JOB = "push.receipts";

/** What a push says, and where tapping it goes (`href` is the in-app route, the same one the web uses). */
export interface PushPayload {
  title: string;
  body?: string;
  href: string;
  type: string;
  kind?: string;
  subjectId?: string;
  /** An https picture, shown under the words on Android. */
  image?: string;
  /** Groups several sends of the same thing in the figures, e.g. "broadcast:<id>". Not sent to the phone. */
  ref?: string;
}

/**
 * Phones registered for push, and delivery to them. NotificationsService decides who should hear
 * about something and whether they want it pushed; this only delivers, after the notification is
 * stored. A push that fails is logged and dropped: the notification itself is already in the app.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger("Push");
  /** Deliveries still in flight, so tests (and a graceful shutdown) can wait for them. */
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    @InjectModel(PushDevice.name) private readonly devices: Model<PushDeviceDocument>,
    @InjectModel(PushSend.name) private readonly sends: Model<PushSendDocument>,
    @InjectModel(PushOpen.name) private readonly opens: Model<PushOpen>,
    @Inject(PUSH_PROVIDER) private readonly provider: PushProvider,
    private readonly accounts: AccountLifecycle,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    this.accounts.register({
      name: "push devices",
      purge: async (uid, dryRun) => ({
        pushDevices: dryRun ? await this.devices.countDocuments({ uid }).exec() : await this.removeAll(uid),
        pushOpens: dryRun ? await this.opens.countDocuments({ uid }).exec() : (await this.opens.deleteMany({ uid }).exec()).deletedCount,
      }),
    });
    this.jobs.register(RECEIPTS_JOB, (p) => this.readReceipts(String(p.sendId), (p.tickets as [string, string][]) ?? []));
  }

  /** Called by the app on each launch while signed in. Moves the token to this person if someone else had it. */
  async register(uid: string, token: string, platform: PushPlatform): Promise<void> {
    if (!this.provider.accepts(token)) throw new BadRequestException("That isn't a push token this server can use.");
    await this.devices.updateOne({ token }, { $set: { uid, platform, lastSeenAt: new Date() } }, { upsert: true }).exec();
    const extra = await this.devices.find({ uid }).sort({ lastSeenAt: -1 }).skip(MAX_DEVICES_PER_PERSON).select({ _id: 1 }).lean().exec();
    if (extra.length) await this.devices.deleteMany({ _id: { $in: extra.map((d) => d._id) } }).exec();
  }

  /** Log out on this phone. Only the person it belongs to can remove it; anything else is a quiet no-op. */
  async unregister(uid: string, token: string): Promise<void> {
    await this.devices.deleteOne({ uid, token }).exec();
  }

  /** Sign out everywhere, and account deletion. */
  async removeAll(uid: string): Promise<number> {
    return (await this.devices.deleteMany({ uid }).exec()).deletedCount;
  }

  /** Who of these has at least one phone or browser registered for push. */
  async reachable(uids: string[]): Promise<Set<string>> {
    if (!uids.length) return new Set();
    return new Set((await this.devices.distinct("uid", { uid: { $in: uids } }).exec()) as string[]);
  }

  /** Push to everyone listed, in the background. Never throws and never holds up the caller. */
  deliver(uids: string[], payload: PushPayload): void {
    if (!uids.length) return;
    const job = this.deliverNow(uids, payload)
      .catch((err: Error) => this.logger.warn(`Push delivery failed: ${err.message}`))
      .finally(() => this.inFlight.delete(job));
    this.inFlight.add(job);
  }

  /** Resolves once every delivery started so far has finished. */
  async settled(): Promise<void> {
    while (this.inFlight.size) await Promise.all([...this.inFlight]);
  }

  private async deliverNow(uids: string[], payload: PushPayload): Promise<void> {
    const data: Record<string, string> = { href: payload.href, type: payload.type };
    if (payload.kind) data.kind = payload.kind;
    if (payload.subjectId) data.subjectId = payload.subjectId;
    // The phone sends this back when the push is tapped (POST /push/opened).
    const sendId = new Types.ObjectId();
    data.pushId = String(sendId);
    const tally = { people: uids.length, reachable: 0, devices: 0, accepted: 0, failed: 0 };

    for (let i = 0; i < uids.length; i += LOOKUP_BATCH) {
      const devices = await this.devices.find({ uid: { $in: uids.slice(i, i + LOOKUP_BATCH) } }).select({ token: 1, uid: 1 }).lean<{ _id: Types.ObjectId; token: string; uid: string }[]>().exec();
      if (!devices.length) continue;
      const outcomes = await this.provider.send(devices.map((d) => ({ token: d.token, title: payload.title, body: payload.body, data, image: payload.image })));
      const dead = devices.filter((_, n) => { const o = outcomes[n]; return o && !o.ok && o.unregistered; }).map((d) => d.token);
      if (dead.length) await this.devices.deleteMany({ token: { $in: dead } }).exec();
      const failed = outcomes.filter((o) => !o.ok).length - dead.length;
      if (failed > 0) this.logger.warn(`${failed} of ${devices.length} push(es) were not accepted by ${this.provider.name}.`);

      tally.reachable += new Set(devices.map((d) => d.uid)).size;
      tally.devices += devices.length;
      tally.accepted += outcomes.filter((o) => o.ok).length;
      tally.failed += outcomes.filter((o) => !o.ok).length;
      const tickets = devices.flatMap((d, n): [string, string][] => { const o = outcomes[n]; return o?.ok && o.ticketId ? [[o.ticketId, String(d._id)]] : []; });
      if (tickets.length && this.provider.receipts) {
        await this.jobs
          .enqueue(RECEIPTS_JOB, { sendId: String(sendId), tickets }, { runAt: new Date(Date.now() + RECEIPTS_AFTER_MS), maxAttempts: 3 })
          .catch((err: Error) => this.logger.warn(`Couldn't ask for push receipts: ${err.message}`));
      }
    }
    // Nobody in the audience has the app: nothing was sent, so there is nothing to report.
    if (!tally.devices) return;
    const now = new Date();
    await this.sends.create({ _id: sendId, type: payload.type, ...(payload.kind && { kind: payload.kind }), ...(payload.ref && { ref: payload.ref }), day: lagosDay(now), ...tally, createdAt: now });
  }

  /** The "push.receipts" job: what Apple and Google made of each push. The count is the last step, so a failed run counts nothing. */
  private async readReceipts(sendId: string, tickets: [string, string][]): Promise<void> {
    if (!this.provider.receipts || !tickets.length) return;
    const receipts = await this.provider.receipts(tickets.map(([ticket]) => ticket));
    const dead: string[] = [];
    let ok = 0;
    let refused = 0;
    for (const [ticket, deviceId] of tickets) {
      const r = receipts.get(ticket);
      if (!r) continue;
      if (r.ok) ok++;
      else {
        refused++;
        if (r.unregistered) dead.push(deviceId);
      }
    }
    // The figures go last: everything before this can safely run again.
    if (dead.length) await this.devices.deleteMany({ _id: { $in: dead } }).exec();
    if (ok || refused) await this.sends.updateOne({ _id: sendId }, { $inc: { handedOver: ok, refused } }).exec();
  }

  /** Someone tapped a push. Counted once per person; an unknown or expired id is a quiet no-op. */
  async opened(uid: string, sendId: string): Promise<void> {
    if (!isValidObjectId(sendId) || !(await this.sends.exists({ _id: sendId }).exec())) return;
    try {
      await this.opens.create({ sendId, uid, at: new Date() });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return;
      throw err;
    }
    await this.sends.updateOne({ _id: sendId }, { $inc: { opened: 1 } }).exec();
  }
}
