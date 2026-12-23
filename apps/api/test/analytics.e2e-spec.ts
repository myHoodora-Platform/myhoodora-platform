import { ActivityService } from "../src/activity/activity.service";
import { AnalyticsService } from "../src/analytics/analytics.service";
import { lagosDay } from "../src/engagement/domain/streak";
import { AccountLifecycle } from "../src/users/account-lifecycle";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

const PHONE = "okhttp/4.12.0";
const BROWSER = "Mozilla/5.0 (Macintosh)";
const CROWD = 120;
/** "Help improve myHoodora": yes (contract ANALYTICS_HEADER). */
const YES = { "X-Analytics": "yes" };
const NO = { "X-Analytics": "no" };

/** Contract §59: first-party analytics in Admin → Analytics, real neighbours only unless asked for everyone. */
describe("Analytics", () => {
  let t: TestApp;
  let lekki: string;
  let demo: string;
  const today = lagosDay(new Date());
  const events = () => t.model<{ uid: string; name: string; platform: string; category?: string; screen?: string; sessionId?: string; appVersion?: string; consent?: string }>("AnalyticsEvent");
  const flush = async () => {
    await t.app.get(ActivityService).settled();
    await t.app.get(AnalyticsService).flush();
  };
  const admin = async (path: string, uid = "boss") => (await t.http.get(`/api/v1/admin/analytics${path}`).set(t.auth(uid)).expect(200)).body;

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood();
    demo = await t.hood("Demo Hood", 3.2, 6.7);
    await t.hoods.updateOne({ _id: demo }, { $set: { reviewDemo: true } });
    await t.member("ada", lekki);
    await t.member("bola", lekki);
    await t.member("boss", lekki, { role: "admin" });
    await t.member("mod", lekki, { role: "moderator" });
    await t.member("tester", lekki, { testAccount: true } as never);
    await t.member("demo0", demo);
    // Volume: 120 neighbours who joined this week; every third posted, every fifth opened the app on a phone.
    const svc = t.app.get(AnalyticsService);
    await t.users.insertMany(
      Array.from({ length: CROWD }, (_, i) => ({ uid: `c${String(i).padStart(4, "0")}`, email: `c${i}@test.dev`, displayName: `C ${i}`, neighborhoodId: lekki, verificationStatus: "verified", createdAt: new Date(Date.now() - 2 * 86_400_000), verifiedAt: new Date(Date.now() - 86_400_000) })),
    );
    for (let i = 0; i < CROWD; i++) {
      const uid = `c${String(i).padStart(4, "0")}`;
      if (i % 3 === 0) svc.action({ uid, hoodId: lekki }, "post_created", { userAgent: PHONE, category: "recommendation" });
      if (i % 5 === 0) svc.client({ uid, hoodId: lekki }, [{ name: "app_open", sessionId: `session-${uid}`, appVersion: i % 2 ? "1.0.1" : "1.0.0" }], PHONE);
    }
    // Us, the test account and the demo Hood do the same: they shouldn't show by default.
    for (const uid of ["boss", "mod", "tester", "demo0"]) svc.action({ uid, hoodId: uid === "demo0" ? demo : lekki }, "post_created", { userAgent: BROWSER, category: "recommendation" });
    await flush();
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  it("records what everyone did once it worked, tagged with their answer, never a refused attempt", async () => {
    await t.http.post("/api/v1/posts").set(t.auth("ada")).set("User-Agent", PHONE).send({ message: "Anyone selling a gas cylinder nearby?", category: "general" }).expect(201);
    await t.http.post("/api/v1/posts").set(t.auth("ada")).set("User-Agent", PHONE).set(NO).send({ message: "Lost a black cat near the gate", category: "general" }).expect(201);
    await t.http.post("/api/v1/posts").set(t.auth("ada")).set("User-Agent", PHONE).set(YES).send({ message: "Who knows a good plumber near the roundabout?", category: "recommendation" }).expect(201);
    await t.http.post("/api/v1/posts").set(t.auth("ada")).set(YES).send({ message: "" }).expect(400);
    await t.http.get("/api/v1/search?q=plumber").set(t.auth("bola")).set("User-Agent", BROWSER).set(NO).expect(200);
    await flush();
    const ada = await events().find({ uid: "ada" }).sort({ at: 1 }).lean();
    expect(ada.map((e) => [e.name, e.platform, e.consent])).toEqual([
      ["post_created", "android", "unset"],
      ["post_created", "android", "no"],
      ["post_created", "android", "yes"],
    ]);
    expect(await events().find({ uid: "bola" }).lean()).toEqual([expect.objectContaining({ name: "search", platform: "web", consent: "no" })]);
  });

  it("logs every yes and no, once per change, and shows who said no to owner and admins", async () => {
    const answer = (uid: string, choice: string, via = "card", ua = PHONE) => t.http.post("/api/v1/analytics/consent").set(t.auth(uid)).set("User-Agent", ua).send({ choice, policy: "2026-11-07", via });
    expect((await answer("ada", "denied").expect(201)).body).toEqual({ logged: true });
    expect((await answer("ada", "denied", "sync").expect(201)).body).toEqual({ logged: false });
    await answer("ada", "granted", "settings", BROWSER).expect(201);
    await answer("bola", "denied", "settings", BROWSER).expect(201);
    for (let i = 0; i < 30; i++) await answer(`c${String(i).padStart(4, "0")}`, i % 3 ? "granted" : "denied").expect(201);
    await answer("tester", "denied").expect(201);
    await t.http.post("/api/v1/analytics/consent").set(t.auth("ada")).send({ choice: "maybe", policy: "2026-11-07", via: "card" }).expect(400);
    await t.http.post("/api/v1/analytics/consent").send({ choice: "denied", policy: "2026-11-07", via: "card" }).expect(401);

    const sum = await admin("/consent");
    // Ada's latest answer anywhere is yes (web); the test account isn't counted.
    expect(sum.people).toEqual({ granted: 21, denied: 11 });
    expect(sum.byPlatform).toEqual([
      { platform: "android", granted: 20, denied: 11 },
      { platform: "web", granted: 1, denied: 1 },
    ]);
    const no = await admin("/consent/people?choice=denied&pageSize=25");
    expect(no.total).toBe(11);
    // Newest first: the crowd's last no, then the rest; Bola answered on the web, in Settings.
    expect(no.items[0]).toEqual(expect.objectContaining({ uid: "c0027", displayName: "C 27", platform: "android", via: "card" }));
    expect(no.items).toContainEqual(expect.objectContaining({ uid: "bola", platform: "web", via: "settings" }));
    expect(no.items.map((i: { uid: string }) => i.uid)).not.toContain("ada");
    await t.http.get("/api/v1/admin/analytics/consent/people").set(t.auth("mod")).expect(403);
    expect((await admin("/consent", "mod")).people.denied).toBe(11);
    expect(await t.model("AnalyticsConsent").countDocuments({ uid: "ada" })).toBe(2);
  });

  it("takes screen views only from signed-in people, with ids taken out of the address", async () => {
    const body = { events: [{ name: "screen_view", screen: "/p/65a1b2c3d4e5f60718293a4b?from=push", sessionId: "web-session-1" }, { name: "screen_view", screen: "/for-sale", sessionId: "web-session-1" }] };
    await t.http.post("/api/v1/analytics/events").send(body).expect(401);
    await t.http.post("/api/v1/analytics/events").set(t.auth("bola")).send({ events: [{ name: "post_created", sessionId: "web-session-1" }] }).expect(400);
    await t.http.post("/api/v1/analytics/events").set(t.auth("bola")).send({ events: [{ name: "screen_view", sessionId: "x" }] }).expect(400);
    await t.http.post("/api/v1/analytics/events").set(t.auth("bola")).set("User-Agent", BROWSER).send(body).expect(204);
    await flush();
    expect((await events().find({ uid: "bola", name: "screen_view" }).lean()).map((e) => e.screen).sort()).toEqual(["/for-sale", "/p/[id]"]);
  });

  it("leaves staff, test accounts and demo Hoods out of the figures unless asked for everyone", async () => {
    const real = await admin("/overview?days=7");
    expect(real.audience).toEqual({ everyone: false, left: { staff: 2, test: 1, demo: 1 } });
    const posts = (o: { topEvents: { event: string; count: number }[] }) => o.topEvents.find((e) => e.event === "post_created")!.count;
    // 40 from the crowd and Ada's three.
    expect(posts(real)).toBe(43);
    expect(real.signedUp).toBeGreaterThanOrEqual(CROWD);
    expect(real.appVersions).toHaveLength(2);
    expect(real.appVersions).toEqual(expect.arrayContaining([{ version: "1.0.0", people: 12 }, { version: "1.0.1", people: 12 }]));
    const all = await admin("/overview?days=7&everyone=true");
    expect(all.audience).toEqual({ everyone: true, left: { staff: 0, test: 0, demo: 0 } });
    expect(posts(all)).toBe(47);
  });

  it("trends an event by day, split by what's asked for", async () => {
    const trend = await admin("/trend?event=post_created&days=7&breakdown=platform");
    // Ada's three posts are one person.
    expect(trend.total).toEqual({ count: 43, people: 41 });
    expect(trend.days.at(-1)).toEqual({ day: today, count: 43, people: 41 });
    expect(trend.breakdown).toEqual([expect.objectContaining({ key: "android", count: 43 })]);
    const byCategory = await admin("/trend?event=post_created&days=7&breakdown=category");
    expect(byCategory.breakdown).toEqual(expect.arrayContaining([expect.objectContaining({ key: "recommendation", count: 41 }), expect.objectContaining({ key: "general", count: 2 })]));
    await t.http.get("/api/v1/admin/analytics/trend?event=made_up").set(t.auth("boss")).expect(400);
  });

  it("follows people through a funnel, in order", async () => {
    const f = await admin("/funnel?steps=signed_up,verified,post_created&days=7&within=7");
    // The crowd, plus Ada and Bola when their test sign-up and verification times fall in order.
    const [signed, verified, posted] = f.steps.map((s: { people: number }) => s.people);
    expect(signed).toBeGreaterThanOrEqual(CROWD);
    expect(verified).toBeGreaterThanOrEqual(CROWD);
    expect(verified).toBeLessThanOrEqual(signed);
    expect(posted).toBeGreaterThanOrEqual(40);
    expect(posted).toBeLessThanOrEqual(41);
    await t.http.get("/api/v1/admin/analytics/funnel?steps=post_created").set(t.auth("boss")).expect(400);
  });

  it("lists the screens people opened, and screens per session", async () => {
    const s = await admin("/screens?days=7");
    expect(s.screens.map((x: { screen: string }) => x.screen).sort()).toEqual(["/for-sale", "/p/[id]"]);
    expect(s.sessions).toEqual(expect.objectContaining({ count: 1, medianScreens: 2 }));
    // Weeks with sign-ups only; later weeks haven't happened yet. "Two days ago" is last week
    // on a Monday or Tuesday, so the crowd can span two weeks.
    const r = await admin("/retention?weeks=4");
    const cohorts = r.cohorts as { joined: number; returned: (number | null)[] }[];
    expect(cohorts.length).toBeGreaterThanOrEqual(1);
    expect(cohorts.length).toBeLessThanOrEqual(2);
    expect(cohorts.reduce((n, c) => n + c.joined, 0)).toBe(CROWD + 2);
    for (const c of cohorts) expect(c.returned).toEqual([null, null, null, null]);
  });

  it("times each screen, follows people from screen to screen, and says what that shows", async () => {
    const svc = t.app.get(AnalyticsService);
    const base = Date.now() - 3_600_000;
    const at = (ms: number) => new Date(base + ms).toISOString();
    // 40 neighbours: the feed for 10 seconds, then Groups for 2 seconds, then they leave.
    for (let i = 0; i < 40; i++) {
      const uid = `c${String(i).padStart(4, "0")}`;
      svc.client({ uid, hoodId: lekki }, [
        { name: "app_open", sessionId: `flow-${uid}`, at: at(i * 60_000) },
        { name: "screen_view", screen: "/news-feed", sessionId: `flow-${uid}`, at: at(i * 60_000) },
        { name: "screen_view", screen: "/groups", sessionId: `flow-${uid}`, at: at(i * 60_000 + 10_000) },
        { name: "session_pause", screen: "/groups", sessionId: `flow-${uid}`, at: at(i * 60_000 + 12_000) },
      ], PHONE);
    }
    // Ada through the app: 20 seconds on a post, then a pause, sent the way the web sends it.
    await t.http
      .post("/api/v1/analytics/events")
      .set(t.auth("ada"))
      .set("User-Agent", BROWSER)
      .send({ events: [{ name: "screen_view", screen: "/p/65a1b2c3d4e5f60718293a4b", sessionId: "ada-session-1", at: at(0) }, { name: "session_pause", sessionId: "ada-session-1", at: at(20_000) }] })
      .expect(204);
    await flush();

    const s = await admin("/screens?days=7");
    expect(s.screens.find((x: { screen: string }) => x.screen === "/groups")).toEqual(expect.objectContaining({ views: 40, timed: 40, medianMs: 2000, leaves: 40, entries: 0 }));
    expect(s.screens.find((x: { screen: string }) => x.screen === "/news-feed")).toEqual(expect.objectContaining({ medianMs: 10_000, entries: 40 }));

    const f = await admin("/flows?days=7&screen=/news-feed");
    expect(f.focus.wentTo).toEqual([{ screen: "/groups", count: 40 }]);
    expect(f.paths[0]).toEqual({ from: "/news-feed", to: "/groups", count: 40 });
    const g = await admin(`/flows?days=7&screen=${encodeURIComponent("/groups")}`);
    expect(g.focus).toEqual(expect.objectContaining({ screen: "/groups", leaves: 40, cameFrom: [{ screen: "/news-feed", count: 40 }], wentTo: [{ screen: "(left)", count: 40 }] }));

    const { findings } = await admin("/findings?days=7");
    const ids = findings.map((x: { id: string }) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["leaves", "quick", "path"]));
    expect(findings.find((x: { id: string }) => x.id === "quick").title).toBe("People leave /groups within seconds");
    // Staff and test accounts aren't in it: with everyone counted the same figures still hold.
    expect((await admin("/findings?days=7&everyone=true")).audience.everyone).toBe(true);

    const tl = await admin("/people/ada?reason=Support%20ticket%2043");
    expect(tl.events.find((e: { event: string; screen?: string; ms?: number }) => e.event === "screen_view" && e.screen === "/p/[id]" && e.ms === 20_000)).toBeTruthy();
  });

  it("shows one person's timeline to owner and admins only, with a reason, and audits each look", async () => {
    await t.http.get("/api/v1/admin/analytics/overview").set(t.auth("ada")).expect(403);
    await admin("/overview", "mod");
    await t.http.get("/api/v1/admin/analytics/people/ada?reason=Support%20ticket%2042").set(t.auth("mod")).expect(403);
    await t.http.get("/api/v1/admin/analytics/people/ada").set(t.auth("boss")).expect(400);
    await t.http.get("/api/v1/admin/analytics/people/nobody?reason=Support%20ticket%2042").set(t.auth("boss")).expect(404);
    const tl = await admin("/people/ada?reason=Support%20ticket%2042");
    expect(tl.person).toEqual(expect.objectContaining({ uid: "ada", hood: "Lekki Phase 1" }));
    expect(tl.events.map((e: { event: string }) => e.event)).toContain("post_created");
    const audit = await t.model<{ action: string; target: { id: string }; reason?: string; actor: { uid: string } }>("AuditEvent").find({ action: "analytics_timeline_view" }).lean();
    // Refused looks (moderator, no reason, unknown account) aren't recorded; the one that worked is, with its reason.
    expect(audit.map((a) => [a.actor.uid, a.target.id, a.reason])).toEqual(expect.arrayContaining([["boss", "ada", "Support ticket 42"]]));
    expect(audit.filter((a) => a.actor.uid !== "boss")).toEqual([]);
  });

  it("deletes a person's events with their account", async () => {
    expect(await events().countDocuments({ uid: "bola" })).toBeGreaterThan(0);
    await t.app.get(AccountLifecycle).purge("bola", false);
    expect(await events().countDocuments({ uid: "bola" })).toBe(0);
    expect(await t.model("AnalyticsConsent").countDocuments({ uid: "bola" })).toBe(0);
  });
});
