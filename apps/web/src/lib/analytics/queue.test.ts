import { describe, expect, it, vi } from "vitest";
import { AnalyticsQueue, ANALYTICS_SESSION_GAP_MS, RageDetector, viewOf, type ClientAnalyticsEvent } from "@myhoodora/api-contract/analytics";

function setup(appVersion?: string) {
  let now = Date.parse("2026-12-18T10:00:00Z");
  const sent: ClientAnalyticsEvent[][] = [];
  const q = new AnalyticsQueue({ send: async (e) => void sent.push(e), now: () => now, random: (() => { let r = 0; return () => (r = (r + 0.37) % 1); })(), appVersion });
  return { q, sent, later: (ms: number) => (now += ms) };
}

describe("AnalyticsQueue", () => {
  it("starts a session with app_open, takes ids out of addresses, and skips the same screen twice", async () => {
    const { q, sent } = setup("1.0.1");
    q.screen("/p/65a1b2c3d4e5f60718293a4b?from=push");
    q.screen("/p/65a1b2c3d4e5f60718293a4b");
    q.screen("/for-sale");
    await q.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.map((e) => [e.name, e.screen])).toEqual([
      ["app_open", undefined],
      ["screen_view", "/p/[id]"],
      ["screen_view", "/for-sale"],
    ]);
    expect(new Set(sent[0]!.map((e) => e.sessionId)).size).toBe(1);
    expect(sent[0]!.every((e) => e.appVersion === "1.0.1" && /^[A-Za-z0-9]{20}$/.test(e.sessionId))).toBe(true);
  });

  it("starts a new session after half an hour away", async () => {
    const { q, sent, later } = setup();
    q.screen("/news-feed");
    later(ANALYTICS_SESSION_GAP_MS + 1);
    q.screen("/news-feed");
    await q.flush();
    expect(sent[0]!.filter((e) => e.name === "app_open")).toHaveLength(2);
  });

  it("sends on its own at 20 events, and forgets everything on clear", async () => {
    const { q, sent } = setup();
    for (let i = 0; i < 19; i++) q.screen(`/page-${i}`);
    await Promise.resolve();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toHaveLength(20);
    q.screen("/later");
    q.clear();
    expect(q.pending).toBe(0);
    await q.flush();
    expect(sent).toHaveLength(1);
  });

  it("drops a batch the server refused instead of retrying", async () => {
    const send = vi.fn().mockRejectedValue(new Error("offline"));
    const q = new AnalyticsQueue({ send });
    q.screen("/news-feed");
    await q.flush();
    expect(q.pending).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("ends a screen's time on pause, and counts it again on coming back", async () => {
    const { q, sent, later } = setup();
    q.screen("/news-feed");
    later(12_000);
    await q.pause();
    await q.pause();
    later(60_000);
    q.resume();
    later(5_000);
    await q.pause();
    later(ANALYTICS_SESSION_GAP_MS + 1);
    q.resume();
    await q.flush();
    const all = sent.flat().map((e) => [e.name, e.screen ?? ""]);
    expect(all).toEqual([
      ["app_open", ""],
      ["screen_view", "/news-feed"],
      ["session_pause", "/news-feed"],
      ["screen_view", "/news-feed"],
      ["session_pause", "/news-feed"],
      // Away for over half an hour: a new session.
      ["app_open", ""],
      ["screen_view", "/news-feed"],
    ]);
    expect(new Set(sent.flat().map((e) => e.sessionId)).size).toBe(2);
  });
});

describe("RageDetector", () => {
  it("calls three quick taps in one spot a rage tap, not spread-out or slow ones", () => {
    const r = new RageDetector();
    expect(r.hit(0, 100, 100)).toBe(false);
    expect(r.hit(300, 105, 102)).toBe(false);
    expect(r.hit(600, 98, 104)).toBe(true);
    const slow = new RageDetector();
    expect([0, 1200, 2400].map((at) => slow.hit(at, 50, 50))).toEqual([false, false, false]);
    const apart = new RageDetector();
    expect([0, 100, 200].map((at, i) => apart.hit(at, 50 + i * 80, 50))).toEqual([false, false, false]);
  });
});

describe("viewOf", () => {
  it("sorts widths into phone, tablet and desktop", () => {
    expect([320, 639, 640, 1023, 1024, 1440].map(viewOf)).toEqual(["phone", "phone", "tablet", "tablet", "desktop", "desktop"]);
  });
});
