import { ActivityService } from "../src/activity/activity.service";
import { AnalyticsService } from "../src/analytics/analytics.service";
import { AccountLifecycle } from "../src/users/account-lifecycle";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

const PHONE = "okhttp/4.12.0";
const BROWSER = "Mozilla/5.0 (Macintosh)";
const CROWD = 120;
const uidOf = (i: number) => `n${String(i).padStart(4, "0")}`;

/** Contract §59 (groups, the board, taps) and §60 (flags and A/B tests), with a crowd of 120 neighbours. */
describe("Analytics tools: groups, board, taps, flags", () => {
  let t: TestApp;
  let lekki: string;
  let yaba: string;
  const flush = async () => {
    await t.app.get(ActivityService).settled();
    await t.app.get(AnalyticsService).flush();
  };
  const get = async (path: string, uid = "boss") => (await t.http.get(`/api/v1${path}`).set(t.auth(uid)).expect(200)).body;
  const post = (path: string, body: object, uid = "boss") => t.http.post(`/api/v1${path}`).set(t.auth(uid)).send(body);
  const audit = (action: string) => t.model<{ action: string; actor: { uid: string }; target: { id: string } }>("AuditEvent").find({ action }).lean();

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood();
    yaba = await t.hood("Yaba", 3.38, 6.51);
    await t.member("boss", lekki, { role: "admin" });
    await t.member("mod", lekki, { role: "moderator" });
    // Joined in mid-December, fixed: the "Joined in December" group below must hold her on any run date
    // (a default "now" put her in January on 1 January 2027 and broke the counts).
    await t.member("ada", lekki, { createdAt: new Date("2026-12-15T10:00:00+01:00") } as never);
    // 120 neighbours: the first 60 joined in early December in Lekki, the rest in October in Yaba; every third is not yet verified.
    await t.users.insertMany(
      Array.from({ length: CROWD }, (_, i) => ({
        uid: uidOf(i),
        email: `${uidOf(i)}@test.dev`,
        displayName: `N ${i}`,
        neighborhoodId: i < 60 ? lekki : yaba,
        verificationStatus: i % 3 ? "verified" : "unverified",
        createdAt: new Date(i < 60 ? "2026-12-03T10:00:00+01:00" : "2026-10-10T10:00:00+01:00"),
      })),
    );
    const svc = t.app.get(AnalyticsService);
    // Every fourth posted twice, every eighth once more; taps from the first 40 after a yes.
    for (let i = 0; i < CROWD; i++) {
      const who = { uid: uidOf(i), hoodId: i < 60 ? lekki : yaba };
      if (i % 4 === 0) for (let k = 0; k < (i % 8 === 0 ? 3 : 2); k++) svc.action(who, "post_created", { userAgent: PHONE, category: "general" });
      if (i < 40)
        svc.client(
          who,
          [
            { name: "screen_view", screen: "/news-feed", sessionId: `s-${uidOf(i)}` },
            { name: "tap", screen: "/news-feed", sessionId: `s-${uidOf(i)}`, target: "post like", x: 0.12, y: 430, view: "phone" },
            { name: "tap", screen: "/news-feed", sessionId: `s-${uidOf(i)}`, target: i % 10 === 0 ? "Call 08031234567" : "Create post", x: 0.5, y: 100, view: "phone" },
            { name: "tap", screen: "/news-feed", sessionId: `s-${uidOf(i)}`, x: 0.9, y: 60, view: "phone", ...(i % 5 === 0 && { rage: true }), ...(i % 2 === 0 && { dead: true }), ...(i % 4 === 0 && { target: "photo in post (looks tappable)" }) },
            ...(i < 10 ? [{ name: "tap" as const, screen: "/news-feed", sessionId: `s-${uidOf(i)}`, target: "post like", x: 0.1, y: 300, view: "desktop" as const }] : []),
          ],
          i < 10 ? BROWSER : PHONE,
        );
    }
    await flush();
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  describe("groups", () => {
    let december: string;

    it("counts who matches the rules before saving, then narrows any figure to the group", async () => {
      const rules = { joinedFrom: "2026-12-01", joinedTo: "2026-12-31" };
      // The 60 who joined on 3 December, and Ada (15 December); staff aren't counted.
      expect((await post("/admin/analytics/cohorts/preview", { rules }).expect(200)).body).toEqual({ size: 61 });
      expect((await post("/admin/analytics/cohorts/preview", { rules: { ...rules, verified: false } }).expect(200)).body).toEqual({ size: 20 });
      expect((await post("/admin/analytics/cohorts/preview", { rules: { hoodIds: [yaba], did: { event: "post_created", days: 30, min: 3 } } }).expect(200)).body).toEqual({ size: 7 });
      await post("/admin/analytics/cohorts/preview", { rules: { joinedFrom: "1 Dec" } }).expect(400);

      const made = (await post("/admin/analytics/cohorts", { name: "Joined in December", rules }).expect(201)).body;
      expect(made).toEqual(expect.objectContaining({ name: "Joined in December", size: 61 }));
      december = made.id;
      expect((await get("/admin/analytics/cohorts")).map((g: { name: string }) => g.name)).toEqual(["Joined in December"]);
      expect((await get("/admin/analytics/cohorts/hoods")).map((h: { name: string }) => h.name)).toEqual(["Lekki Phase 1", "Yaba"]);

      // Posts: 30 posters in all (75 posts); 15 of them joined in December (38 posts).
      const all = await get("/admin/analytics/trend?event=post_created&days=7");
      expect(all.total).toEqual({ count: 75, people: 30 });
      const dec = await get(`/admin/analytics/trend?event=post_created&days=7&cohort=${december}`);
      expect(dec.total).toEqual({ count: 38, people: 15 });
      expect(dec.audience.cohort).toEqual(expect.objectContaining({ id: december, name: "Joined in December", size: 61 }));
      await t.http.get("/api/v1/admin/analytics/trend?event=post_created&cohort=nope").set(t.auth("boss")).expect(400);
    });

    it("is staff only, audits saving and deleting, and a deleted group no longer narrows", async () => {
      await t.http.get("/api/v1/admin/analytics/cohorts").set(t.auth("ada")).expect(403);
      await post("/admin/analytics/cohorts", { name: "x", rules: {} }).expect(400);
      expect((await audit("analytics_cohort_created")).map((a) => a.actor.uid)).toEqual(["boss"]);
      await t.http.delete(`/api/v1/admin/analytics/cohorts/${december}`).set(t.auth("boss")).expect(204);
      expect(await audit("analytics_cohort_deleted")).toHaveLength(1);
      await t.http.get(`/api/v1/admin/analytics/trend?event=post_created&cohort=${december}`).set(t.auth("boss")).expect(404);
    });
  });

  describe("board", () => {
    it("saves charts with their settings for the whole team, in an order people can change", async () => {
      const a = (await post("/admin/analytics/charts", { title: "Posts per day", kind: "trend", params: { event: "post_created", breakdown: "platform", days: 30 } }).expect(201)).body;
      const b = (await post("/admin/analytics/charts", { title: "First post", kind: "funnel", params: { steps: ["signed_up", "post_created"], within: 7, days: 30 } }, "mod").expect(201)).body;
      await post("/admin/analytics/charts", { title: "Bad", kind: "pie", params: {} }).expect(400);
      await post("/admin/analytics/charts", { title: "Bad", kind: "funnel", params: { steps: ["post_created"] } }).expect(400);
      expect((await get("/admin/analytics/charts", "mod")).map((c: { title: string; createdByName: string }) => c.title)).toEqual(["Posts per day", "First post"]);
      const moved = (await post(`/admin/analytics/charts/${b.id}/move`, { direction: "up" }).expect(200)).body;
      expect(moved.map((c: { id: string }) => c.id)).toEqual([b.id, a.id]);
      // Already at the top: nothing changes.
      expect((await post(`/admin/analytics/charts/${b.id}/move`, { direction: "up" }).expect(200)).body.map((c: { id: string }) => c.id)).toEqual([b.id, a.id]);
      await t.http.delete(`/api/v1/admin/analytics/charts/${a.id}`).set(t.auth("boss")).expect(204);
      expect(await get("/admin/analytics/charts")).toEqual([expect.objectContaining({ id: b.id, kind: "funnel", params: expect.objectContaining({ steps: ["signed_up", "post_created"] }) })]);
      expect((await audit("analytics_chart_saved")).map((x) => x.actor.uid).sort()).toEqual(["boss", "mod"]);
      await t.http.get("/api/v1/admin/analytics/charts").set(t.auth("ada")).expect(403);
    });
  });

  describe("taps", () => {
    it("maps where taps land per screen size, with the most tapped things, rage and dead taps", async () => {
      const d = await get("/admin/analytics/taps?days=7");
      expect(d.screens).toEqual([{ screen: "/news-feed", taps: 130, rage: 8, dead: 20 }]);
      const f = d.focus;
      // Phones by default (120 taps); computers on their own.
      expect(f.view).toBe("phone");
      expect(f.views).toEqual([{ view: "phone", taps: 120 }, { view: "desktop", taps: 10 }]);
      expect(f.grid.cols).toBe(12);
      expect(f.grid.cells).toEqual(expect.arrayContaining([{ col: 1, row: 5, taps: 40, rage: 0 }, { col: 10, row: 0, taps: 40, rage: 8 }]));
      // Phone numbers in a button's words are hidden; app taps (no name, not dead) stay off the list.
      const names = f.targets.map((x: { target: string }) => x.target);
      expect(names).toEqual(expect.arrayContaining(["post like", "Create post", "Call #", "photo in post (looks tappable)", "Nothing there (dead tap)"]));
      expect(names.join()).not.toMatch(/\d{5}/);
      expect(f.targets.find((x: { target: string }) => x.target === "Nothing there (dead tap)")).toEqual(expect.objectContaining({ taps: 10, people: 10, dead: 10 }));
      // Dead ends across screens: what was tapped, where, most first.
      expect(d.deadEnds).toHaveLength(2);
      expect(d.deadEnds).toEqual(
        expect.arrayContaining([
          { screen: "/news-feed", target: "photo in post (looks tappable)", taps: 10, people: 10 },
          { screen: "/news-feed", target: "Nothing there (dead tap)", taps: 10, people: 10 },
        ]),
      );
      const desktop = await get("/admin/analytics/taps?days=7&screen=/news-feed&view=desktop");
      expect(desktop.focus.view).toBe("desktop");
      expect(desktop.focus.targets).toEqual([expect.objectContaining({ target: "post like", taps: 10, people: 10 })]);
      await t.http.get("/api/v1/admin/analytics/taps?view=watch").set(t.auth("boss")).expect(400);
    });

    it("keeps only taps from people who said yes, and only signed in", async () => {
      await t.http.post("/api/v1/analytics/events").send({ events: [{ name: "tap", screen: "/x", sessionId: "anon-session", x: 0.5, y: 10 }] }).expect(401);
      await t.http.post("/api/v1/analytics/events").set(t.auth("ada")).send({ events: [{ name: "tap", screen: "/x", sessionId: "ada-session", x: 2, y: -5 }] }).expect(400);
    });
  });

  describe("flags", () => {
    const mine = async (uid: string, ua = PHONE) => (await t.http.get("/api/v1/flags").set(t.auth(uid)).set("User-Agent", ua).expect(200)).body.flags;
    const flag = { key: "new-composer", description: "Photo first", on: true, rollout: 100, variants: [{ key: "control", weight: 50 }, { key: "photo-first", weight: 50 }], metric: "post_created", windowDays: 7 };

    it("only the owner and admins change flags; every change is audited", async () => {
      await post("/admin/flags", flag, "mod").expect(403);
      await post("/admin/flags", { ...flag, key: "Bad Key" }).expect(400);
      await post("/admin/flags", { ...flag, variants: [{ key: "a", weight: 100 }] }).expect(400);
      await post("/admin/flags", { ...flag, metric: undefined }).expect(400);
      await post("/admin/flags", flag).expect(201);
      await post("/admin/flags", flag).expect(400);
      await post("/admin/flags", { key: "android-only", on: true, rollout: 100, platforms: ["android"], hoodIds: [yaba] }).expect(201);
      await t.http.patch("/api/v1/admin/flags/nope").set(t.auth("boss")).send({ key: "nope", on: false, rollout: 0 }).expect(404);
      expect((await get("/admin/flags", "mod")).map((f: { key: string }) => f.key)).toEqual(["android-only", "new-composer"]);
      expect((await audit("flag_created")).map((a) => a.target.id).sort()).toEqual(["android-only", "new-composer"]);
    });

    it("gives each person the same answer every time, by platform and Hood, and records who got which version", async () => {
      await t.http.get("/api/v1/flags").expect(401);
      const first = await mine(uidOf(70));
      expect(first["android-only"]).toBe(true);
      expect(["control", "photo-first"]).toContain(first["new-composer"]);
      expect(await mine(uidOf(70))).toEqual(first);
      expect((await mine(uidOf(70), BROWSER))["android-only"]).toBe(false);
      expect((await mine(uidOf(1)))["android-only"]).toBe(false);
      for (let i = 0; i < CROWD; i++) await mine(uidOf(i));
      const exposures = await t.model<{ uid: string; variant: string }>("FlagExposure").find({ key: "new-composer" }).lean();
      expect(exposures).toHaveLength(CROWD);
      const split = exposures.filter((e) => e.variant === "photo-first").length;
      expect(split).toBeGreaterThan(40);
      expect(split).toBeLessThan(80);
      // Turned off: nobody gets it.
      await t.http.patch("/api/v1/admin/flags/new-composer").set(t.auth("boss")).send({ ...flag, on: false }).expect(200);
      expect((await mine(uidOf(70)))["new-composer"]).toBe(false);
      await t.http.patch("/api/v1/admin/flags/new-composer").set(t.auth("boss")).send(flag).expect(200);
    });

    it("compares each version with the control on the goal, within the window after first getting it", async () => {
      const exposures = await t.model<{ uid: string; variant: string }>("FlagExposure").find({ key: "new-composer" }).lean();
      const svc = t.app.get(AnalyticsService);
      // Every photo-first person posts after getting it; no control person does (beyond the setup posts, which came before).
      for (const e of exposures) if (e.variant === "photo-first") svc.action({ uid: e.uid, hoodId: lekki }, "post_created", { userAgent: PHONE, category: "general" });
      await flush();
      const r = await get("/admin/flags/new-composer/results");
      const [control, photo] = r.versions;
      expect(control).toEqual(expect.objectContaining({ key: "control", converted: 0, rate: 0 }));
      expect(photo).toEqual(expect.objectContaining({ key: "photo-first", rate: 1 }));
      expect(photo.converted).toBe(photo.people);
      expect(photo.vsControl).toEqual({ lift: 1, confidence: 1, enough: true });
      expect(r.startedAt).toBeTruthy();
      await t.http.get("/api/v1/admin/flags/new-composer/results").set(t.auth("ada")).expect(403);
    });

    it("deletes a person's flag records with their account, and a flag's records with the flag", async () => {
      await t.app.get(AccountLifecycle).purge(uidOf(70), false);
      expect(await t.model("FlagExposure").countDocuments({ uid: uidOf(70) })).toBe(0);
      await t.http.delete("/api/v1/admin/flags/new-composer").set(t.auth("boss")).expect(204);
      expect(await t.model("FlagExposure").countDocuments({ key: "new-composer" })).toBe(0);
      expect(await audit("flag_deleted")).toHaveLength(1);
    });
  });
});
