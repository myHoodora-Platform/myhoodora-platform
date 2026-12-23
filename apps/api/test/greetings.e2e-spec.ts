import * as rules from "../src/greetings/greeting-rules";
import { GreetingsService } from "../src/greetings/greetings.module";
import { PushService } from "../src/push/push.service";
import { PUSH_PROVIDER, type PushMessage } from "../src/communications/providers/providers";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

/** Contract §54: a greeting pops up once per person, and its push goes out once, on time, and only when switched on. */
describe("Greetings", () => {
  let t: TestApp;
  let sent: PushMessage[];
  const HOUR = 3_600_000;
  const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
  const patch = (key: string, body: object, uid = "boss") => t.http.patch(`/api/admin/greetings/${key}`).set(t.auth(uid)).send(body);
  const current = async (uid: string) => (await t.http.get("/api/greetings/current").set(t.auth(uid)).expect(200)).body.greeting;
  const row = async (key: string) => ((await t.http.get("/api/admin/greetings").set(t.auth("boss")).expect(200)).body as { key: string; stats: { seen: number; tapped: number; pushed: { devices: number } } }[]).find((g) => g.key === key)!;
  /** Delivery carries on after the call: wait for the broadcast, then for its pushes. */
  const settle = async () => {
    for (let i = 0; i < 100 && (await t.model("Broadcast").exists({ status: "sending" })); i++) await new Promise((r) => setTimeout(r, 20));
    await t.app.get(PushService).settled();
  };

  beforeAll(async () => {
    t = await createTestApp();
    const hood = await t.hood();
    await t.member("boss", hood, { role: "admin" });
    await t.member("mod", hood, { role: "moderator" });
    for (const uid of ["ada", "bola", "chidi"]) await t.member(uid, hood);
    sent = [];
    const provider = t.app.get<{ send: (m: PushMessage[]) => Promise<unknown[]> }>(PUSH_PROVIDER);
    jest.spyOn(provider, "send").mockImplementation(async (m) => (sent.push(...m), m.map(() => ({ ok: true }))));
    // Not their first day (nothing shows then), and daytime in Lagos for the pushes, whenever the tests run.
    await t.users.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 30 * 24 * HOUR) } });
    jest.spyOn(rules, "inQuietHours").mockReturnValue(false);
    for (const uid of ["ada", "bola"]) await t.model("PushDevice").create({ uid, token: `ExponentPushToken[${uid}]`, platform: "android", lastSeenAt: new Date() });
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  it("comes with this season's, all switched off, and only admins can change them", async () => {
    const rows = (await t.http.get("/api/admin/greetings").set(t.auth("boss")).expect(200)).body as { key: string; enabled: boolean }[];
    expect(rows.map((g) => g.key)).toEqual(["hoodmas-2026-begins", "hoodmas-2026-win", "hoodmas-2026-join-in", "christmas-eve-2026", "christmas-2026", "boxing-day-2026", "new-years-eve-2026", "new-year-2027"]);
    expect(rows.every((g) => !g.enabled)).toBe(true);
    expect(await current("ada")).toBeNull();
    await patch("christmas-2026", { enabled: true }, "ada").expect(403);
    await patch("christmas-2026", { endsAt: "2026-12-01T00:00:00+01:00" }).expect(400);
    await patch("christmas-2026", { href: "https://elsewhere.example" }).expect(400);
    await patch("christmas-2026", { layout: "banner" }).expect(400);
    expect(rows.every((g) => (g as { layout?: string }).layout === "popup")).toBe(true);
  });

  it("pushes once, with its picture, when its time comes", async () => {
    const greetings = t.app.get(GreetingsService);
    await patch("christmas-2026", { startsAt: at(-1), endsAt: at(10) }).expect(200);
    expect(await greetings.pushDue()).toBe(0);
    await patch("christmas-2026", { enabled: true }).expect(200);
    const both = await Promise.all([greetings.pushDue(), greetings.pushDue()]);
    expect(both[0]! + both[1]!).toBe(1);
    await settle();
    expect(sent.map((m) => m.token).sort()).toEqual(["ExponentPushToken[ada]", "ExponentPushToken[bola]"]);
    expect(sent[0]).toMatchObject({ title: "Merry Christmas, neighbour 🎄", data: { href: "/news-feed" } });
    expect(sent[0]!.image).toMatch(/^https?:.*\/greetings\/christmas-push\.jpg$/);
    await patch("christmas-2026", { enabled: false }).expect(200);
    await patch("christmas-2026", { enabled: true }).expect(200);
    expect(await greetings.pushDue()).toBe(0);
    expect((await row("christmas-2026")).stats.pushed.devices).toBe(2);
  });

  it("says nothing about winning until there's a prize, and stops if it goes", async () => {
    const prize = (body: object) => t.http.patch("/api/admin/campaign").set(t.auth("boss")).send(body);
    await patch("hoodmas-2026-win", { startsAt: at(-1), endsAt: at(1) }).expect(200);
    await patch("hoodmas-2026-win", { enabled: true }).expect(400);
    await prize({ prize: "A hamper for five neighbours" }).expect(400);
    await prize({ prize: "A hamper for five neighbours", prizeRules: "Test rules." }).expect(200);
    await patch("hoodmas-2026-win", { enabled: true }).expect(200);
    const imageText = async () => (await current("chidi"))?.imageText;
    expect(await imageText()).toBe("Stand a chance to win");
    await prize({ prize: "", prizeRules: "" }).expect(200);
    expect(await imageText()).not.toBe("Stand a chance to win");
    expect(await t.app.get(GreetingsService).pushDue()).toBe(0);
    await patch("hoodmas-2026-win", { enabled: false }).expect(200);
  });

  it("never pushes long after its time, but still pops up", async () => {
    await patch("boxing-day-2026", { enabled: true, startsAt: at(-5), endsAt: at(5) }).expect(200);
    expect(await t.app.get(GreetingsService).pushDue()).toBe(0);
    expect(await t.model("Broadcast").countDocuments({ title: /Boxing/ })).toBe(0);
  });

  it("pops up once per person: the one that began last, and counts who pressed", async () => {
    const g = await current("ada");
    expect(g).toMatchObject({ key: "christmas-2026", button: "Wish your Hood well", imageText: "Merry Christmas", layout: "popup" });
    await patch("christmas-2026", { layout: "strip" }).expect(200);
    expect((await row("christmas-2026") as unknown as { layout: string }).layout).toBe("strip");
    await t.http.post("/api/greetings/christmas-2026/seen").set(t.auth("ada")).send({}).expect(204);
    await t.http.post("/api/greetings/christmas-2026/seen").set(t.auth("ada")).send({ tapped: true }).expect(204);
    await t.http.post("/api/greetings/christmas-2026/seen").set(t.auth("bola")).send({}).expect(204);
    await t.http.post("/api/greetings/made-up/seen").set(t.auth("bola")).send({}).expect(204);
    // Never the same one again; the next one that may show (a strip doesn't count toward the daily cap).
    expect((await current("ada"))?.key).not.toBe("christmas-2026");
    expect(await current("chidi")).toMatchObject({ key: "christmas-2026", layout: "strip" });
    await patch("christmas-2026", { layout: "popup" }).expect(200);
    expect((await row("christmas-2026")).stats).toMatchObject({ seen: 2, tapped: 1 });
  });

  it("staff can add their own, and delete only those", async () => {
    const add = { label: "Eid al-Fitr", art: "celebrate", title: "Eid Mubarak", body: "Joy and peace to you and yours.", button: "Greet your Hood", startsAt: at(1), endsAt: at(20) };
    await t.http.post("/api/admin/greetings").set(t.auth("boss")).send({ ...add, title: undefined }).expect(400);
    const rows = (await t.http.post("/api/admin/greetings").set(t.auth("boss")).send(add).expect(201)).body as { key: string; custom: boolean; enabled: boolean }[];
    const mine = rows.find((g) => g.custom)!;
    expect(mine).toMatchObject({ enabled: false });
    await t.http.post("/api/admin/greetings").set(t.auth("boss")).send(add).expect(409);
    await t.http.delete(`/api/admin/greetings/${mine.key}`).set(t.auth("boss")).expect(200);
    await t.http.delete("/api/admin/greetings/christmas-2026").set(t.auth("boss")).expect(409);
  });

  // ── Announcements: who, where, how often ─────────────────────────────────
  const v2 = async (uid: string, platform = "app") => (await t.http.get(`/api/greetings/current?v=2&platform=${platform}`).set(t.auth(uid)).expect(200)).body.greeting;
  const add = (body: object) => t.http.post("/api/admin/greetings").set(t.auth("boss")).send({ art: "none", title: "Water is back", body: "The borehole on Allen is fixed.", button: "See the update", startsAt: at(-1), endsAt: at(48), ...body });
  const seen = (uid: string, key: string) => t.http.post(`/api/greetings/${key}/seen`).set(t.auth(uid)).send({}).expect(204);
  const clearViews = () => t.model("GreetingViewed").deleteMany({});
  const allOff = () => t.model("Greeting").updateMany({}, { $set: { enabled: false } });

  it("keeps one for chosen Hoods, platforms and new installs, and never shows it on someone's first day", async () => {
    await allOff();
    await clearViews();
    const other = await t.hood("Allen Avenue");
    await t.member("dayo", other);
    await t.users.collection.updateOne({ uid: "dayo" }, { $set: { createdAt: new Date(Date.now() - 30 * 24 * HOUR) } });
    await t.member("newbie", other);
    const hoodId = String((await t.users.findOne({ uid: "dayo" }))!.neighborhoodId);
    const rows = (await add({ label: "Borehole fixed", audience: { type: "hood", hoodIds: [hoodId] }, platforms: ["app"], enabled: true }).expect(201)).body as { key: string; custom: boolean; audience: object }[];
    const key = rows.find((g) => g.custom && g.audience && (g.audience as { type: string }).type === "hood")!.key;
    expect(await v2("ada")).toBeNull(); // another Hood
    expect(await v2("dayo", "web")).toBeNull(); // app only
    expect(await v2("newbie")).toBeNull(); // joined today
    expect(await v2("dayo")).toMatchObject({ key, image: null, wideImage: null, kind: "official", sponsor: null, accent: "brand", showing: 1 });
    // An older app can't show one without a picture: it never gets it.
    expect(await current("dayo")).toBeNull();
    await patch(key, { enabled: false }).expect(200);
  });

  it("caps pop-ups at one a day for everyone, and a repeat comes back only after its gap", async () => {
    await allOff();
    await clearViews();
    const a = ((await add({ label: "First notice", repeat: { times: 2, gapDays: 2 }, enabled: true }).expect(201)).body as { key: string; label: string }[]).find((g) => g.label === "First notice")!.key;
    const b = ((await add({ label: "Second notice", startsAt: at(-2), enabled: true }).expect(201)).body as { key: string; label: string }[]).find((g) => g.label === "Second notice")!.key;
    expect((await v2("ada")).key).toBe(a);
    await seen("ada", a);
    // A second showing on another device straight away counts once.
    await seen("ada", a);
    expect(await t.model("GreetingViewed").findOne({ uid: "ada", key: a }).lean()).toMatchObject({ count: 1, intrusive: true });
    // One pop-up today already: the other waits.
    expect(await v2("ada")).toBeNull();
    // Two days on: the second notice (never seen) or the first again; the newer of the two that may show.
    await t.model("GreetingViewed").updateMany({ uid: "ada" }, { $set: { lastAt: new Date(Date.now() - 3 * 24 * HOUR), shows: [new Date(Date.now() - 3 * 24 * HOUR)] } });
    expect((await v2("ada")).key).toBe(a);
    expect((await v2("ada")).showing).toBe(2);
    await t.model("GreetingViewed").updateMany({ uid: "ada" }, { $set: { count: 2 } });
    expect((await v2("ada")).key).toBe(b);
    // A strip doesn't interrupt, so it doesn't count toward the cap.
    await patch(b, { layout: "strip" }).expect(200);
    await seen("ada", b);
    expect(await t.model("GreetingViewed").findOne({ uid: "ada", key: b }).lean()).toMatchObject({ intrusive: false });
    await allOff();
  });

  it("a sponsored one names its sponsor, never pushes, reaches only new clients, and at most once a week", async () => {
    await allOff();
    await clearViews();
    await add({ label: "Sponsor test", kind: "sponsored", art: "celebrate", enabled: true }).expect(400);
    const rows = (await add({ label: "Mama Put promo", kind: "sponsored", sponsor: { name: "Mama Put Kitchen" }, art: "celebrate", accent: "gold", layout: "sheet", push: true, enabled: true }).expect(201)).body as { key: string; label: string; push: boolean }[];
    const ad = rows.find((g) => g.label === "Mama Put promo")!;
    expect(ad.push).toBe(false);
    expect(await t.app.get(GreetingsService).pushDue()).toBe(0);
    expect(await current("bola")).toBeNull();
    expect(await v2("bola")).toMatchObject({ key: ad.key, kind: "sponsored", sponsor: { name: "Mama Put Kitchen", logo: null }, accent: "gold", layout: "sheet" });
    await seen("bola", ad.key);
    expect(await t.model("GreetingViewed").findOne({ uid: "bola", key: ad.key }).lean()).toMatchObject({ sponsored: true });
    await patch(ad.key, { sponsor: null }).expect(400);
    await patch(ad.key, { kind: "official", sponsor: null, enabled: false }).expect(200);
  });

  it("pushes at most one a Lagos day, and none at night", async () => {
    const greetings = t.app.get(GreetingsService);
    const quiet = jest.spyOn(rules, "inQuietHours").mockReturnValue(true);
    await t.model("Greeting").updateMany({}, { $set: { enabled: false, pushedAt: new Date(Date.now() - 3 * 24 * HOUR) } });
    await add({ label: "Night notice", art: "celebrate", enabled: true }).expect(201);
    expect(await greetings.pushDue()).toBe(0);
    quiet.mockReturnValue(false);
    await add({ label: "Day notice", art: "celebrate", startsAt: at(-0.5), enabled: true }).expect(201);
    expect(await greetings.pushDue()).toBe(1);
    // The other was due too, but one a day: it waits.
    expect(await greetings.pushDue()).toBe(0);
    expect(await t.model("Greeting").countDocuments({ label: /^(Night|Day) notice$/, pushedAt: { $ne: null } })).toBe(1);
    await settle();
  });
});
