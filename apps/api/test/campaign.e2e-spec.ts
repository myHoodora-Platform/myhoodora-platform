import { AchievementsService } from "../src/achievements/achievements.module";
import { CampaignsService } from "../src/campaigns/campaigns.module";
import { HOOD_TEAM_UID } from "../src/hood-content/domain/hood-team";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

/** Contract §53: the festive campaign is one switch; badges outlive it. */
describe("Festive campaign and achievements", () => {
  let t: TestApp;
  let lekki: string;
  const DAY = 86_400_000;
  const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  const patch = (body: object, uid = "boss") => t.http.patch("/api/admin/campaign").set(t.auth(uid)).send(body);
  const current = async (uid: string) => (await t.http.get("/api/campaigns/current").set(t.auth(uid)).expect(200)).body.campaign;
  const banner = async () => (await t.http.get("/api/app-config").expect(200)).body.campaign;
  const done = (c: { challenges: { key: string; done: number }[] }) => Object.fromEntries(c.challenges.map((x) => [x.key, x.done]));

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood();
    await t.hood("Yaba", 3.3711, 6.5095, 1500);
    await t.member("boss", lekki, { role: "admin" });
    for (const uid of ["ada", "bola", "chidi"]) await t.member(uid, lekki);
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  it("is off until an admin turns it on, and its dates must make sense", async () => {
    expect(await banner()).toBeNull();
    expect(await current("ada")).toBeNull();
    await patch({ enabled: true }, "ada").expect(403);
    await patch({ goalsStartAt: "2026-12-01T00:00:00+01:00" }).expect(400);
    await patch({ enabled: true, startsAt: at(-1), hoodmasEndsAt: at(5), goalsStartAt: at(6), challengesEndAt: at(20), endsAt: at(25) }).expect(200);
    expect(await banner()).toMatchObject({ key: "hoodmas-2026", chapter: "hoodmas", title: "12 Days of Hoodmas", layout: "popup" });
  });

  it("shows as staff choose: the feed card unless they pick a strip or a sheet", async () => {
    expect((await t.http.get("/api/admin/campaign").set(t.auth("boss")).expect(200)).body.layout).toBe("popup");
    await patch({ layout: "banner" }).expect(400);
    await patch({ layout: "sheet" }, "ada").expect(403);
    await patch({ layout: "sheet" }).expect(200);
    expect((await banner()).layout).toBe("sheet");
    await patch({ layout: "strip" }).expect(200);
    expect((await t.http.get("/api/admin/campaign").set(t.auth("boss")).expect(200)).body.layout).toBe("strip");
    await patch({ layout: "popup" }).expect(200);
  });

  it("counts what people already do, and gives each badge once", async () => {
    expect(await current("ada")).toMatchObject({ completed: 0, open: true });
    await t.post("ada", { message: "Lights are up on Admiralty Way #Hoodmas" });
    const others = [];
    for (let i = 0; i < 3; i++) others.push(await t.post("bola", { message: `Street update ${i}` }));
    await t.http.post(`/api/posts/${others[0]!._id}/comments`).set(t.auth("ada")).send({ content: "Lovely" }).expect(201);
    await t.http.post(`/api/posts/${others[0]!._id}/comments`).set(t.auth("ada")).send({ content: "Again" }).expect(201);
    const reactions = t.model("Reaction");
    await reactions.create([{ postId: others[1]!._id, uid: "ada", type: "like" }, { postId: others[2]!._id, uid: "ada", type: "like" }]);

    const c = await current("ada");
    expect(done(c)).toMatchObject({ celebrate: 1, warmth: 3, connect: 0, goal: 0 });
    expect(c.completed).toBe(2);
    expect(c.badges.filter((b: { earnedAt: string | null }) => b.earnedAt).map((b: { key: string }) => b.key)).toEqual(["hoodmas_starter"]);
    await current("ada");
    const told = await t.model("Notification").countDocuments({ uid: "ada", dedupeKey: "achievement:hoodmas_starter:ada" });
    expect(told).toBe(1);
    // Replying to your own posts isn't spreading warmth.
    const mine = await t.post("chidi", { message: "Hello" });
    await t.http.post(`/api/posts/${mine._id}/comments`).set(t.auth("chidi")).send({ content: "Talking to myself" }).expect(201);
    expect(done(await current("chidi")).warmth).toBe(0);
  });

  it("gives badges without anyone opening the screen: the inviter's when their neighbour verifies", async () => {
    await t.member("newbie", lekki, { invitedBy: { uid: "bola", code: "BOLA1", via: "link", at: new Date() } } as never);
    expect(await t.app.get(CampaignsService).sweep()).toBeGreaterThan(0);
    expect(await t.app.get(CampaignsService).sweep()).toBe(0);
    expect((await t.app.get(AchievementsService).of("bola")).map((a) => a.key)).toContain("neighbourhood_connector");
  });

  it("Hood of the week counts neighbours, never the Hood Team", async () => {
    await t.model<Record<string, unknown>>("FeedPost").create(Array.from({ length: 30 }, (_, i) => ({ authorUid: HOOD_TEAM_UID, neighborhoodId: lekki, content: `Prompt ${i}`, message: `Prompt ${i}`, source: "team" })) as never);
    const view = (await t.http.get("/api/admin/campaign").set(t.auth("boss")).expect(200)).body;
    // ada: a post and 2 comments (4); bola: 3 posts (6); chidi: a post and a comment (3).
    expect(view.stats.hoods).toEqual([{ name: "Lekki Phase 1", points: 13, neighbours: 3 }]);
    expect(view.stats).toMatchObject({ tookPart: 2, populatedHoods: 1 });
    // Standings are kept five minutes.
    (t.app.get(CampaignsService) as unknown as { scores: Map<string, unknown> }).scores.clear();
    expect((await current("ada")).hoodOfTheWeek.mine).toMatchObject({ name: "Lekki Phase 1", place: 1 });
  });

  it("badges stay on the profile after it's switched off, and with the launch challenge's Badges switch off", async () => {
    await patch({ enabled: false }).expect(200);
    await t.http.patch("/api/admin/engagement").set(t.auth("boss")).send({ badgesOn: false });
    expect(await current("ada")).toBeNull();
    expect(await banner()).toBeNull();
    const profile = (await t.http.get("/api/users/ada/public").set(t.auth("bola")).expect(200)).body;
    expect(profile.achievements).toEqual([{ key: "hoodmas_starter", name: "Hoodmas Starter", earnedAt: expect.any(String) }]);
    expect((await t.http.get("/api/users/chidi/public").set(t.auth("bola")).expect(200)).body).not.toHaveProperty("achievements");
    // And on their own profile, without asking for the public one.
    expect((await t.http.get("/api/users/me").set(t.auth("ada")).expect(200)).body.achievements).toEqual(profile.achievements);
    expect((await t.http.get("/api/users/me").set(t.auth("chidi")).expect(200)).body).not.toHaveProperty("achievements");
  });

  it("staff can take one away (it isn't earned straight back) and give one, with a reason", async () => {
    const put = (body: object, uid = "boss") => t.http.put("/api/admin/achievements/ada").set(t.auth(uid)).send(body);
    await put({ key: "hoodmas_starter", on: false, reason: "Spam posts" }, "bola").expect(403);
    await put({ key: "hoodmas_starter", on: false }).expect(400);
    expect((await put({ key: "hoodmas_starter", on: false, reason: "Spam posts" }).expect(200)).body).toEqual([]);
    await patch({ enabled: true }).expect(200);
    await current("ada");
    expect((await t.app.get(AchievementsService).of("ada")).map((a) => a.key)).not.toContain("hoodmas_starter");
    expect((await put({ key: "community_voice", on: true, reason: "Ran the street meeting" }).expect(200)).body).toHaveLength(1);
    await put({ key: "nonsense", on: true, reason: "x".repeat(5) }).expect(400);
  });
});
