import type { NigerianState } from "../src/hoods/schemas/hood.schema";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

/** Contract §50: where neighbours are now, by Hood, city and state, on the Insights page. */
describe("Neighbour spread across Hoods", () => {
  let t: TestApp;
  const ids: Record<string, string> = {};

  async function hood(name: string, city: string, state: NigerianState, extra: Record<string, unknown> = {}) {
    const h = await t.hoods.create({ name, city, state, country: "Nigeria", location: { type: "Point", coordinates: [3.4, 6.5] }, radiusMeters: 1500, status: "active", ...extra });
    ids[name] = String(h._id);
    return ids[name];
  }

  beforeAll(async () => {
    t = await createTestApp();
    // Lagos: Lekki with 6 neighbours (activated), Yaba with 1, Surulere with none. Ibadan (Oyo): Bodija with 2.
    await hood("Lekki Phase 1", "Lagos", "Lagos");
    await hood("Yaba", "Lagos", "Lagos");
    await hood("Surulere", "Lagos", "Lagos");
    await hood("Bodija", "Ibadan", "Oyo");
    await hood("Store Review Demo", "Lagos", "Lagos", { reviewDemo: true });
    await hood("Old Estate", "Lagos", "Lagos", { status: "archived" });
    for (let i = 0; i < 6; i++) await t.member(`lekki${i}`, ids["Lekki Phase 1"]!);
    await t.member("yaba0", ids.Yaba!);
    await t.member("bodija0", ids.Bodija!);
    await t.member("bodija1", ids.Bodija!);
    await t.member("demo0", ids["Store Review Demo"]!);
    await t.member("archived0", ids["Old Estate"]!);
    // Closed accounts don't count; people not yet verified are counted apart.
    await t.member("gone", ids.Yaba!, { deactivatedAt: new Date() } as never);
    // Everyone else, by where they are with verification.
    await t.user("new1");
    await t.user("waiting", { verificationStatus: "pending_review", requestedHood: { id: ids.Yaba!, name: "Yaba", requestedAt: new Date() } } as never);
    await t.user("waiting2", { verificationStatus: "pending_review", requestedHood: { id: ids.Yaba!, name: "Yaba", requestedAt: new Date() } } as never);
    await t.user("waiting3", { verificationStatus: "pending_review", requestedHood: { id: ids.Bodija!, name: "Bodija", requestedAt: new Date() } } as never);
    await t.user("reviewOnly", { verificationStatus: "pending_review" } as never);
    await t.user("tried", { verificationAttempts: [{ at: new Date(), lat: 9.05, lng: 7.49, result: "outside_coverage" }] } as never);
    await t.user("refused", { verificationStatus: "rejected" } as never);
    // Verified with no Hood at all: not "in a paused or archived Hood".
    await t.user("staffNoHood", { verificationStatus: "verified", role: "moderator" } as never);
    await t.member("admin1", ids["Lekki Phase 1"]!, { role: "admin" });
  });
  afterAll(() => t.close());

  it("counts open, real Hoods and who is in them", async () => {
    const res = await t.http.get("/api/v1/admin/insights/spread").set(t.auth("admin1")).expect(200);
    const s = res.body;
    // The demo and archived Hoods aren't open places.
    expect(s.hoods).toEqual({ open: 4, withNeighbours: 3, empty: 1, activated: 1 });
    expect(s.activatedAt).toBe(5);
    // Staff (the admin, the moderator) and the demo Hood's people aren't counted (§59): 6 in Lekki, 1 in Yaba, 2 in Bodija, 1 in the archived one.
    expect(s.neighbours).toEqual({ verified: 10, inClosedHoods: 1, withoutHood: 0 });
    // The Hood Team's system account isn't a person, and closed accounts aren't counted.
    expect(s.people).toEqual({ total: 17, verified: 10, pendingReview: 4, failed: 1, neverTried: 1, rejected: 1 });
    expect(s.audience).toEqual({ everyone: false, left: { staff: 2, test: 0, demo: 1 } });
    expect(s.concentration.top5Share).toBeCloseTo(1);
    expect(s.concentration.medianPerHood).toBe(1.5);
    expect(s.buckets).toEqual([
      { label: "None", hoods: 1 },
      { label: "1", hoods: 1 },
      { label: "2 to 4", hoods: 1 },
      { label: "5 to 9", hoods: 1 },
      { label: "10 to 24", hoods: 0 },
      { label: "25 or more", hoods: 0 },
    ]);
  });

  it("counts staff and the demo Hood's people too when asked for everyone", async () => {
    const s = (await t.http.get("/api/v1/admin/insights/spread?everyone=true").set(t.auth("admin1")).expect(200)).body;
    // 7 in Lekki (6 + the admin), 1 in Yaba, 2 in Bodija, 1 in the demo Hood, 1 in the archived one, 1 with none.
    expect(s.neighbours).toEqual({ verified: 13, inClosedHoods: 2, withoutHood: 1 });
    expect(s.people).toEqual({ total: 20, verified: 13, pendingReview: 4, failed: 1, neverTried: 1, rejected: 1 });
    // Demo Hoods are never open places.
    expect(s.hoods.open).toBe(4);
  });

  it("spreads them by state and city, most neighbours first", async () => {
    const s = (await t.http.get("/api/v1/admin/insights/spread").set(t.auth("admin1")).expect(200)).body;
    expect(s.byState).toEqual([
      { state: "Lagos", hoods: 3, withNeighbours: 2, neighbours: 7 },
      { state: "Oyo", hoods: 1, withNeighbours: 1, neighbours: 2 },
    ]);
    expect(s.byCity).toEqual([
      { city: "Lagos", state: "Lagos", hoods: 3, withNeighbours: 2, neighbours: 7 },
      { city: "Ibadan", state: "Oyo", hoods: 1, withNeighbours: 1, neighbours: 2 },
    ]);
    expect(s.topHoods.map((h: { name: string; neighbours: number }) => [h.name, h.neighbours])).toEqual([
      ["Lekki Phase 1", 6],
      ["Bodija", 2],
      ["Yaba", 1],
    ]);
    expect(s.emptyHoods).toEqual([{ id: ids.Surulere, name: "Surulere", city: "Lagos", state: "Lagos" }]);
  });

  it("lists the join requests waiting, by the Hood asked for", async () => {
    const s = (await t.http.get("/api/v1/admin/insights/spread").set(t.auth("admin1")).expect(200)).body;
    expect(s.joinRequests).toEqual({
      total: 3,
      byHood: [
        { id: ids.Yaba, name: "Yaba", city: "Lagos", requests: 2 },
        { id: ids.Bodija, name: "Bodija", city: "Ibadan", requests: 1 },
      ],
    });
  });

  it("is for staff", async () => {
    await t.http.get("/api/v1/admin/insights/spread").set(t.auth("yaba0")).expect(403);
  });
});
