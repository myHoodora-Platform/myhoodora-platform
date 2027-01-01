import { HOOD_TEAM_UID } from "../src/hood-content/domain/hood-team";
import { RewardsService } from "../src/rewards/rewards.service";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

/** Contract §57: the festive reward reveal. The server picks; prizes are a locked tier until cleared. */
describe("Festive rewards", () => {
  let t: TestApp;
  let lekki: string;
  const DAY = 86_400_000;
  const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  let n = 0;
  const id = () => `client-${Date.now()}-${n++}`;
  // The server picks each person's format for the day (GET /campaigns/rewards → format); plays send it back.
  const todayFormat = async (uid: string) => ((await t.http.get("/api/campaigns/rewards").set(t.auth(uid))).body?.format as string | undefined) ?? "wheel";
  const play = (uid: string, body: { format?: string; [k: string]: unknown } = {}) => {
    const go = async () => t.http.post("/api/campaigns/play").set(t.auth(uid)).send({ format: body.format ?? (await todayFormat(uid)), clientId: id(), ...body });
    return {
      then: <A, B>(ok: (r: Awaited<ReturnType<typeof go>>) => A, bad?: (e: unknown) => B) => go().then(ok, bad),
      expect: async (status: number) => {
        const res = await go();
        if (res.status !== status) throw new Error(`Expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
        return res;
      },
    };
  };
  const view = async (uid: string) => (await t.http.get("/api/campaigns/rewards").set(t.auth(uid)).expect(200)).body;
  const admin = (uid = "boss") => ({
    get: async () => (await t.http.get("/api/admin/rewards").set(t.auth(uid)).expect(200)).body,
    outcome: (key: string, body: object) => t.http.put(`/api/admin/rewards/outcomes/${key}`).set(t.auth(uid)).send(body),
    settings: (body: object) => t.http.patch("/api/admin/rewards/settings").set(t.auth(uid)).send(body),
  });
  const plays = () => t.model<{ uid: string }>("RewardPlay");
  const claims = () => t.model<{ uid: string }>("RewardClaim");
  /** A fresh day for these people: their plays gone (and with them the network-cluster count). */
  const freshDay = () => plays().deleteMany({});
  const step = (uid: string) => t.post(uid, { message: `Our gate has lights now #Hoodmas ${n++}` });
  /** What a neighbour reads: every label and description in a reward view. */
  type Shown = { label: string; description: string };
  const words = (v: { outcomes: Shown[]; today: { outcome: Shown } | null; history: { outcome: Shown }[] }) =>
    [...v.outcomes, ...(v.today ? [v.today.outcome] : []), ...v.history.map((h) => h.outcome)].map((o) => `${o.label} ${o.description}`).join(" | ");
  const audits = async (action: string) => t.model("AuditEvent").countDocuments({ action });
  const unlockFully = async () => {
    await t.http.post("/api/admin/rewards/unlock").set(t.auth("owner1")).send({ clearanceRef: "NLRC/SP/2026/0412", expiresAt: at(30), note: "Counsel's clearance letter, 15 Dec." }).expect(201);
  };
  const lockNow = () => t.http.post("/api/admin/rewards/lock").set(t.auth("boss")).send({ reason: "End of test" }).expect(201);

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood();
    await t.member("boss", lekki, { role: "admin" });
    await t.member("admin2", lekki, { role: "admin" });
    await t.member("owner1", lekki, { role: "owner" });
    for (const uid of ["ada", "bola", "chidi", "dayo", "efe"]) await t.member(uid, lekki);
    await t.user("newbie", { neighborhoodId: lekki, verificationStatus: "unverified", emailVerifiedAt: new Date() });
    await t.member("gone", lekki, { accountStatus: "suspended" });
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  it("is refused outside the campaign dates, before a challenge, and for staff, the Hood Team, suspended and unverified accounts", async () => {
    await step("ada");
    await play("ada").expect(403);
    expect((await view("ada")).reason).toBe("closed");
    await t.http.patch("/api/admin/campaign").set(t.auth("boss")).send({ enabled: true, startsAt: at(-1), hoodmasEndsAt: at(5), goalsStartAt: at(6), challengesEndAt: at(20), endsAt: at(25) }).expect(200);
    // No step today yet: a post without the tag doesn't count.
    await t.post("bola", { message: "Hello neighbours" });
    expect((await view("bola")).reason).toBe("no_challenge_today");
    expect((await play("bola").expect(403)).body.message).toMatch(/challenge/);
    // The Hood Team's account (made at start-up), even as a verified neighbour with a step today.
    await t.users.updateOne({ uid: HOOD_TEAM_UID }, { $set: { neighborhoodId: lekki, verificationStatus: "verified" } });
    for (const uid of ["boss", "newbie", HOOD_TEAM_UID]) await play(uid).expect(403);
    await play("gone").expect(403);
    const mine = await view("ada");
    expect(mine).toMatchObject({ available: true, reason: null, terms: null, formats: ["wheel", "scratch", "box"] });
    expect(["wheel", "scratch", "box"]).toContain(mine.format);
    expect(mine.outcomes.every((o: { kind: string }) => o.kind === "no_prize")).toBe(true);
  });

  it("is one play per person per day across devices, and a retry gets the same result", async () => {
    const shown = (await view("ada")).format;
    const first = await play("ada", { clientId: "same-press-1", device: "phone-ada-1" }).expect(200);
    expect(first.body.play).toMatchObject({ format: shown, outcome: { kind: "no_prize" } });
    const again = await play("ada", { clientId: "same-press-1", device: "phone-ada-1" }).expect(200);
    expect(again.body.play).toEqual(first.body.play);
    await play("ada", { device: "laptop-ada-2" }).expect(409);
    expect(await view("ada")).toMatchObject({ available: false, reason: "played_today", today: { id: first.body.play.id } });
    // Two devices at the same moment: one play.
    await step("bola");
    const both = await Promise.all([play("bola", { device: "phone-bola-1" }), play("bola", { device: "tablet-bola-2" })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await plays().countDocuments({ uid: "bola" })).toBe(1);
  });

  it("picks each person's format at random for the day; a play can't choose another", async () => {
    await freshDay();
    for (const uid of ["ada", "bola", "chidi"]) await step(uid);
    const shown = await view("ada");
    expect((await view("ada")).format).toBe(shown.format); // the same all day
    const other = ["wheel", "scratch", "box"].find((f) => f !== shown.format)!;
    expect((await play("ada", { format: other }).expect(409)).body.message).toMatch(/different way/);
    expect(await plays().countDocuments({ uid: "ada" })).toBe(0);
    await play("ada", { format: shown.format }).expect(200);
    expect((await view("ada")).format).toBe(shown.format);
    // Only one format switched on: everyone gets it.
    await admin().settings({ formats: { wheel: false, scratch: true, box: false } }).expect(200);
    for (const uid of ["bola", "chidi"]) expect((await view(uid)).format).toBe("scratch");
    await admin().settings({ formats: { wheel: false, scratch: false, box: false } }).expect(400);
    await admin().settings({ formats: { wheel: true, scratch: true, box: true } }).expect(200);
  });

  it("never returns a locked prize, even with every prize row turned up and a forged request", async () => {
    await admin().outcome("prize_airtime", { enabled: true, weight: 100000, stock: 1000, dailyCap: 1000, valueNaira: 500 }).expect(200);
    await admin().settings({ dailyBudgetNaira: 10_000_000, lifetimeCapNaira: 10_000_000 }).expect(200);
    await t.http.post("/api/campaigns/play").set(t.auth("chidi")).send({ format: "wheel", clientId: id(), outcomeKey: "prize_airtime" }).expect(400);
    await t.http.post("/api/campaigns/play").set(t.auth("chidi")).send({ format: "jackpot", clientId: id() }).expect(400);
    await step("chidi");
    for (let i = 0; i < 25; i++) {
      await freshDay();
      t.resetThrottle();
      const res = await play("chidi").expect(200);
      expect(res.body.play.outcome.kind).toBe("no_prize");
    }
    expect(await t.model("RewardPlay").countDocuments({ kind: "prize" })).toBe(0);
    expect((await view("chidi")).outcomes.some((o: { kind: string }) => o.kind === "prize")).toBe(false);
    expect(words(await view("chidi"))).not.toMatch(/prize|win/i);
    await t.http.get("/api/campaigns/rewards/odds").expect(404);
  });

  it("unlocks only with the owner and a clearance reference, at once with no second admin; any admin's kill switch locks at once", async () => {
    const unlock = (uid: string, body: object) => t.http.post("/api/admin/rewards/unlock").set(t.auth(uid)).send(body);
    const good = { clearanceRef: "NLRC/SP/2026/0412", expiresAt: at(30), note: "Counsel's clearance letter, 15 Dec." };
    await unlock("boss", good).expect(403);
    await unlock("ada", good).expect(403);
    await unlock("owner1", { ...good, clearanceRef: "" }).expect(400);
    await unlock("owner1", { ...good, expiresAt: at(-1) }).expect(400);
    // The owner alone: open straight away.
    await unlock("owner1", good).expect(201);
    expect((await admin().get()).unlock).toMatchObject({ open: true, prizesUnlocked: true, clearanceRef: "NLRC/SP/2026/0412", requestedBy: { uid: "owner1" }, missing: [] });
    expect((await admin().get()).unlock).not.toHaveProperty("approvedBy");
    // There is no approval step any more.
    await t.http.post("/api/admin/rewards/unlock/approve").set(t.auth("admin2")).send({ note: "Checked the letter." }).expect(404);
    const odds = (await t.http.get("/api/campaigns/rewards/odds").expect(200)).body;
    expect(odds.outcomes.find((o: { label: string }) => o.label === "Airtime").percent).toBeGreaterThan(99);
    // A new reference: still open, on the new one.
    await unlock("owner1", { ...good, clearanceRef: "NLRC/SP/2026/0413" }).expect(201);
    expect((await admin().get()).unlock).toMatchObject({ open: true, clearanceRef: "NLRC/SP/2026/0413" });
    // An expiry already past is refused; a campaign that isn't live keeps them shut (tested above and below).
    await lockNow();
    expect((await admin().get()).unlock).toMatchObject({ open: false, prizesUnlocked: false });
    await t.http.get("/api/campaigns/rewards/odds").expect(404);
    expect(await audits("rewards_unlock_request")).toBe(2);
    expect(await audits("rewards_unlock_approve")).toBe(0);
    expect(await audits("rewards_lock")).toBeGreaterThanOrEqual(1);
  });

  it("gives a prize once unlocked, until its stock, daily cap or the day's budget runs out", async () => {
    await freshDay();
    await unlockFully();
    await admin().outcome("prize_airtime", { enabled: true, weight: 100000, stock: 2, dailyCap: null, valueNaira: 500 }).expect(200);
    for (const uid of ["ada", "bola", "chidi"]) await step(uid);
    const kinds = [];
    for (const uid of ["ada", "bola", "chidi"]) kinds.push((await play(uid).expect(200)).body.play.outcome);
    expect(kinds.map((o) => o.key)).toEqual(["prize_airtime", "prize_airtime", "badge_credit"]);
    const after = await admin().get();
    expect(after.outcomes.find((o: { key: string }) => o.key === "prize_airtime")).toMatchObject({ stock: 0, today: 2 });
    // No-prize outcomes are counted for the day too.
    expect(after.outcomes.find((o: { key: string }) => o.key === "badge_credit")).toMatchObject({ today: 1 });
    expect(after.live).toMatchObject({ playsToday: 3, prizesToday: 2, noPrizeToday: 1 });
    // The daily cap: plenty of stock, but today's two already reached it.
    await freshDay();
    await admin().outcome("prize_airtime", { stock: 100, dailyCap: 2 }).expect(200);
    expect((await play("ada").expect(200)).body.play.outcome.key).toBe("badge_credit");
    // The day's budget: 1,000 used of 1,000.
    await freshDay();
    await admin().outcome("prize_airtime", { dailyCap: null }).expect(200);
    await admin().settings({ dailyBudgetNaira: 1000 }).expect(200);
    expect((await play("bola").expect(200)).body.play.outcome.key).toBe("badge_credit");
    expect((await admin().get()).live).toMatchObject({ budgetUsedNaira: 1000 });
    // The activity log says what changed in plain words, with the new values.
    const log = (await t.http.get("/api/admin/audit").set(t.auth("boss")).expect(200)).body.items as { action: string; note?: string }[];
    expect(log.find((e) => e.action === "rewards_settings")?.note).toBe("Daily budget ₦1,000");
    expect(log.find((e) => e.action === "rewards_outcome")?.note).toBe("Daily cap: no limit");
    // A person's lifetime cap.
    await freshDay();
    await admin().settings({ dailyBudgetNaira: 10_000_000, lifetimeCapNaira: 500 }).expect(200);
    expect((await play("chidi").expect(200)).body.play.outcome.key).toBe("prize_airtime");
    await freshDay();
    expect((await play("chidi").expect(200)).body.play.outcome.key).toBe("badge_credit");
    await admin().settings({ lifetimeCapNaira: 10_000_000 }).expect(200);
  });

  it("never gives a flagged account a prize: a second account on one phone is queued for review", async () => {
    await freshDay();
    await step("dayo");
    await step("efe");
    expect((await play("dayo", { device: "shared-phone-1" }).expect(200)).body.play.outcome.key).toBe("prize_airtime");
    const second = (await play("efe", { device: "shared-phone-1" }).expect(200)).body.play;
    expect(second.outcome.kind).toBe("no_prize");
    const flagged = (await t.http.get("/api/admin/rewards/plays").set(t.auth("boss")).expect(200)).body;
    expect(flagged).toEqual([expect.objectContaining({ uid: "efe", reasons: ["shared_device"], review: "pending" })]);
    await t.http.post(`/api/admin/rewards/plays/${second.id}/review`).set(t.auth("boss")).send({ decision: "cleared", reason: "Sisters sharing a phone" }).expect(201);
    expect((await t.http.get("/api/admin/rewards/plays").set(t.auth("boss")).expect(200)).body).toEqual([]);
    expect((await admin().get()).live.flaggedPending).toBe(0);
  });

  it("takes a winner's claim through checks, decisions with reasons, an audited export and deleted details", async () => {
    const mine = await t.model<{ _id: unknown; uid: string; status: string }>("RewardClaim").findOne({ uid: "dayo" }).lean().exec();
    const claimId = String(mine!._id);
    expect((await view("dayo")).today.claim).toMatchObject({ id: claimId, status: "pending", submitted: false, needsPhone: true });
    expect((await view("dayo")).terms).toMatchObject({ noPurchase: expect.stringMatching(/No purchase/), sponsorDisclaimer: expect.stringMatching(/Apple and Google/), oddsPath: "/shared/festive/odds" });
    const send = (uid: string, body: object) => t.http.post(`/api/campaigns/rewards/claims/${claimId}`).set(t.auth(uid)).send(body);
    await send("ada", { fullName: "Ada", phone: "08031234567", consent: true }).expect(404);
    await send("dayo", { fullName: "Dayo Bello", phone: "08031234567" }).expect(400);
    await send("dayo", { fullName: "Dayo Bello", phone: "12345", consent: true }).expect(400);
    const sent = (await send("dayo", { fullName: "Dayo Bello", phone: "0803 123 4567", consent: true }).expect(201)).body.claim;
    expect(sent).toMatchObject({ status: "pending", submitted: true });
    await send("dayo", { fullName: "Dayo Bello", phone: "08031234567", consent: true }).expect(409);

    const decide = (status: string, reason = "Checked the account and the play") => t.http.post(`/api/admin/rewards/claims/${claimId}/decide`).set(t.auth("boss")).send({ status, reason });
    await decide("fulfilled").expect(409);
    await decide("approved", "").expect(400);
    expect((await decide("approved").expect(201)).body).toMatchObject({ status: "approved", details: { fullName: "Dayo Bello", phone: "+2348031234567" } });
    expect((await decide("fulfilled", "Sent ₦500 airtime by hand").expect(201)).body.decisions).toHaveLength(2);
    const list = (await t.http.get("/api/admin/rewards/claims?status=fulfilled").set(t.auth("boss")).expect(200)).body;
    expect(list).toMatchObject({ total: 1, items: [{ id: claimId, displayName: "dayo" }] });
    const csv = await t.http.get("/api/admin/rewards/claims?format=csv").set(t.auth("boss")).expect(200);
    expect(csv.text).toContain("+2348031234567");
    expect(await audits("rewards_claims_export")).toBe(1);
    expect(await audits("rewards_claim_fulfilled")).toBe(1);
    await t.http.get("/api/admin/rewards/claims").set(t.auth("ada")).expect(403);

    // An unclaimed prize expires, and every claim's details go on the date promised.
    const other = await t.model<{ _id: unknown }>("RewardClaim").findOne({ uid: { $ne: "dayo" }, status: "pending" }).lean().exec();
    const sweeper = t.app.get(RewardsService);
    expect((await sweeper.sweep(new Date(Date.now() + 15 * DAY))).expired).toBeGreaterThanOrEqual(1);
    expect((await t.model<{ status: string }>("RewardClaim").findById(other!._id).lean().exec())!.status).toBe("expired");
    await sweeper.sweep(new Date(Date.now() + 400 * DAY));
    const gone = (await t.http.get("/api/admin/rewards/claims?status=fulfilled").set(t.auth("boss")).expect(200)).body.items[0];
    expect(gone).toMatchObject({ details: null, detailsDeleted: true });
    expect(await claims().countDocuments({ details: { $exists: true } })).toBe(0);
  });

  it("keeps the myHoodora AI trial for very active neighbours, and sets it up on the account's email", async () => {
    await freshDay();
    await admin().outcome("prize_airtime", { enabled: false, weight: 0 }).expect(200);
    await admin().outcome("prize_ai_trial", { minActiveDays: 0 }).expect(400);
    await admin().outcome("badge_credit", { minActiveDays: 5 }).expect(400);
    await admin().outcome("prize_ai_trial", { enabled: true, weight: 100000, stock: 3, dailyCap: null }).expect(200);
    const row = (await admin().get()).outcomes.find((o: { key: string }) => o.key === "prize_ai_trial");
    expect(row).toMatchObject({ prizeType: "ai_trial", minActiveDays: 20, valueNaira: 0 });
    // bola: 19 earlier days with a post, plus today's step, makes 20 of the last 30. ada: only today's.
    const posts = t.model("RewardPlay").db.collection("posts");
    await posts.insertMany(Array.from({ length: 19 }, (_, i) => ({ authorUid: "bola", message: `Day ${i}`, createdAt: new Date(Date.now() - (i + 1) * DAY) })));
    await step("ada");
    await step("bola");
    expect((await play("ada").expect(200)).body.play.outcome.key).toBe("badge_credit");
    const won = (await play("bola").expect(200)).body.play;
    expect(won.outcome).toMatchObject({ key: "prize_ai_trial", kind: "prize", prizeType: "ai_trial" });
    expect(won.claim).toMatchObject({ needsPhone: false, toAccountEmail: true });
    // The published odds say who it's for.
    const odds = (await t.http.get("/api/campaigns/rewards/odds").set(t.auth("ada")).expect(200)).body;
    expect(odds.outcomes.find((o: { label: string }) => o.label === "myHoodora AI trial")).toMatchObject({ minActiveDays: 20 });
    expect(odds.note).toMatch(/last 30 days/);
    // No number asked for: the account's email goes with the form, for staff to set it up.
    await t.http.post(`/api/campaigns/rewards/claims/${won.claim.id}`).set(t.auth("bola")).send({ fullName: "Bola Ade", consent: true }).expect(201);
    const claim = (await t.http.get("/api/admin/rewards/claims?prizeType=ai_trial").set(t.auth("boss")).expect(200)).body.items[0];
    expect(claim).toMatchObject({ prizeType: "ai_trial", details: { fullName: "Bola Ade", phone: null, email: "bola@test.dev" } });
    // Lower the bar and ada qualifies the next day.
    await freshDay();
    await admin().outcome("prize_ai_trial", { minActiveDays: null }).expect(200);
    expect((await play("ada").expect(200)).body.play.outcome.key).toBe("prize_ai_trial");
    await admin().outcome("prize_ai_trial", { enabled: false, weight: 0 }).expect(200);
    await posts.deleteMany({ authorUid: "bola", message: /^Day / });
  });

  it("locked again, earlier prizes disappear from what neighbours see", async () => {
    await lockNow();
    const v = await view("dayo");
    expect(v.terms).toBeNull();
    expect(words(v)).not.toMatch(/prize|win|airtime/i);
    expect(v.today).toBeNull();
    expect(v.history).toEqual([]);
    await t.http.post(`/api/campaigns/rewards/claims/${String((await claims().findOne({ uid: "dayo" }).lean().exec())!._id)}`).set(t.auth("dayo")).send({ fullName: "Dayo", consent: true }).expect(404);
  });
});
