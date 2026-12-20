import { getModelToken } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { LookupOutcomeCount } from "../src/lookups/lookup-outcomes.module";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

const KEY = "test-lookup-key-0123456789";

/**
 * Contract §49: the web server reports each address lookup's outcome, and staff see the counts on the
 * Verification page, with the areas that weren't found and whether they're Hood names (Step 6's question).
 */
describe("Address lookup outcomes", () => {
  let t: TestApp;
  let counts: Model<LookupOutcomeCount>;

  beforeAll(async () => {
    process.env.LOOKUP_OUTCOMES_KEY = KEY;
    t = await createTestApp();
    counts = t.app.get(getModelToken(LookupOutcomeCount.name));
    const lekki = await t.hood("Lekki Phase 1", 3.4746, 6.4478, 2000);
    await t.hood("Magodo GRA", 3.3792, 6.6177, 1500);
    await t.member("admin1", lekki, { role: "admin" });
    await t.member("ada", lekki);
  });
  afterAll(async () => {
    delete process.env.LOOKUP_OUTCOMES_KEY;
    await t.close();
  });

  const report = (outcome: string, city: string, area: string, key: string | null = KEY) => {
    const req = t.http.post("/api/v1/internal/lookup-outcomes");
    if (key !== null) req.set("x-lookup-key", key);
    return req.send({ outcome, city, area });
  };

  it("only the web server, with the shared key, can count", async () => {
    await report("not_found", "Lagos", "Magodo GRA", null).expect(401);
    await report("not_found", "Lagos", "Magodo GRA", "wrong").expect(401);
    await report("not_found", "Lagos", "Magodo GRA", `${KEY}x`).expect(401);
    expect(await counts.countDocuments()).toBe(0);
    await report("not_found", "Lagos", "Magodo GRA").expect(204);
    expect(await counts.countDocuments()).toBe(1);
  });

  it("takes only the known outcomes, and nothing long", async () => {
    await report("street_address", "Lagos", "Ikeja").expect(400);
    await report("not_found", "Lagos", "x".repeat(101)).expect(400);
    await t.http.post("/api/v1/internal/lookup-outcomes").set("x-lookup-key", KEY).send({ outcome: "area", city: "Lagos", area: "Ikeja", street: "12 Allen Avenue" }).expect(400);
  });

  it("is never rate-limited: every lookup on the site comes from the web server's address", async () => {
    for (let i = 0; i < 25; i++) await report("street", "Lagos", "Ikeja").expect(204);
  });

  it("counts by day, outcome, city and area, ignoring case and spacing", async () => {
    await counts.deleteMany({});
    await report("not_found", "Lagos", "Magodo GRA").expect(204);
    await report("not_found", "lagos", "magodo  gra").expect(204);
    await report("not_found", "Lagos", "Nowhere Estate").expect(204);
    await report("area", "Lagos", "Ikeja").expect(204);
    await report("street", "Lagos", "Ikeja").expect(204);
    await report("city", "Lagos", "Unknown Estate").expect(204);
    // Older than the window asked for.
    await counts.create({ day: "2026-01-01", outcome: "not_found", cityKey: "lagos", areaKey: "old estate", city: "Lagos", area: "Old Estate", n: 9, expiresAt: new Date(Date.now() + 86_400_000) });

    const res = await t.http.get("/api/v1/admin/lookup-outcomes?days=30").set(t.auth("admin1")).expect(200);
    expect(res.body.days).toBe(30);
    expect(res.body.totals).toEqual({ street: 1, area: 1, city: 1, not_found: 3, timeout: 0, error: 0 });
    expect(res.body.notFound).toEqual([
      { city: "Lagos", area: "Magodo GRA", n: 2, hood: { id: expect.any(String), name: "Magodo GRA", city: "Lagos" } },
      { city: "Lagos", area: "Nowhere Estate", n: 1, hood: null },
    ]);
    expect(res.body.notFoundHoodNames).toBe(2);
    expect(res.body.streetMissed).toEqual([{ city: "Lagos", area: "Ikeja", n: 1 }]);
  });

  it("keeps each day's counts for 180 days, then lets them expire", async () => {
    const row = await counts.findOne({ areaKey: "nowhere estate" }).lean();
    const keptDays = (row!.expiresAt.getTime() - Date.parse(row!.day)) / 86_400_000;
    expect(keptDays).toBe(180);
  });

  it("is for staff who review verification", async () => {
    await t.http.get("/api/v1/admin/lookup-outcomes").set(t.auth("ada")).expect(403);
    await t.http.get("/api/v1/admin/lookup-outcomes?days=0").set(t.auth("admin1")).expect(400);
    await t.http.get("/api/v1/admin/lookup-outcomes?days=181").set(t.auth("admin1")).expect(400);
  });

  it("finds our own Hood by the typed area's name, for the web server only (the \"Masifa\" lookup)", async () => {
    const find = (name: string, city: string, key: string | null = KEY) => {
      const req = t.http.get(`/api/v1/internal/hood-by-name?${new URLSearchParams({ name, city })}`);
      if (key !== null) req.set("x-lookup-key", key);
      return req;
    };
    await find("Magodo GRA", "Lagos", null).expect(401);
    await find("Magodo GRA", "Lagos", "wrong").expect(401);
    expect((await find("  magodo   gra ", "LAGOS").expect(200)).body.hood).toEqual({ name: "Magodo GRA", lat: 6.6177, lng: 3.3792, radiusMeters: 1500 });
    // Another city, a different name, a closed Hood, a store reviewers' demo Hood, or a pattern: nothing.
    expect((await find("Magodo GRA", "Ibadan").expect(200)).body.hood).toBeNull();
    expect((await find("Magodo", "Lagos").expect(200)).body.hood).toBeNull();
    expect((await find("Magodo.GRA", "Lagos").expect(200)).body.hood).toBeNull();
    expect((await find(".*", "Lagos").expect(200)).body.hood).toBeNull();
    await t.hoods.create({ name: "Paused Hood", city: "Lagos", state: "Lagos", country: "Nigeria", location: { type: "Point", coordinates: [3.3, 6.5] }, radiusMeters: 1000, status: "paused" });
    await t.hoods.create({ name: "Review Demo", city: "Lagos", state: "Lagos", country: "Nigeria", location: { type: "Point", coordinates: [3.0, 6.0] }, radiusMeters: 1000, status: "active", reviewDemo: true });
    expect((await find("Paused Hood", "Lagos").expect(200)).body.hood).toBeNull();
    expect((await find("Review Demo", "Lagos").expect(200)).body.hood).toBeNull();
    await find("x".repeat(101), "Lagos").expect(400);
  });
});
