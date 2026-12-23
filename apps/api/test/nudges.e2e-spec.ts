import { ActivityService } from "../src/activity/activity.service";
import { lagosDay } from "../src/engagement/domain/streak";
import { JobsService } from "../src/jobs/jobs.service";
import { digestDue } from "../src/nudges/domain/nudge-rules";
import { DigestService } from "../src/nudges/digest.service";
import { HoodNudgesService } from "../src/nudges/hood-nudges.service";
import { MessageEmailsService } from "../src/nudges/message-emails.service";
import { NewsEmailsService } from "../src/news-emails/news-emails.service";
import { PlatformSettingsService } from "../src/platform/platform-settings.service";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

const PHOTO = "https://firebasestorage.googleapis.com/v0/b/x/o/sofa.jpg";
const HOUR = 3_600_000;

/** Contract §58: emails and nudges about activity, only when they help, and never twice. */
describe("Emails and nudges", () => {
  let t: TestApp;
  let lekki: string;
  let quiet: string;
  const CROWD = 150;
  const long = () => new Date(Date.now() - 5 * HOUR);
  const settle = async () => {
    await t.app.get(ActivityService).settled();
    await t.pushSettled();
  };
  /** Nobody has opened the app for hours (requests in the test itself count as opening it). */
  const away = async (...uids: string[]) => {
    await settle();
    await t.users.updateMany({ uid: { $in: uids } }, { $set: { lastSeenAt: long() } });
  };
  const mails = (prefix: string) => t.outbox.filter((m) => m.idempotencyKey.startsWith(prefix));
  type Note = { uid: string; title: string; href: string; body?: string };
  const notes = (href: string) => t.model<Note>("Notification").find({ href }).lean<Note[]>();

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood("Lekki Phase 1");
    quiet = await t.hood("Quiet Estate", 3.3711, 6.5095, 1500);
    for (const uid of ["ada", "bola", "chidi", "emeka", "funmi"]) await t.member(uid, lekki);
    await t.member("dayo", lekki, { blockedUids: ["ada"] });
    await t.member("unconfirmed", lekki, { emailVerifiedAt: null });
    await t.member("hermit", quiet);
    // Volume: a Hood of 150 neighbours, half of whom asked for free-item pushes.
    await t.users.insertMany(
      Array.from({ length: CROWD }, (_, i) => ({
        uid: `n${String(i).padStart(4, "0")}`,
        email: `n${i}@test.dev`,
        displayName: `N ${i}`,
        neighborhoodId: lekki,
        verificationStatus: "verified",
        emailVerifiedAt: new Date(),
        ...(i % 2 === 0 && { preferences: { notifications: { for_sale: { push: true, email: false }, events: { push: true, email: false } } } }),
        ...(i % 3 === 0 && { lastSeenAt: new Date(Date.now() + HOUR) }),
      })),
    );
  });
  afterAll(() => t.close());
  beforeEach(() => {
    t.resetThrottle();
    t.outbox.length = 0;
  });

  describe("message email", () => {
    let convo: string;
    let sentAt: Date;
    const send = (uid: string, body: string) => t.http.post(`/api/conversations/${convo}/messages`).set(t.auth(uid)).send({ body }).expect(201);

    beforeAll(async () => {
      convo = (await t.http.post("/api/conversations").set(t.auth("ada")).send({ recipientUid: "bola" }).expect(201)).body._id;
      await send("ada", "Hi Bola");
      // Bola writes back: it's no longer a request.
      await send("bola", "Hello Ada");
    });

    it("is queued for 30 minutes on, once per half hour of messages", async () => {
      sentAt = new Date();
      const before = sentAt.getTime();
      await send("ada", "Are you home? The plumber is here.");
      await send("ada", "He says 20 minutes.");
      const jobs = await t.model<{ type: string; runAt: Date; payload: { conversationId: string } }>("Job").find({ type: "message.email", "payload.conversationId": convo }).lean();
      expect(jobs).toHaveLength(1);
      expect(jobs[0]!.runAt.getTime() - before).toBeGreaterThanOrEqual(29 * 60_000);
    });

    it("emails who wrote but not what, only if still unread and the app wasn't opened, at most once a day", async () => {
      await away("bola");
      const service = t.app.get(MessageEmailsService);
      const at = sentAt;
      expect(await service.run(convo, at)).toBe(1);
      const [mail] = mails(`message-email:${convo}:bola:`);
      expect(mail).toMatchObject({ to: "bola@test.dev", subject: "ada sent you messages on myHoodora" });
      expect(mail!.html).toContain(`/inbox/${convo}`);
      expect(mail!.html).not.toContain("plumber");
      expect(mail!.text).not.toContain("plumber");
      // Ada wrote last: nothing for her. A second run the same day: nothing more.
      expect(mails(`message-email:${convo}:ada:`)).toHaveLength(0);
      await service.run(convo, at);
      expect(t.outbox).toHaveLength(1);
    });

    it("doesn't email once they've opened the app, read it, muted it, or turned message emails off", async () => {
      const service = t.app.get(MessageEmailsService);
      const other = (await t.http.post("/api/conversations").set(t.auth("chidi")).send({ recipientUid: "emeka" }).expect(201)).body._id as string;
      const say = (uid: string, body: string) => t.http.post(`/api/conversations/${other}/messages`).set(t.auth(uid)).send({ body }).expect(201);
      await say("chidi", "Hi");
      await say("emeka", "Hey");
      const at = new Date();
      await say("chidi", "Generator for sale?");
      // Opened the app after the message.
      await settle();
      await t.users.updateOne({ uid: "emeka" }, { $set: { lastSeenAt: new Date() } });
      expect(await service.run(other, at)).toBe(0);
      // Turned message emails off.
      await t.users.updateOne({ uid: "emeka" }, { $set: { lastSeenAt: long(), "preferences.notifications.messages": { push: true, email: false } } });
      expect(await service.run(other, at)).toBe(0);
      // Muted the conversation.
      await t.users.updateOne({ uid: "emeka" }, { $unset: { preferences: 1 } });
      await t.http.put(`/api/conversations/${other}/mute`).set(t.auth("emeka")).send({ for: "always" }).expect(200);
      await away("emeka");
      expect(await service.run(other, at)).toBe(0);
      // Read it.
      await t.http.put(`/api/conversations/${other}/mute`).set(t.auth("emeka")).send({ for: "off" });
      await t.http.get(`/api/conversations/${other}/messages`).set(t.auth("emeka")).expect(200);
      await away("emeka");
      expect(await service.run(other, at)).toBe(0);
      expect(t.outbox).toHaveLength(0);
    });

    it("never goes for a message request", async () => {
      const req = (await t.http.post("/api/conversations").set(t.auth("funmi")).send({ recipientUid: "chidi" }).expect(201)).body._id as string;
      const at = new Date();
      await t.http.post(`/api/conversations/${req}/messages`).set(t.auth("funmi")).send({ body: "Hello stranger" }).expect(201);
      await away("chidi");
      expect(await t.app.get(MessageEmailsService).run(req, at)).toBe(0);
    });
  });

  describe("urgent alert email", () => {
    it("goes after the pushes to confirmed neighbours who haven't seen it, not to the author or those who blocked them", async () => {
      await away("bola", "chidi", "dayo", "emeka", "funmi", "unconfirmed");
      await t.users.updateOne({ uid: "funmi" }, { $set: { "preferences.notifications.urgent_alerts": { push: true, email: false } } });
      const { _id } = await t.post("ada", { message: "Fire at the Road 12 transformer, keep away", category: "alert", alertCategory: "fire", urgent: true });
      await t.app.get(JobsService).drain();
      const to = mails(`urgent-alert:${_id}:`).map((m) => m.to);
      expect(to).toEqual(expect.arrayContaining(["bola@test.dev", "chidi@test.dev", "emeka@test.dev"]));
      for (const no of ["ada@test.dev", "dayo@test.dev", "funmi@test.dev", "unconfirmed@test.dev", "hermit@test.dev"]) expect(to).not.toContain(no);
      // The crowd: everyone except the third who opened the app after the alert.
      expect(to.filter((a) => a.startsWith("n"))).toHaveLength(CROWD - Math.ceil(CROWD / 3));
      const mail = t.outbox.find((m) => m.to === "bola@test.dev")!;
      expect(mail.subject).toBe("Urgent fire alert in Lekki Phase 1");
      expect(mail.html).toContain("Road 12 transformer");
      // Run again (a retried job): nobody gets it twice.
      t.outbox.length = 0;
      await t.app.get(JobsService).enqueue("alert.email", { postId: _id });
      await t.app.get(JobsService).drain();
      expect(t.outbox).toHaveLength(0);
    });

    it("isn't sent for an ordinary alert, or an urgent one already ended", async () => {
      await away("bola", "chidi");
      await t.post("bola", { message: "Low water pressure on Admiralty Way", category: "alert", alertCategory: "water" });
      const ended = await t.post("chidi", { message: "Armed robbery near the gate", category: "alert", alertCategory: "security", urgent: true });
      await t.model("FeedPost").updateOne({ _id: ended._id }, { $set: { resolvedAt: new Date() } });
      await t.app.get(JobsService).drain();
      expect(t.outbox).toHaveLength(0);
    });
  });

  describe("new events and free things nearby", () => {
    const noon = () => new Date(`${lagosDay(new Date())}T11:00:00Z`);

    it("tells the neighbours who asked, once a day each, and records a job for daytime", async () => {
      await t.users.updateOne({ uid: "chidi" }, { $set: { "preferences.notifications.for_sale": { push: true, email: false } } });
      const sofa = (await t.http.post("/api/listings").set(t.auth("ada")).send({ title: "Old sofa, free to collect", priceNaira: null, category: "furniture", condition: "fair", photos: [PHOTO] }).expect(201)).body._id as string;
      const paid = (await t.http.post("/api/listings").set(t.auth("ada")).send({ title: "Fridge", priceNaira: 90000, category: "home_appliances", condition: "good", photos: [PHOTO] }).expect(201)).body._id as string;
      const jobs = await t.model<{ dedupeKey: string }>("Job").find({ type: "hood.nudge" }).lean();
      expect(jobs.map((j) => j.dedupeKey)).toContain(`hood.nudge:free:${sofa}`);
      expect(jobs.map((j) => j.dedupeKey)).not.toContain(`hood.nudge:free:${paid}`);

      const nudges = t.app.get(HoodNudgesService);
      // In Lagos daytime the job has already started; at night it waits for 07:00. Either way, finish it here.
      await t.app.get(JobsService).drain();
      await nudges.run("free", sofa, noon());
      const rows = await notes(`/for-sale/${sofa}`);
      expect(rows).toHaveLength(CROWD / 2 + 1);
      expect(rows.map((r) => r.uid)).toContain("chidi");
      expect(rows.map((r) => r.uid)).not.toContain("bola");
      expect(rows[0]).toMatchObject({ title: "Something free in your Hood", body: "Old sofa, free to collect" });

      // A second free thing the same day: nobody is told again. The same one again (a retry): nobody either.
      const chair = (await t.http.post("/api/listings").set(t.auth("emeka")).send({ title: "Plastic chair", priceNaira: null, category: "furniture", condition: "fair", photos: [PHOTO] }).expect(201)).body._id as string;
      expect(await nudges.run("free", chair, noon())).toBe(0);
      expect(await nudges.run("free", sofa, noon())).toBe(0);
    });

    it("events: the first of the day is pushed; a past or removed one isn't", async () => {
      const nudges = t.app.get(HoodNudgesService);
      const { _id } = await t.post("bola", { message: "Christmas carols at the park\nBring a torch", category: "event", eventDate: new Date(Date.now() + 3 * 86_400_000).toISOString(), eventLocation: "Road 12 park" });
      await t.app.get(JobsService).drain();
      await nudges.run("events", _id, noon());
      const rows = await notes(`/p/${_id}`);
      expect(rows).toHaveLength(CROWD / 2);
      const [row] = rows;
      expect(row).toMatchObject({ title: "New event in your Hood", body: "Christmas carols at the park · Road 12 park" });
      const removed = await t.post("chidi", { message: "Street football", category: "event", eventDate: new Date(Date.now() + 2 * 86_400_000).toISOString(), eventLocation: "Road 3" });
      await t.model("FeedPost").updateOne({ _id: removed._id }, { $set: { removedAt: new Date() } });
      expect(await nudges.run("events", removed._id, new Date(noon().getTime() + 86_400_000))).toBe(0);
    });
  });

  describe("digest", () => {
    const morning = () => new Date(`${lagosDay(new Date())}T07:30:00Z`);
    const digests = () => t.outbox.filter((m) => m.idempotencyKey.startsWith("digest:"));

    it("sends nothing while the admin switch is off (the default), and apps are told it's off", async () => {
      await t.model("User").updateMany({}, { $unset: { digestSentDay: 1 } });
      expect((await t.http.get("/api/app-config").expect(200)).body.emails).toEqual({ digest: false });
      expect(await t.app.get(DigestService).tick(morning())).toBe(0);
      expect(digests()).toHaveLength(0);
      await t.app.get(PlatformSettingsService).update({ digestOn: true });
      expect((await t.http.get("/api/app-config").expect(200)).body.emails).toEqual({ digest: true });
    });

    it("goes once a day with the Hood's top posts, events, free things and unseen comments; never empty", async () => {
      await t.model("User").updateMany({}, { $unset: { digestSentDay: 1 } });
      const busy = await t.post("chidi", { message: "Who knows a good tailor near Admiralty Way?\nNeeds to be quick", category: "recommendation" });
      await t.http.post(`/api/posts/${busy._id}/comments`).set(t.auth("emeka")).send({ content: "Mama Tayo on Road 5" }).expect(201);
      await t.users.updateOne({ uid: "funmi" }, { $set: { "preferences.digest": "off" } });
      await t.users.updateOne({ uid: "emeka" }, { $set: { "preferences.digest": "weekly" } });

      const sent = await t.app.get(DigestService).tick(morning());
      const to = digests().map((m) => m.to);
      expect(to).toEqual(expect.arrayContaining(["ada@test.dev", "bola@test.dev"]));
      for (const no of ["funmi@test.dev", "unconfirmed@test.dev", "hermit@test.dev"]) expect(to).not.toContain(no);
      expect(to.includes("emeka@test.dev")).toBe(digestDue(morning(), "weekly"));
      expect(sent).toBe(to.length);
      expect(to.length).toBeGreaterThan(CROWD);

      const chidi = digests().find((m) => m.to === "chidi@test.dev")!;
      // Chidi's own post isn't in his digest, but the comment on it is, under "For you".
      expect(chidi.text).toContain("FOR YOU");
      expect(chidi.text).toContain("emeka commented on your post");
      const ada = digests().find((m) => m.to === "ada@test.dev")!;
      expect(ada.subject.startsWith("Lekki Phase 1: ")).toBe(true);
      expect(ada.html).toContain("Who knows a good tailor near Admiralty Way?");
      expect(ada.html).not.toContain("Needs to be quick");
      expect(ada.text).toContain("COMING UP");
      expect(ada.text).toContain("FREE NEARBY");
      expect(ada.headers!["List-Unsubscribe"]).toMatch(/\/api\/unsubscribe\?t=[\w-]+&list=digest>$/);

      // Again the same morning: nothing. Quiet Estate has nothing new: no email, though Hermit is marked as done.
      t.outbox.length = 0;
      expect(await t.app.get(DigestService).tick(new Date(morning().getTime() + HOUR))).toBe(0);
      expect((await t.users.findOne({ uid: "hermit" }).lean())!.digestSentDay).toBe(lagosDay(morning()));
    });

    it("isn't sent outside the morning window", async () => {
      await t.model("User").updateMany({}, { $unset: { digestSentDay: 1 } });
      expect(await t.app.get(DigestService).tick(new Date(`${lagosDay(new Date())}T15:00:00Z`))).toBe(0);
    });

    it("its link stops the digest signed out, and Undo puts back what they had", async () => {
      await t.users.updateOne({ uid: "bola" }, { $set: { "preferences.digest": "weekly" } });
      const token = await t.app.get(NewsEmailsService).tokenFor("bola");
      expect((await t.http.get(`/api/news-emails/link?t=${token}&list=digest`).expect(200)).body).toEqual({ list: "digest", on: true, email: "b•••@test.dev", frequency: "weekly" });
      expect((await t.http.post("/api/news-emails/link").send({ token, list: "digest", via: "unsubscribe_link" }).expect(200)).body).toMatchObject({ list: "digest", on: false });
      expect((await t.users.findOne({ uid: "bola" }).lean())!.preferences.digest).toBe("off");
      // News emails are untouched by it.
      expect((await t.users.findOne({ uid: "bola" }).lean())!.newsEmails).toBeUndefined();
      await t.http.post("/api/news-emails/link").send({ token, list: "digest", on: true, frequency: "weekly" }).expect(200);
      expect((await t.users.findOne({ uid: "bola" }).lean())!.preferences.digest).toBe("weekly");
      await t.http.get(`/api/news-emails/link?t=${token}&list=everything`).expect(400);
    });
  });
});
