import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

/** Everyone in your Hood you can write to, a page at a time (GET /users/search, contract §8). */
describe("The neighbour list", () => {
  let t: TestApp;
  let lekki: string;
  const list = async (as: string, query = "") => (await t.http.get(`/api/users/search?messageable=true${query}`).set(t.auth(as)).expect(200)).body as { uid: string; displayName: string }[];

  beforeAll(async () => {
    t = await createTestApp();
    lekki = await t.hood("Lekki Phase 1", 3.4746, 6.4478, 2000);
    const yaba = await t.hood("Yaba", 3.3711, 6.5095, 1500);
    await t.member("me", lekki, { displayName: "Me Myself" });
    // 120 neighbours, half written in small letters, ten of them with the same name.
    for (let i = 0; i < 120; i++) {
      const name = i < 10 ? "Ada Obi" : `Neighbour ${String(i).padStart(3, "0")}`;
      await t.member(`n${i}`, lekki, { displayName: i % 2 ? name.toLowerCase() : name });
    }
    await t.member("elsewhere", yaba, { displayName: "Ada Elsewhere" });
    await t.user("unverified", { neighborhoodId: lekki, displayName: "Ada Unverified" });
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  it("pages through everyone once, A to Z whatever the capitals, and nobody from outside", async () => {
    const pages = [await list("me", "&limit=50"), await list("me", "&limit=50&skip=50"), await list("me", "&limit=50&skip=100")];
    expect(pages.map((p) => p.length)).toEqual([50, 50, 20]);
    const all = pages.flat();
    expect(new Set(all.map((p) => p.uid)).size).toBe(120);
    const names = all.map((p) => p.displayName.toLowerCase());
    expect(names).toEqual([...names].sort());
    expect(names.slice(0, 10).every((n) => n === "ada obi")).toBe(true);
    expect(all.map((p) => p.uid)).not.toEqual(expect.arrayContaining(["elsewhere"]));
    expect(JSON.stringify(all)).not.toMatch(/email|location|phone|"me"|unverified/);
  });

  it("leaves out people who don't take messages from neighbours they haven't written to, and blocks", async () => {
    await t.http.patch("/api/users/me/preferences").set(t.auth("n20")).send({ privacy: { messaging: "nobody" } }).expect(200);
    await t.http.patch("/api/users/me/preferences").set(t.auth("n21")).send({ privacy: { messaging: "contacts" } }).expect(200);
    await t.http.post("/api/users/me/blocks").set(t.auth("n22")).send({ uid: "me" }).expect(204);
    const all = [...(await list("me", "&limit=50")), ...(await list("me", "&limit=50&skip=50")), ...(await list("me", "&limit=50&skip=100"))].map((p) => p.uid);
    expect(all).toHaveLength(117);
    for (const uid of ["n20", "n21", "n22"]) expect(all).not.toContain(uid);
    // By name they're still found (a group invite isn't a message); a block hides either way.
    const named = (await t.http.get("/api/users/search?q=neighbour 02").set(t.auth("me")).expect(200)).body.map((p: { uid: string }) => p.uid);
    expect(named).toEqual(expect.arrayContaining(["n20", "n21"]));
    expect(named).not.toContain("n22");
  });

  it("nothing for someone who isn't verified here, and no huge pages", async () => {
    expect(await list("unverified")).toEqual([]);
    await t.http.get("/api/users/search?limit=500").set(t.auth("me")).expect(400);
  });
});
