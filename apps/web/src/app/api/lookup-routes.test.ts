import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The Admin SDK's verifier is the only stub: "sc:<uid>" is a good session cookie and "id:<uid>" a good ID token
// (the mobile app's Bearer token); anything else is refused.
// `google.keysDown` makes Google's signing keys unfetchable, failing the way the SDK reports it.
const google = vi.hoisted(() => ({ keysDown: false }));
vi.mock("firebase-admin/app", () => ({ getApps: () => [], initializeApp: () => ({ name: "session-verifier" }) }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifySessionCookie: async (c: string) => {
      if (google.keysDown) throw Object.assign(new Error("Error while making request: connect ETIMEDOUT. Error code: ETIMEDOUT"), { code: "auth/argument-error" });
      const [kind, uid] = c.split(":");
      if (kind !== "sc" || !uid) throw Object.assign(new Error("bad"), { code: "auth/argument-error" });
      return { uid };
    },
    verifyIdToken: async (t: string) => {
      if (google.keysDown) throw Object.assign(new Error("Error while making request: connect ETIMEDOUT. Error code: ETIMEDOUT"), { code: "auth/argument-error" });
      const [kind, uid] = t.split(":");
      if (kind !== "id" || !uid) throw Object.assign(new Error("bad"), { code: "auth/argument-error" });
      return { uid };
    },
  }),
}));
// `after` (work done once the answer has gone) is collected here and run by the test.
const afterWork = vi.hoisted(() => [] as (() => unknown)[]);
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (fn: () => unknown) => void afterWork.push(fn) }));
// These tests cover the real path; vitest otherwise runs in mock mode, where there is no server session.
vi.mock("@/lib/api/config", () => ({ API_BASE_URL: "http://api.test/api", USE_MOCKS: false }));

const { GET: geocode } = await import("./geocode/route");
const { GET: reverseGeocode } = await import("./reverse-geocode/route");
const { GET: locatePlace } = await import("./geocode/place/route");
const { GET: ipLocation } = await import("./ip-location/route");
const { resetLookupLimits } = await import("@/lib/auth/lookup-guard");

const get = (path: string, opts: { as?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`http://localhost:3000${path}`, { headers: { ...(opts.as ? { cookie: `__session=${opts.as}` } : {}), ...opts.headers } });

const routes = [
  { name: "geocode", call: (o?: Parameters<typeof get>[1]) => geocode(get("/api/geocode?street=Admiralty%20Way&area=Lekki%20Phase%201&city=Lagos", o)) },
  { name: "geocode-place", call: (o?: Parameters<typeof get>[1]) => locatePlace(get("/api/geocode/place?q=Abuja", o)) },
  { name: "reverse-geocode", call: (o?: Parameters<typeof get>[1]) => reverseGeocode(get("/api/reverse-geocode?lat=6.4478&lng=3.4746", o)) },
  { name: "ip-location", call: (o?: Parameters<typeof get>[1]) => ipLocation(get("/api/ip-location", { ...o, headers: { "x-forwarded-for": "102.89.1.1", ...o?.headers } })) },
] as const;

/** The third parties these routes spend quota with. */
const thirdParty = () => vi.mocked(globalThis.fetch);
const thirdPartyAnswers = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/search")) return Response.json([{ lat: "6.4478", lon: "3.4746" }]);
      if (url.includes("/reverse")) return Response.json({ display_name: "Admiralty Way, Lekki Phase 1, Lagos" });
      return Response.json({ status: "success", lat: 6.45, lon: 3.47, city: "Lagos", region: "LA", country: "Nigeria" });
    }),
  );

beforeEach(() => {
  process.env.GEOCODE_MAPS_CO_API_KEY = "test-key";
  resetLookupLimits();
  thirdPartyAnswers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  google.keysDown = false;
});

// Audit B14: the proxy doesn't cover /api/*, so these were open to anyone on the internet.
describe.each(routes)("GET /api/$name", ({ call }) => {
  it("refuses a visitor who isn't signed in (401) without spending any quota", async () => {
    for (const as of [undefined, "forged", "id:ada"]) {
      const res = await call({ as });
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(thirdParty()).not.toHaveBeenCalled();
  });

  it("answers a signed-in visitor", async () => {
    const res = await call({ as: "sc:ada" });
    expect(res.status).toBe(200);
    expect(thirdParty()).toHaveBeenCalled();
  });

  it("limits each person, and one person's lookups don't use up a neighbour's on the same address", async () => {
    for (let i = 0; i < 20; i++) expect((await call({ as: "sc:ada" })).status).toBe(200);
    const spent = thirdParty().mock.calls.length;
    const blocked = await call({ as: "sc:ada" });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(thirdParty().mock.calls.length).toBe(spent);
    // Same address (the test requests all come from one), different person.
    expect((await call({ as: "sc:bola" })).status).toBe(200);
  });

  it("the allowance comes back after a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (let i = 0; i < 20; i++) await call({ as: "sc:ada" });
      expect((await call({ as: "sc:ada" })).status).toBe(429);
      vi.setSystemTime(Date.now() + 61_000);
      expect((await call({ as: "sc:ada" })).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a third party that doesn't answer in time is a 504, not a hung request", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }));
    expect((await call({ as: "sc:ada" })).status).toBe(504);
  });

  it("gives every third-party request a time limit", async () => {
    await call({ as: "sc:ada" });
    for (const [, init] of thirdParty().mock.calls) expect((init as RequestInit | undefined)?.signal).toBeInstanceOf(AbortSignal);
  });

  it("when the session can't be checked (Google's keys unfetchable) it is 503: quota stays protected, nobody is told they're signed out", async () => {
    google.keysDown = true;
    expect((await call({ as: "sc:ada" })).status).toBe(503);
    expect(thirdParty()).not.toHaveBeenCalled();
  });
});

// The mobile app has no cookie: it sends its Firebase ID token, as it does to the API.
describe.each(routes)("GET /api/$name from the mobile app (Bearer ID token)", ({ call }) => {
  const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

  it("answers a valid ID token", async () => {
    expect((await call(bearer("id:ada"))).status).toBe(200);
  });

  it("refuses a forged token, or a session cookie passed off as one, without spending quota", async () => {
    for (const token of ["forged", "sc:ada"]) expect((await call(bearer(token))).status).toBe(401);
    expect(thirdParty()).not.toHaveBeenCalled();
  });

  it("shares one allowance per person across the app and the browser", async () => {
    for (let i = 0; i < 10; i++) await call({ as: "sc:ada" });
    for (let i = 0; i < 10; i++) expect((await call(bearer("id:ada"))).status).toBe(200);
    expect((await call(bearer("id:ada"))).status).toBe(429);
  });

  it("is 503, not 401, when Google's keys can't be fetched", async () => {
    google.keysDown = true;
    expect((await call(bearer("id:ada"))).status).toBe(503);
  });
});

describe("input the routes pass on to third parties", () => {
  it("geocode: an address without its street, area or city, or absurdly long, is refused before any lookup", async () => {
    for (const query of ["", "?street=Admiralty%20Way&city=Lagos", "?street=Admiralty%20Way&area=Lekki", "?area=Lekki&city=Lagos", "?street=%20&area=Lekki&city=Lagos"]) {
      expect((await geocode(get(`/api/geocode${query}`, { as: "sc:ada" }))).status).toBe(400);
    }
    expect((await geocode(get(`/api/geocode?street=${"a".repeat(101)}&area=Lekki&city=Lagos`, { as: "sc:ada" }))).status).toBe(400);
    expect(thirdParty()).not.toHaveBeenCalled();
  });

  it("reverse-geocode: missing, non-numeric or out-of-range coordinates are refused (a missing one is not 0)", async () => {
    for (const query of ["", "?lat=6.4", "?lng=3.4", "?lat=abc&lng=3.4", "?lat=91&lng=3.4", "?lat=6.4&lng=181"]) {
      expect((await reverseGeocode(get(`/api/reverse-geocode${query}`, { as: "sc:ada" }))).status).toBe(400);
    }
    expect(thirdParty()).not.toHaveBeenCalled();
  });

  it("ip-location: only a real IP address is ever put into the lookup URL", async () => {
    for (const forwarded of ["8.8.8.8/../admin?x=", "not-an-ip", "127.0.0.1", "::1", ""]) {
      const res = await ipLocation(get("/api/ip-location", { as: "sc:ada", headers: { "x-forwarded-for": forwarded } }));
      expect(res.status).toBe(404);
    }
    expect(thirdParty()).not.toHaveBeenCalled();
    await ipLocation(get("/api/ip-location", { as: "sc:ada", headers: { "x-forwarded-for": "102.89.1.1, 10.0.0.1" } }));
    expect(String(thirdParty().mock.calls[0]![0])).toBe("http://ip-api.com/json/102.89.1.1?fields=status,lat,lon,city,region,country");
  });

  it("ip-location: the hosting platform's own answer is used without a lookup", async () => {
    const res = await ipLocation(get("/api/ip-location", { as: "sc:ada", headers: { "x-vercel-ip-latitude": "6.45", "x-vercel-ip-longitude": "3.39" } }));
    expect(await res.json()).toMatchObject({ lat: 6.45, lng: 3.39, source: "vercel" });
    expect(thirdParty()).not.toHaveBeenCalled();
  });
});

// Contract §47: one line per address lookup says what the geocoder made of it, without the street.
describe("GET /api/geocode logs its outcome", () => {
  const STREET = "12 Admiralty Way";
  const lookUp = () => geocode(get(`/api/geocode?${new URLSearchParams({ street: STREET, area: "Lekki Phase 1", city: "Lagos" })}`, { as: "sc:ada" }));
  const answer = (reply: (url: string) => Response | Promise<Response>) => vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => reply(String(input))));
  const outcomes = (info: ReturnType<typeof vi.spyOn>) =>
    info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>).filter((l) => l.event === "geocode_outcome");

  it.each([
    ["street", 200, () => answer(() => Response.json([{ lat: "6.4478", lon: "3.4746" }]))],
    ["area", 200, () => answer((url) => Response.json(url.includes("Admiralty") ? [] : [{ lat: "6.4478", lon: "3.4746" }]))],
    ["not_found", 404, () => answer(() => Response.json([]))],
    ["timeout", 504, () => answer(() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")))],
    ["error", 500, () => answer(() => new Response("down", { status: 503 }))],
  ] as const)("%s: one line, with the city and area but never the street", async (outcome, status, reply) => {
    reply();
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await lookUp()).status).toBe(status);
    expect(outcomes(info)).toEqual([{ event: "geocode_outcome", outcome, city: "Lagos", area: "Lekki Phase 1" }]);
    for (const [line] of info.mock.calls) expect(String(line)).not.toMatch(/Admiralty|\b12\b/);
  });

  it("a refused or incomplete request looked nothing up, so it logs nothing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await geocode(get("/api/geocode?street=Admiralty%20Way&city=Lagos", { as: "sc:ada" }));
    await lookUp().then(() => undefined); // signed in: logged once
    await geocode(get("/api/geocode?street=Admiralty%20Way&area=Lekki&city=Lagos"));
    expect(outcomes(info)).toHaveLength(1);
  });
});

// Step 4 (§48): the city-middle fallback, behind GEOCODE_CITY_FALLBACK, for onboarding's lookups only.
describe("GET /api/geocode city-middle fallback", () => {
  const COVERAGE = { total: 3, states: [{ state: "Lagos", hoods: 3, cities: [{ city: "Lagos", areas: ["Ikeja", "Yaba", "Lekki Phase 1"] }] }] };
  /** The coverage API, and a geocoder that knows only Lagos's middle. */
  const answers = () =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/neighborhoods/coverage")) return Response.json(COVERAGE);
        return Response.json(url.searchParams.get("q") === "Lagos, Lagos State" ? [{ lat: "6.5244", lon: "3.3792" }] : []);
      }),
    );
  const lookUp = (city = "Lagos", extra: Record<string, string> = { fallback: "city" }) =>
    geocode(get(`/api/geocode?${new URLSearchParams({ street: "12 Allen Avenue", area: "Nowhere Estate", city, ...extra })}`, { as: "sc:ada" }));

  beforeEach(() => {
    answers();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });
  afterEach(() => {
    delete process.env.GEOCODE_CITY_FALLBACK;
  });

  it("flag on, asked, a city we're live in (any case): the city's middle as an area point, logged as city", async () => {
    process.env.GEOCODE_CITY_FALLBACK = "on";
    const res = await lookUp("lagos");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ lat: 6.5244, lng: 3.3792, precision: "area", basis: "city" });
    const lines = vi.mocked(console.info).mock.calls.map(([l]) => JSON.parse(String(l)));
    expect(lines).toContainEqual({ event: "geocode_outcome", outcome: "city", city: "lagos", area: "Nowhere Estate" });
  });

  it("a city we're not live in: 404 as before", async () => {
    process.env.GEOCODE_CITY_FALLBACK = "on";
    expect((await lookUp("Abeokuta")).status).toBe(404);
  });

  it("not asked for (an alert's place): 404 as before, even with the flag on", async () => {
    process.env.GEOCODE_CITY_FALLBACK = "on";
    expect((await lookUp("Lagos", {})).status).toBe(404);
  });

  it.each([undefined, "off", "true", "ON"])("flag %s: today's behaviour (404), and coverage isn't even fetched", async (flag) => {
    if (flag !== undefined) process.env.GEOCODE_CITY_FALLBACK = flag;
    expect((await lookUp()).status).toBe(404);
    expect(vi.mocked(globalThis.fetch).mock.calls.map(([u]) => String(u)).some((u) => u.includes("/neighborhoods/coverage"))).toBe(false);
  });
});

// §49: each outcome is also counted by the API, for the Verification page (the host keeps logs briefly).
describe("GET /api/geocode reports its outcome to the API", () => {
  const lookUp = (as = "sc:ada", query = "street=12%20Admiralty%20Way&area=Lekki%20Phase%201&city=Lagos") => geocode(get(`/api/geocode?${query}`, { as }));
  const reported = () =>
    vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(([u]) => String(u).includes("/internal/lookup-outcomes"))
      .map(([u, init]) => ({ url: String(u), key: (init?.headers as Record<string, string>)["x-lookup-key"], body: JSON.parse(String(init?.body)) }));

  beforeEach(() => {
    afterWork.length = 0;
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });
  afterEach(() => {
    delete process.env.LOOKUP_OUTCOMES_KEY;
  });

  it("with the key set: after answering, sends the outcome, city and area (never the street) with the key", async () => {
    process.env.LOOKUP_OUTCOMES_KEY = "shared-key";
    expect((await lookUp()).status).toBe(200);
    expect(reported()).toEqual([]); // not before the answer
    await Promise.all(afterWork.map((w) => w()));
    expect(reported()).toEqual([{ url: "http://api.test/api/internal/lookup-outcomes", key: "shared-key", body: { outcome: "street", city: "Lagos", area: "Lekki Phase 1" } }]);
    expect(JSON.stringify(reported())).not.toMatch(/Admiralty/);
  });

  it("a failed report never fails the lookup", async () => {
    process.env.LOOKUP_OUTCOMES_KEY = "shared-key";
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => (String(input).includes("/internal/") ? Promise.reject(new Error("API down")) : answer(input, init)));
    expect((await lookUp()).status).toBe(200);
    await expect(Promise.all(afterWork.map((w) => w()))).resolves.toBeDefined();
  });

  it("without the key: logs only, sends nothing", async () => {
    expect((await lookUp()).status).toBe(200);
    expect(afterWork).toEqual([]);
  });

  it("a refused or incomplete request looked nothing up, so it reports nothing", async () => {
    process.env.LOOKUP_OUTCOMES_KEY = "shared-key";
    expect((await geocode(get("/api/geocode?street=12%20Admiralty%20Way&area=Lekki%20Phase%201&city=Lagos"))).status).toBe(401);
    expect((await lookUp("sc:ada", "street=Admiralty%20Way&city=Lagos")).status).toBe(400);
    expect(afterWork).toEqual([]);
  });
});


// Our own Hood names come first: "Masifa" in Ogbomoso is a Hood of ours that the geocoder doesn't know.
describe("GET /api/geocode with an area that is one of our Hoods", () => {
  const MASIFA = { name: "Masifa", lat: 8.1335, lng: 4.2401, radiusMeters: 1500 };
  /** The API (knows Masifa, Ogbomoso), and a geocoder answering `geocoder` for the street and nothing for the area. */
  const answers = (geocoder: () => Response | Promise<Response>, api: () => Response | Promise<Response> = () => Response.json({ hood: MASIFA })) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/internal/hood-by-name")) return api();
        if (url.pathname.includes("/internal/")) return new Response(null, { status: 204 });
        return url.searchParams.get("q")?.includes("Oke Ado") ? geocoder() : Response.json([]);
      }),
    );
  const lookUp = () => geocode(get(`/api/geocode?${new URLSearchParams({ street: "4 Oke Ado Street", area: "Masifa", city: "Ogbomoso" })}`, { as: "sc:ada" }));
  const asked = () => vi.mocked(globalThis.fetch).mock.calls.map(([u, init]) => ({ url: String(u), key: (init?.headers as Record<string, string> | undefined)?.["x-lookup-key"] }));

  beforeEach(() => {
    process.env.LOOKUP_OUTCOMES_KEY = "shared-key";
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });
  afterEach(() => {
    delete process.env.LOOKUP_OUTCOMES_KEY;
  });

  it("the geocoder can't find it: the Hood's middle, for them to place their home, not 404", async () => {
    answers(() => Response.json([]));
    const res = await lookUp();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ lat: 8.1335, lng: 4.2401, precision: "area", basis: "area" });
    expect(asked()[0]).toEqual({ url: "http://api.test/api/internal/hood-by-name?name=Masifa&city=Ogbomoso", key: "shared-key" });
  });

  it("the street found inside the Hood: the street", async () => {
    answers(() => Response.json([{ lat: "8.1370", lon: "4.2420" }]));
    expect(await (await lookUp()).json()).toEqual(expect.objectContaining({ lat: 8.137, lng: 4.242, precision: "street" }));
  });

  it("a street of that name somewhere else: the Hood's middle, not the other place", async () => {
    answers(() => Response.json([{ lat: "7.3775", lon: "3.9470" }])); // Ibadan
    expect(await (await lookUp()).json()).toEqual({ lat: 8.1335, lng: 4.2401, precision: "area", basis: "area" });
  });

  it("the geocoder down: the Hood is answer enough", async () => {
    answers(() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")));
    expect((await lookUp()).status).toBe(200);
  });

  it("not one of ours, the API unreachable, or no key: as before", async () => {
    answers(() => Response.json([]), () => Response.json({ hood: null }));
    expect((await lookUp()).status).toBe(404);
    answers(() => Response.json([]), () => Promise.reject(new Error("API down")));
    expect((await lookUp()).status).toBe(404);
    delete process.env.LOOKUP_OUTCOMES_KEY;
    answers(() => Response.json([]));
    expect((await lookUp()).status).toBe(404);
    expect(asked().some((a) => a.url.includes("hood-by-name"))).toBe(false);
  });
});
