import { analyseSessions, DWELL_CAP_MS, dwellTimes, LEFT } from "./flows";
import { duration, findings } from "./findings";

const S = 1000;
const view = (screen: string, at: number) => ({ name: "screen_view", screen, at });
const pause = (at: number) => ({ name: "session_pause", at });

describe("session flows", () => {
  it("times each screen until the next event, and counts entries, leaves and steps", () => {
    const r = analyseSessions([
      { platform: "android", events: [{ name: "app_open", at: 0 }, view("/news-feed", 0), view("/p/[id]", 20 * S), view("/news-feed", 80 * S), pause(90 * S)] },
      { platform: "web", events: [view("/news-feed", 0), view("/for-sale", 5 * S)] },
    ]);
    const feed = r.screens.find((s) => s.screen === "/news-feed")!;
    expect(feed).toEqual(expect.objectContaining({ views: 3, timed: 3, entries: 2, leaves: 1, totalMs: 35 * S, medianMs: 10 * S }));
    // The last screen with nothing after it: left, but no time.
    expect(r.screens.find((s) => s.screen === "/for-sale")).toEqual(expect.objectContaining({ views: 1, timed: 0, leaves: 1 }));
    expect(r.paths).toEqual(
      expect.arrayContaining([
        { from: "/news-feed", to: "/p/[id]", count: 1 },
        { from: "/p/[id]", to: "/news-feed", count: 1 },
        { from: "/news-feed", to: LEFT, count: 1 },
        { from: "/for-sale", to: LEFT, count: 1 },
      ]),
    );
    expect(r.sessions).toEqual({ count: 2, medianScreens: 3, medianEngagedMs: 47.5 * S, singleScreenShare: 0 });
  });

  it("puts a session's start before its first screen when they share a time", () => {
    const r = analyseSessions([{ events: [view("/news-feed", 0), { name: "app_open", at: 0 }, view("/groups", 10 * S), pause(12 * S)] }]);
    expect(r.screens.find((s) => s.screen === "/news-feed")).toEqual(expect.objectContaining({ medianMs: 10 * S, entries: 1 }));
  });

  it("doesn't end a screen's time on a tap", () => {
    const r = analyseSessions([{ events: [view("/news-feed", 0), { name: "tap", at: 3 * S }, view("/p/[id]", 9 * S), pause(10 * S)] }]);
    expect(r.screens.find((s) => s.screen === "/news-feed")!.medianMs).toBe(9 * S);
  });

  it("doesn't count a screen left open past the cap", () => {
    const r = analyseSessions([{ events: [view("/inbox", 0), view("/inbox/[id]", DWELL_CAP_MS + 1), pause(DWELL_CAP_MS + 2 * S)] }]);
    expect(r.screens.find((s) => s.screen === "/inbox")).toEqual(expect.objectContaining({ timed: 0, totalMs: 0 }));
  });

  it("gives each view in a timeline its own time, within its session", () => {
    const t = dwellTimes([
      { name: "screen_view", screen: "/a", at: 10 * S, sessionId: "s2" },
      { name: "screen_view", screen: "/b", at: 0, sessionId: "s1" },
      { name: "session_pause", at: 4 * S, sessionId: "s1" },
      { name: "post_created", at: 2 * S },
    ]);
    expect([...t.entries()]).toEqual([[1, 4 * S]]);
  });
});

describe("findings", () => {
  const screen = (screen: string, views: number, leaves: number, medianMs: number, totalMs = medianMs * views) => ({ screen, views, timed: views, medianMs, totalMs, entries: 0, leaves });
  const sessions = { count: 100, medianScreens: 3, medianEngagedMs: 120 * S, singleScreenShare: 0.4 };

  it("says where visits end, what people pass through, what holds them, and the funnel's biggest drop", () => {
    const f = findings({
      screens: [screen("/news-feed", 400, 60, 40 * S), screen("/for-sale/[id]", 80, 40, 20 * S), screen("/groups", 50, 15, 2 * S)],
      sessions,
      byPlatform: [
        { platform: "android", ...sessions, medianEngagedMs: 150 * S },
        { platform: "web", ...sessions, medianEngagedMs: 40 * S },
      ],
      paths: [{ from: "/news-feed", to: "/p/[id]", count: 120 }],
      funnel: [
        { label: "Signed up", people: 50 },
        { label: "Verified", people: 40 },
        { label: "Posted", people: 8 },
      ],
      weekOneReturn: { latest: 0.42, previous: 0.3, joined: 30 },
    });
    const byId = Object.fromEntries(f.map((x) => [x.id, x]));
    expect(byId.leaves).toEqual(expect.objectContaining({ title: "50% of visits to /for-sale/[id] end there", screen: "/for-sale/[id]" }));
    expect(byId.quick!.title).toBe("People leave /groups within seconds");
    expect(byId.held!.screen).toBe("/news-feed");
    expect(byId.path!.title).toBe("The most common step: /news-feed → /p/[id]");
    expect(byId.single!.title).toBe("40% of sessions see one screen only");
    expect(byId.platform!.title).toBe("Sessions on the web are shorter");
    expect(byId.funnel).toEqual(expect.objectContaining({ title: "Biggest drop: verified → posted", tone: "watch" }));
    expect(byId.return).toEqual(expect.objectContaining({ tone: "good", detail: "Up from 30% the week before." }));
  });

  it("puts time in words", () => {
    expect([duration(400), duration(45 * S), duration(90 * 60 * S), duration(4376 * 60 * S)]).toEqual(["1 second", "45 seconds", "90 min", "73 hours"]);
  });

  it("says nothing without enough data behind it", () => {
    expect(
      findings({
        screens: [screen("/news-feed", 10, 9, 1 * S)],
        sessions: { ...sessions, count: 5 },
        byPlatform: [],
        paths: [{ from: "/a", to: "/b", count: 3 }],
        funnel: [
          { label: "Signed up", people: 4 },
          { label: "Verified", people: 1 },
        ],
        weekOneReturn: { latest: 0.5, previous: 0.1, joined: 3 },
      }),
    ).toEqual([]);
  });
});
