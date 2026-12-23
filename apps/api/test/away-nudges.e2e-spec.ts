import { ActivityService } from "../src/activity/activity.service";
import { AwayNudgesService } from "../src/nudges/away-nudges.service";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

const DAY = 86_400_000;
/** 11:00 in Lagos, inside the window. */
const noonish = () => {
  const d = new Date();
  d.setUTCHours(10, 0, 0, 0);
  return d;
};

/** Contract §60: website notifications, and one honest push for people who have been away. */
describe("Browser notifications and 'while you were away'", () => {
  let t: TestApp;
  let lekki: string;
  let quiet: string;
  const CROWD = 120;
  const devices = () => t.model<{ uid: string; token: string; platform: string }>("PushDevice");
  const sub = (id: string) => JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, expirationTime: null, keys: { p256dh: `p-${id}`, auth: `a-${id}` } });
  const settle = async () => {
    await t.app.get(ActivityService).settled();
    await t.pushSettled();
  };
  const away = (uids: string[], days: number) => t.users.updateMany({ uid: { $in: uids } }, { $set: { lastSeenAt: new Date(Date.now() - days * DAY) } });

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood("Lekki Phase 1");
    quiet = await t.hood("Quiet Estate", 3.3711, 6.5095, 1500);
    for (const uid of ["ada", "bola", "chidi", "nopush", "optedout"]) await t.member(uid, lekki);
    await t.member("hermit", quiet);
    await t.users.updateOne({ uid: "optedout" }, { $set: { "preferences.notifications.away": { push: false, email: false } } });
    // Volume: 120 neighbours who have all been away for ten days, each with a phone.
    await t.users.insertMany(
      Array.from({ length: CROWD }, (_, i) => ({ uid: `w${String(i).padStart(4, "0")}`, email: `w${i}@test.dev`, displayName: `W ${i}`, neighborhoodId: lekki, verificationStatus: "verified", emailVerifiedAt: new Date(), lastSeenAt: new Date(Date.now() - 10 * DAY) })),
    );
    await devices().insertMany(Array.from({ length: CROWD }, (_, i) => ({ uid: `w${String(i).padStart(4, "0")}`, token: `ExpoPushToken[w${i}]`, platform: "android", lastSeenAt: new Date() })));
  });
  afterAll(() => t.close());
  beforeEach(async () => {
    t.resetThrottle();
    await settle();
    t.pushProvider.outbox.length = 0;
  });

  it("registers a browser for notifications and pushes to it like a phone", async () => {
    await t.http.put("/api/push/devices").set(t.auth("ada")).send({ token: sub("ada"), platform: "web" }).expect(204);
    expect(await devices().findOne({ uid: "ada" }).lean()).toEqual(expect.objectContaining({ platform: "web", token: sub("ada") }));
    await t.http.put("/api/push/devices").set(t.auth("ada")).send({ token: `{"endpoint":"https://x.example/${"x".repeat(1_600)}"}`, platform: "web" }).expect(400);
    // Logging out of the website removes it, with the subscription URL-encoded in the path.
    await t.http.delete(`/api/push/devices/${encodeURIComponent(sub("ada"))}`).set(t.auth("ada")).expect(204);
    expect(await devices().countDocuments({ uid: "ada" })).toBe(0);
  });

  it("app config says whether the website can offer notifications", async () => {
    const res = await t.http.get("/api/app-config").expect(200);
    // No VAPID keys in tests: the website doesn't offer them.
    expect(res.body.webPushKey).toBeNull();
  });

  it("says nothing outside 10:00 to 19:00 in Lagos", async () => {
    const night = new Date(noonish().getTime() + 12 * 3_600_000);
    expect(await t.app.get(AwayNudgesService).tick(night)).toBe(0);
  });

  it("says nothing when nothing is new in their Hood", async () => {
    expect(await t.app.get(AwayNudgesService).tick(noonish())).toBe(0);
  });

  it("once there's news: one push each to the reachable people away a week, once a fortnight", async () => {
    // Bola posts; ada, chidi and the opted-out one have phones too.
    await t.http.post("/api/posts").set(t.auth("bola")).send({ message: "Water is back on our street" }).expect(201);
    for (const uid of ["ada", "chidi", "optedout", "hermit"]) await t.http.put("/api/push/devices").set(t.auth(uid)).send({ token: `ExpoPushToken[${uid}]`, platform: "ios" }).expect(204);
    await settle();
    // The post is newer than when they were last seen.
    await away(["ada", "optedout", "hermit", "nopush"], 9);
    await away(["chidi"], 3);
    t.pushProvider.outbox.length = 0;

    const nudged = await t.app.get(AwayNudgesService).tick(noonish());
    await settle();
    expect(nudged).toBe(CROWD + 1);
    const to = new Set(t.pushProvider.outbox.map((m) => m.token));
    expect(to.has("ExpoPushToken[ada]")).toBe(true);
    expect(to.has("ExpoPushToken[w0]")).toBe(true);
    // Back 3 days ago, turned it off, nothing new in their own Hood, or no phone: no push.
    for (const left of ["ExpoPushToken[chidi]", "ExpoPushToken[optedout]", "ExpoPushToken[hermit]"]) expect(to.has(left)).toBe(false);
    const note = t.pushProvider.outbox.find((m) => m.token === "ExpoPushToken[ada]")!;
    expect(note.title).toBe("Your neighbours have been busy");
    expect(note.body).toMatch(/^1 new post in Lekki Phase 1 since you last visited/);
    expect(note.data?.href).toBe("/news-feed");

    // A second run, even the next day, doesn't repeat it.
    t.pushProvider.outbox.length = 0;
    expect(await t.app.get(AwayNudgesService).tick(new Date(noonish().getTime() + DAY))).toBe(0);
    // Two weeks on, still away and with news: once more.
    await t.users.updateMany({ uid: "ada" }, { $set: { awayNudgedAt: new Date(Date.now() - 15 * DAY) } });
    expect(await t.app.get(AwayNudgesService).tick(noonish())).toBe(1);
  });
});
