import { ActivityService } from "../src/activity/activity.service";
import { addDays, lagosDay } from "../src/engagement/domain/streak";
import { HOOD_TEAM_UID } from "../src/hood-content/domain/hood-team";
import { EngagementInsightsService, type EngagementInsights } from "../src/insights/engagement-insights.module";
import { JobsService } from "../src/jobs/jobs.service";
import { NotificationsService } from "../src/notifications/notifications.service";
import { AccountLifecycle } from "../src/users/account-lifecycle";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

/** Contract §51: who opens the app each day, who comes back, and whether it's neighbours or us posting. */
describe("Engagement insights", () => {
  let t: TestApp;
  let lekki: string;
  let demo: string;
  const today = lagosDay(new Date());
  const days = () => t.model<{ day: string; uid: string; platforms: string[]; verified: boolean }>("DailyActivity");
  const visit = async (uid: string, ua: string, path = "/api/users/me") => {
    await t.http.get(path).set(t.auth(uid)).set("User-Agent", ua);
    await t.app.get(ActivityService).settled();
  };
  const report = async (qs = "") => (await t.http.get(`/api/admin/insights/engagement${qs}`).set(t.auth("boss")).expect(200)).body as EngagementInsights;
  const PHONE = "okhttp/4.12.0";
  const BROWSER = "Mozilla/5.0 (Macintosh)";

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood();
    demo = await t.hood("Demo Hood", 3.2, 6.7);
    await t.hoods.updateOne({ _id: demo }, { $set: { reviewDemo: true } });
    await t.member("boss", lekki, { role: "admin" });
    await t.member("ada", lekki);
    await t.member("bola", lekki);
    await t.member("tester", lekki);
    await t.member("persona", demo);
    await t.user("newbie", {});
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  it("one row per person per day, whatever they open it on and however often", async () => {
    await visit("ada", PHONE);
    await visit("ada", PHONE);
    await visit("ada", BROWSER);
    await visit("newbie", "myHoodora/3 CFNetwork/1568 Darwin/24");
    const rows = await days().find({}).sort({ uid: 1 }).lean();
    expect(rows.map((r) => [r.uid, r.day, r.platforms, r.verified])).toEqual([
      ["ada", today, ["android", "web"], true],
      ["newbie", today, ["ios"], false],
    ]);
    const ada = await t.users.findOne({ uid: "ada" }).lean();
    expect(ada!.lastSeenAt).toBeInstanceOf(Date);
    // Seeing someone isn't changing their record.
    expect(ada!.updatedAt!.getTime()).toBeLessThan(ada!.lastSeenAt!.getTime());
  });

  it("an idle tab's own requests and staff pages are not a visit", async () => {
    await visit("bola", BROWSER, "/api/notifications");
    await visit("boss", BROWSER, "/api/admin/overview");
    expect(await days().countDocuments({ uid: { $in: ["bola", "boss"] } })).toBe(0);
  });

  it("figures leave out staff, test accounts, demo Hoods and the Hood Team, and say how many", async () => {
    await t.http.put("/api/admin/insights/test-accounts/tester").set(t.auth("ada")).send({ on: true }).expect(403);
    await t.http.put("/api/admin/insights/test-accounts/tester").set(t.auth("boss")).send({ on: true }).expect(200);
    for (const uid of ["boss", "tester", "persona"]) await visit(uid, BROWSER);
    await t.post("ada", { message: "The borehole is working again" });
    await t.post("tester", { message: "Testing, please ignore" });
    await t.post("persona", { message: "A demo post for reviewers" });
    const posts = t.model<Record<string, unknown>>("FeedPost");
    const team = { authorUid: HOOD_TEAM_UID, neighborhoodId: lekki, content: "What's your street known for?", message: "What's your street known for?", source: "team", type: "text", category: "general" };
    await posts.create([{ ...team, commentCount: 2, reactionCounts: { like: 3, wow: 1 } }, team] as never);

    const r = await report();
    expect(r.leftOut).toEqual({ staff: 1, test: 1, demo: 1 });
    expect(r.trackedSince).toBe(today);
    expect(r.active).toMatchObject({ today: 2, last7: 2, last30: 2, previous7: 0 });
    expect(r.daily.at(-1)).toEqual({ day: today, active: 2, platforms: { web: 1, android: 1, ios: 1 }, tookPart: 1, neighbourPosts: 1, teamPosts: 2, comments: 0 });
    expect(r.daily.at(-2)).toMatchObject({ active: null, platforms: null });
    expect(r.team).toEqual({ posts: 2, answered: 1, comments: 2, reactions: 4 });

    const all = await report("?everyone=true");
    expect(all.active.today).toBe(5);
    expect(all.daily.at(-1)).toMatchObject({ neighbourPosts: 3, teamPosts: 2 });
    await t.http.get("/api/admin/insights/engagement").set(t.auth("ada")).expect(403);
    await t.http.get("/api/admin/insights/engagement?days=3").set(t.auth("boss")).expect(400);
  });

  it("pushes: sent, handed on (from receipts), tapped, and a phone Apple or Google refuses is dropped", async () => {
    for (const [uid, token] of [["ada", "p1"], ["bola", "p2"]] as const) await t.http.put("/api/push/devices").set(t.auth(uid)).send({ token, platform: "android" }).expect(204);
    await t.app.get(NotificationsService).notify({ uids: ["ada", "bola"], type: "event", kind: "event_reminder", title: "Meeting at 6", href: "/p/1" });
    await t.pushSettled();
    const job = await t.model<{ type: string; runAt: Date; payload: { tickets: [string, string][] } }>("Job").findOne({ type: "push.receipts" }).lean();
    expect(job!.runAt.getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
    t.pushProvider.refused.add(job!.payload.tickets[1]![0]);
    await t.model("Job").updateMany({ type: "push.receipts" }, { $set: { runAt: new Date() } });
    await t.app.get(JobsService).drain();
    expect(await t.model("PushDevice").countDocuments({})).toBe(1);
    const push = t.pushProvider.outbox.find((m) => m.title === "Meeting at 6")!;
    await t.http.post("/api/push/opened").set(t.auth("ada")).send({ id: push.data!.pushId }).expect(204);
    const r = await report();
    expect(r.push).toMatchObject({ devices: 2, accepted: 2, handedOver: 1, opened: 1, byType: [{ type: "event_reminder", devices: 2, opened: 1 }] });
  });

  it("who comes back, week by week, once counting has been on long enough", async () => {
    const joined = addDays(today, -20);
    await t.users.collection.updateOne({ uid: "bola" }, { $set: { createdAt: new Date(`${joined}T12:00:00Z`) } });
    const at = new Date();
    await days().insertMany([{ uid: "bola", day: joined, firstAt: at, lastAt: at }, { uid: "bola", day: addDays(joined, 9), firstAt: at, lastAt: at }] as never);
    const r = await t.app.get(EngagementInsightsService).report(30);
    expect(r.trackedSince).toBe(joined);
    expect(r.retention.find((c) => c.joined === 1)!.returned.slice(0, 1)).toEqual([1]);
  });

  it("deleting an account removes its days and taps", async () => {
    await t.app.get(AccountLifecycle).purge("ada", false);
    expect(await days().countDocuments({ uid: "ada" })).toBe(0);
    expect(await t.model("PushOpen").countDocuments({ uid: "ada" })).toBe(0);
  });
});
