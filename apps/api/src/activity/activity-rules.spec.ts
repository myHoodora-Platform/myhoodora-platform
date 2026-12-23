import { countsAsVisit, platformOf, retention } from "./activity-rules";

describe("platformOf", () => {
  it.each([
    ["okhttp/4.12.0", "android"],
    ["myHoodora/3 CFNetwork/1568.100.1 Darwin/24.0.0", "ios"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15", "web"],
    [undefined, "web"],
  ])("%s → %s", (ua, platform) => expect(platformOf(ua)).toBe(platform));
});

describe("countsAsVisit", () => {
  it("leaves out what an idle tab asks for by itself, and staff pages", () => {
    for (const p of ["/api/notifications", "/api/v1/notifications?limit=5", "/api/conversations/unread-count", "/api/realtime/stream", "/api/admin/insights", "/api/auth/session"]) expect(countsAsVisit(p)).toBe(false);
    for (const p of ["/api/posts/neighborhood/1", "/api/v1/users/me", "/api/conversations", "/api/push/opened"]) expect(countsAsVisit(p)).toBe(true);
  });
});

describe("retention", () => {
  const opts = { today: "2027-01-31", trackedSince: "2026-12-14", weeks: 2 };

  it("counts each person from their own joining day", () => {
    // Monday 14 and Sunday 20 December: one cohort, different second weeks.
    const joined = [{ uid: "a", day: "2026-12-14" }, { uid: "b", day: "2026-12-20" }, { uid: "c", day: "2026-12-15" }];
    const active = new Map([["a", ["2026-12-14", "2026-12-21"]], ["b", ["2026-12-21"]], ["c", ["2026-12-30"]]]);
    expect(retention(joined, active, opts)).toEqual([{ week: "2026-12-14", joined: 3, returned: [1, 1] }]);
  });

  it("says nothing about weeks that aren't over, or from before counting began", () => {
    expect(retention([{ uid: "a", day: "2027-01-20" }], new Map(), opts)[0]!.returned).toEqual([null, null]);
    expect(retention([{ uid: "a", day: "2026-12-01" }], new Map(), opts)[0]!.returned).toEqual([null, 0]);
    expect(retention([{ uid: "a", day: "2026-12-14" }], new Map(), { ...opts, trackedSince: null })[0]!.returned).toEqual([null, null]);
  });
});
