import { CommunicationsService } from "../src/communications/communications.service";
import { ConfigService } from "@nestjs/config";
import { JobsService } from "../src/jobs/jobs.service";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

/** Contract §52: news by email only to people who said yes, with a one-click way out that always works. */
describe("News by email", () => {
  let t: TestApp;
  let lekki: string;
  const CROWD = 120;
  const set = (uid: string, on: boolean) => t.http.put("/api/news-emails/me").set(t.auth(uid)).send({ on });
  const send = (body: Record<string, unknown>, uid = "boss") => t.http.post("/api/admin/broadcasts").set(t.auth(uid)).send({ title: "Merry Christmas", body: "From all of us.\n\nSee you in the Hood.", ...body });
  const drain = () => t.app.get(JobsService).drain();
  type Row = { id: string; status: string; email: Record<string, number | string> | null };
  const row = async (id: string) => ((await t.http.get("/api/admin/broadcasts").set(t.auth("boss")).expect(200)).body as Row[]).find((b) => b.id === id)!;
  const emailed = (id: string) => t.outbox.filter((m) => m.idempotencyKey.startsWith(`broadcast:${id}:`));

  beforeAll(async () => {
    process.env.NEWS_EMAILS_PER_DAY = "1000";
    t = await createTestApp();
    lekki = await t.hood();
    await t.member("boss", lekki, { role: "admin" });
    await t.member("ada", lekki);
    await t.member("bola", lekki);
    await t.member("unconfirmed", lekki, { emailVerifiedAt: null });
    await t.users.insertMany(
      Array.from({ length: CROWD }, (_, i) => ({ uid: `n${String(i).padStart(4, "0")}`, email: `n${i}@test.dev`, displayName: `N ${i}`, neighborhoodId: lekki, verificationStatus: "verified", emailVerifiedAt: new Date(), newsEmails: { on: i % 2 === 0, at: new Date(), via: "settings" } })),
    );
  });
  afterAll(() => {
    delete process.env.NEWS_EMAILS_PER_DAY;
    return t.close();
  });
  beforeEach(() => {
    t.resetThrottle();
    t.outbox.length = 0;
  });

  it("is off until someone says yes, keeps a record of each answer, and needs a confirmed address", async () => {
    expect((await t.http.get("/api/news-emails/me").set(t.auth("ada")).expect(200)).body).toEqual({ on: false, answered: false, canTurnOn: true });
    expect((await set("ada", true).expect(200)).body).toEqual({ on: true, answered: true, canTurnOn: true });
    await set("ada", false).expect(200);
    await set("ada", true).expect(200);
    const ada = await t.users.findOne({ uid: "ada" }).lean();
    expect(ada!.newsEmailRecords!.map((r) => [r.on, r.via])).toEqual([[true, "settings"], [false, "settings"], [true, "settings"]]);
    await set("unconfirmed", true).expect(409);
    await t.http.get("/api/news-emails/me").expect(401);
  });

  it("goes only to subscribers, once each, with the unsubscribe link and headers", async () => {
    const reach = (await t.http.post("/api/admin/broadcasts/estimate").set(t.auth("boss")).send({ audience: { type: "all" } }).expect(201)).body;
    expect(reach.estimatedEmails).toBe(CROWD / 2 + 1);
    const { id } = (await send({ audience: { type: "all" }, channels: ["email"], href: "/festive" }).expect(201)).body;
    await drain();
    const sent = emailed(id);
    expect(sent).toHaveLength(CROWD / 2 + 1);
    expect(new Set(sent.map((m) => m.to)).size).toBe(sent.length);
    expect(sent.some((m) => m.to === "bola@test.dev" || m.to === "n1@test.dev")).toBe(false);

    const mine = sent.find((m) => m.to === "ada@test.dev")!;
    expect(mine.headers!["List-Unsubscribe"]).toMatch(/^<https:\/\/app\.test\/api\/unsubscribe\?t=[\w-]+>$/);
    expect(mine.headers!["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(mine.html).toContain("https://app.test/unsubscribe?t=");
    expect(mine.text).toContain("https://app.test/festive");
    expect(mine.html).toContain("<p>See you in the Hood.</p>");
    // Email only: nothing in the app's list.
    expect(await t.model("Notification").countDocuments({ dedupeKey: { $regex: `^broadcast:${id}:` } })).toBe(0);
    expect(await row(id)).toMatchObject({ status: "sent", email: { status: "sent", reach: CROWD / 2 + 1, sent: CROWD / 2 + 1, failed: 0 } });
  });

  it("the link unsubscribes signed out, opening it changes nothing, and the next broadcast leaves them alone", async () => {
    const token = (await t.users.findOne({ uid: "ada" }).lean())!.newsEmailToken!;
    expect((await t.http.get(`/api/news-emails/link?t=${token}`).expect(200)).body).toEqual({ list: "news", on: true, email: "a•••@test.dev" });
    expect((await t.users.findOne({ uid: "ada" }).lean())!.newsEmails!.on).toBe(true);
    expect((await t.http.post("/api/news-emails/link").send({ token, via: "unsubscribe_link" }).expect(200)).body.on).toBe(false);
    await t.http.post("/api/news-emails/link").send({ token: "not-a-real-token" }).expect(404);
    await t.http.post("/api/news-emails/link").send({ token: { $ne: null } }).expect(400);

    const { id } = (await send({ title: "Second", audience: { type: "all" }, channels: ["app", "email"] }).expect(201)).body;
    await drain();
    expect(emailed(id)).toHaveLength(CROWD / 2);
    expect(emailed(id).some((m) => m.to === "ada@test.dev")).toBe(false);
  });

  it("refuses an email nobody would get, and a closed or unconfirmed account is never emailed", async () => {
    await send({ title: "Nobody", audience: { type: "user", uids: ["bola"] }, channels: ["email"] }).expect(400);
    await t.users.updateOne({ uid: "n0000" }, { $set: { deactivatedAt: new Date() } });
    await t.users.updateOne({ uid: "n0002" }, { $set: { emailVerifiedAt: null } });
    const { id } = (await send({ title: "Third", audience: { type: "hood", hoodIds: [lekki] }, channels: ["email"] }).expect(201)).body;
    await drain();
    expect(emailed(id)).toHaveLength(CROWD / 2 - 2);
    await send({ channels: ["sms"], audience: { type: "all" } }).expect(400);
    await send({ href: "https://evil.example", audience: { type: "all" } }).expect(400);
  });

  it("emails the provider refused can be sent again, to those people only", async () => {
    const { id } = (await send({ title: "Fourth", audience: { type: "all" }, channels: ["email"] }).expect(201)).body;
    await drain();
    const before = emailed(id).length;
    const comms = t.model<{ status: string; idempotencyKey: string }>("Communication");
    await comms.updateMany({ idempotencyKey: { $in: [`broadcast:${id}:n0004`, `broadcast:${id}:n0006`] } }, { $set: { status: "failed" } });
    expect((await row(id)).email).toMatchObject({ failed: 2 });
    await t.http.post(`/api/admin/broadcasts/${id}/retry`).set(t.auth("boss")).expect(201);
    await drain();
    expect(emailed(id)).toHaveLength(before + 2);
    expect((await row(id)).email).toMatchObject({ failed: 0, status: "sent" });
    await t.http.post(`/api/admin/broadcasts/${id}/retry`).set(t.auth("boss")).expect(409);
  });

  it("stops at the day's limit, so sign-up emails still get through, and carries on the next morning", async () => {
    const config = t.app.get(ConfigService);
    const today = await t.model("Communication").countDocuments({ type: "broadcast", status: { $ne: "failed" } });
    const get = jest.spyOn(config, "get").mockImplementation(((key: string) => (key === "mail.newsPerDay" ? today + 30 : undefined)) as never);
    const { id } = (await send({ title: "Fifth", audience: { type: "all" }, channels: ["email"] }).expect(201)).body;
    await drain();
    expect(emailed(id)).toHaveLength(30);
    expect((await row(id)).email).toMatchObject({ status: "sending" });
    const waiting = await t.model<{ status: string; type: string; runAt: Date }>("Job").findOne({ type: "broadcast.email", status: "queued" }).lean();
    expect(waiting!.runAt.getTime()).toBeGreaterThan(Date.now());
    get.mockRestore();
    await t.model("Job").updateMany({ type: "broadcast.email", status: "queued" }, { $set: { runAt: new Date() } });
    await drain();
    expect(emailed(id)).toHaveLength(CROWD / 2 - 2);
    expect((await row(id)).email).toMatchObject({ status: "sent" });
  });

  it("a spam complaint or a dead address turns it off by itself", async () => {
    const sent = await t.model<{ uid: string; providerMessageId: string }>("Communication").findOne({ uid: "n0008", type: "broadcast" }).lean();
    expect(await t.app.get(CommunicationsService).applyEmailEvent("evt-1", "email.complained", sent!.providerMessageId, new Date())).toBe("applied");
    expect((await t.users.findOne({ uid: "n0008" }).lean())!.newsEmails).toMatchObject({ on: false, via: "complaint" });
  });

  it("a test goes to the sender only", async () => {
    await t.http.post("/api/admin/broadcasts/test-email").set(t.auth("boss")).send({ title: "Hello", body: "Just checking this." }).expect(204);
    expect(t.outbox.map((m) => [m.to, m.subject])).toEqual([["boss@test.dev", "[Test] Hello"]]);
    await t.http.post("/api/admin/broadcasts/test-email").set(t.auth("ada")).send({ title: "Hello", body: "Just checking this." }).expect(403);
  });
});
