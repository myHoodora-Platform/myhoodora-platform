import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

const LEKKI = { lng: 3.4746, lat: 6.4478 };
const FAR = { lng: 7.4951, lat: 9.0579 };

/**
 * Contract §47: each attempt keeps how its point was found, so we can measure what works. Optional, so
 * the app builds already installed (which don't send it) keep verifying.
 */
describe("Verification attempts record their source", () => {
  let t: TestApp;
  let lekki: string;

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood("Lekki Phase 1", LEKKI.lng, LEKKI.lat, 2000);
    await t.member("admin1", lekki, { role: "admin" });
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  const verify = (uid: string, body: Record<string, unknown>) => t.http.post("/api/users/me/verify-location").set(t.auth(uid)).send(body);
  const lastAttempt = async (uid: string) => (await t.users.findOne({ uid }).lean())?.verificationAttempts.at(-1);

  it("keeps the source a client sends, on a match and outside every Hood", async () => {
    await t.user("gps-user");
    await verify("gps-user", { ...LEKKI, source: "gps" }).expect(200);
    expect(await lastAttempt("gps-user")).toMatchObject({ result: "matched", source: "gps" });

    await t.user("typed-user");
    await verify("typed-user", { ...FAR, source: "area" }).expect(200);
    expect(await lastAttempt("typed-user")).toMatchObject({ result: "outside_coverage", source: "area" });
  });

  it("accepts every source the clients use", async () => {
    for (const source of ["gps", "pin", "street", "area", "saved"]) {
      const uid = `source-${source}`;
      await t.user(uid);
      await verify(uid, { ...LEKKI, source }).expect(200);
      expect((await lastAttempt(uid))?.source).toBe(source);
    }
  });

  it("an installed build that sends no source still verifies, and its attempt has none (never a default)", async () => {
    await t.user("old-build");
    const res = await verify("old-build", { ...LEKKI }).expect(200);
    expect(res.body).toMatchObject({ verificationStatus: "verified", neighborhoodId: lekki });
    const attempt = await lastAttempt("old-build");
    expect(attempt).toMatchObject({ result: "matched" });
    expect(attempt).not.toHaveProperty("source");
  });

  it("refuses a source it doesn't know (400) and records nothing", async () => {
    await t.user("unknown-source");
    await verify("unknown-source", { ...LEKKI, source: "city" }).expect(400);
    expect(await lastAttempt("unknown-source")).toBeUndefined();
  });

  it("staff see it on the neighbour's attempts, and attempts without one carry no source field", async () => {
    await t.user("both", {
      verificationAttempts: [
        { at: new Date(), lat: FAR.lat, lng: FAR.lng, result: "outside_coverage" },
        { at: new Date(), lat: LEKKI.lat, lng: LEKKI.lng, source: "pin", result: "matched" },
      ],
    } as never);
    const res = await t.http.get("/api/admin/neighbours/both").set(t.auth("admin1")).expect(200);
    const [before, after] = res.body.verificationAttempts as Record<string, unknown>[];
    expect(before).not.toHaveProperty("source");
    expect(after).toMatchObject({ source: "pin", result: "matched" });
  });
});
