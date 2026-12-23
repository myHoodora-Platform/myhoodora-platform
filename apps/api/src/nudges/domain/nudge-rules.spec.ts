import { awayDue, awayMessage, digestDue, digestIsEmpty, inAwayWindow, lagosHour, messageEmailKey, nextNudgeTime, rankDigestPosts, shouldEmailMessage } from "./nudge-rules";

const at = (iso: string) => new Date(iso);

describe("message email", () => {
  const messageAt = at("2026-12-17T10:00:00Z");
  const base = { unread: 1, lastReadAt: at("2026-12-17T09:00:00Z"), lastSeenAt: at("2026-12-17T09:30:00Z"), messageAt, muted: false, request: false };

  it("goes when the message is unread and they haven't used myHoodora since", () => {
    expect(shouldEmailMessage(base)).toBe(true);
    expect(shouldEmailMessage({ ...base, lastSeenAt: null })).toBe(true);
  });

  it("doesn't go once they've read it, opened the app, muted it, or for a request", () => {
    expect(shouldEmailMessage({ ...base, unread: 0 })).toBe(false);
    expect(shouldEmailMessage({ ...base, lastReadAt: at("2026-12-17T10:05:00Z") })).toBe(false);
    expect(shouldEmailMessage({ ...base, lastSeenAt: at("2026-12-17T10:10:00Z") })).toBe(false);
    expect(shouldEmailMessage({ ...base, muted: true })).toBe(false);
    expect(shouldEmailMessage({ ...base, request: true })).toBe(false);
  });

  it("is keyed per conversation, person and Lagos day", () => {
    // 23:30 UTC is already the next day in Lagos.
    expect(messageEmailKey("c1", "ada", at("2026-12-17T23:30:00Z"))).toBe("message-email:c1:ada:2026-12-18");
    expect(messageEmailKey("c1", "ada", at("2026-12-17T10:00:00Z"))).toBe("message-email:c1:ada:2026-12-17");
  });
});

describe("daytime nudges", () => {
  it("go now in the day, and wait for 07:00 WAT at night", () => {
    const noon = at("2026-12-17T11:00:00Z");
    expect(nextNudgeTime(noon)).toBe(noon);
    // 22:00 WAT → 07:00 WAT next day (06:00 UTC).
    expect(nextNudgeTime(at("2026-12-17T21:00:00Z")).toISOString()).toBe("2026-12-18T06:00:00.000Z");
    // 03:00 WAT → 07:00 WAT the same day.
    expect(nextNudgeTime(at("2026-12-17T02:00:00Z")).toISOString()).toBe("2026-12-17T06:00:00.000Z");
    expect(lagosHour(at("2026-12-17T06:00:00Z"))).toBe(7);
  });
});

describe("digest", () => {
  it("daily from 07:00 to 11:00 WAT; weekly only on Mondays", () => {
    const thursday8am = at("2026-12-17T07:00:00Z");
    const monday8am = at("2026-12-21T07:00:00Z");
    expect(digestDue(thursday8am, "daily")).toBe(true);
    expect(digestDue(thursday8am, "weekly")).toBe(false);
    expect(digestDue(monday8am, "weekly")).toBe(true);
    expect(digestDue(at("2026-12-17T05:59:00Z"), "daily")).toBe(false);
    expect(digestDue(at("2026-12-17T10:00:00Z"), "daily")).toBe(false);
    expect(digestDue(thursday8am, "off")).toBe(false);
  });

  it("ranks alerts first, then what neighbours talk about, without their own or hidden authors' posts", () => {
    const row = (id: string, extra: Partial<Parameters<typeof rankDigestPosts>[0][number]> = {}) => ({ id, authorUid: "x", category: "general", reactions: 0, comments: 0, createdAt: at("2026-12-17T08:00:00Z"), ...extra });
    const ranked = rankDigestPosts(
      [row("quiet"), row("busy", { comments: 6 }), row("liked", { reactions: 10 }), row("alert", { category: "alert" }), row("urgent", { category: "alert", urgent: true }), row("mine", { authorUid: "me", comments: 50 }), row("blocked", { authorUid: "bad", comments: 50 })],
      { uid: "me", hidden: new Set(["bad"]) },
    );
    expect(ranked.map((r) => r.id)).toEqual(["urgent", "alert", "busy", "liked", "quiet"]);
  });

  it("is empty only when every part is", () => {
    expect(digestIsEmpty({ posts: [], events: [], freeItems: [], activity: [] })).toBe(true);
    expect(digestIsEmpty({ posts: [], events: [], freeItems: [], activity: [1] })).toBe(false);
  });
});

describe("while you were away", () => {
  const now = at("2026-12-23T11:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  it("is due after a week away, and only once a fortnight", () => {
    expect(awayDue({ seenAt: daysAgo(6), now })).toBe(false);
    expect(awayDue({ seenAt: daysAgo(7), now })).toBe(true);
    expect(awayDue({ seenAt: daysAgo(30), nudgedAt: daysAgo(13), now })).toBe(false);
    expect(awayDue({ seenAt: daysAgo(30), nudgedAt: daysAgo(14), now })).toBe(true);
    expect(awayDue({ seenAt: null, now })).toBe(false);
  });

  it("only from 10:00 to 19:00 in Lagos", () => {
    expect(inAwayWindow(at("2026-12-23T08:59:00Z"))).toBe(false); // 09:59 WAT
    expect(inAwayWindow(at("2026-12-23T09:00:00Z"))).toBe(true); // 10:00 WAT
    expect(inAwayWindow(at("2026-12-23T17:59:00Z"))).toBe(true);
    expect(inAwayWindow(at("2026-12-23T18:00:00Z"))).toBe(false); // 19:00 WAT
  });

  it("says how much is new, in plain words", () => {
    expect(awayMessage(1, "Palm Grove").body).toMatch(/^1 new post in Palm Grove since/);
    expect(awayMessage(12, "Palm Grove").body).toMatch(/^12 new posts in Palm Grove/);
    expect(awayMessage(400, "Palm Grove").body).toMatch(/^50\+ new posts/);
  });
});
