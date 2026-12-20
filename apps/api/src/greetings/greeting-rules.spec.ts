import { ANNOUNCEMENT_CAPS, audienceMatches, eligible, inQuietHours, pickAnnouncement, pushedToday, type AnnouncementRule, type AskContext, type ViewRow } from "./greeting-rules";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Noon in Lagos. */
const now = new Date("2027-02-10T11:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

const rule = (over: Partial<AnnouncementRule> = {}): AnnouncementRule => ({ key: "a", enabled: true, startsAt: ago(HOUR), endsAt: new Date(now.getTime() + DAY), ...over });
const ctx = (over: Partial<AskContext> = {}): AskContext => ({
  now,
  who: { verificationStatus: "verified", hoodId: "h1", createdAt: ago(30 * DAY) },
  platform: "app",
  legacy: false,
  views: [],
  ...over,
});
const view = (key: string, lastAt: Date, over: Partial<ViewRow> = {}): ViewRow => ({ key, at: lastAt, lastAt, count: 1, shows: [lastAt], intrusive: true, ...over });

describe("announcements: who sees what, and how often", () => {
  it("only within its times, for its audience and on its platforms", () => {
    expect(eligible(rule(), ctx())).toBe(true);
    expect(eligible(rule({ enabled: false }), ctx())).toBe(false);
    expect(eligible(rule({ startsAt: new Date(now.getTime() + HOUR) }), ctx())).toBe(false);
    expect(eligible(rule({ endsAt: now }), ctx())).toBe(false);
    expect(eligible(rule({ platforms: ["web"] }), ctx())).toBe(false);
    // An older client doesn't say where it is: it gets both.
    expect(eligible(rule({ platforms: ["web"] }), ctx({ platform: null }))).toBe(true);
    expect(audienceMatches({ type: "hood", hoodIds: ["h2"] }, { verificationStatus: "verified", hoodId: "h1" })).toBe(false);
    expect(audienceMatches({ type: "hood", hoodIds: ["h1"] }, { verificationStatus: "verified", hoodId: "h1" })).toBe(true);
    expect(audienceMatches({ type: "all" }, { verificationStatus: "unverified", hoodId: null })).toBe(false);
    expect(audienceMatches({ type: "unverified" }, { verificationStatus: "unverified", hoodId: null })).toBe(true);
    expect(audienceMatches({ type: "unverified" }, { verificationStatus: "verified", hoodId: "h1" })).toBe(false);
  });

  it("never in someone's first day", () => {
    expect(eligible(rule(), ctx({ who: { verificationStatus: "verified", hoodId: "h1", createdAt: ago(23 * HOUR) } }))).toBe(false);
    expect(eligible(rule(), ctx({ who: { verificationStatus: "verified", hoodId: "h1", createdAt: ago(25 * HOUR) } }))).toBe(true);
  });

  it("comes back only as many times as set, and only after the gap", () => {
    const twice = rule({ repeat: { times: 2, gapDays: 3 } });
    expect(eligible(twice, ctx({ views: [view("a", ago(2 * DAY))] }))).toBe(false);
    expect(eligible(twice, ctx({ views: [view("a", ago(4 * DAY))] }))).toBe(true);
    expect(eligible(twice, ctx({ views: [view("a", ago(4 * DAY), { count: 2 })] }))).toBe(false);
    // Once, by default; and an older client only ever once (it remembers on the device).
    expect(eligible(rule(), ctx({ views: [view("a", ago(9 * DAY))] }))).toBe(false);
    expect(eligible(twice, ctx({ legacy: true, platform: null, views: [view("a", ago(4 * DAY))] }))).toBe(false);
    // Older rows: only `at`.
    expect(eligible(twice, ctx({ views: [{ key: "a", at: ago(4 * DAY) }] }))).toBe(true);
  });

  it("at most one pop-up a day and three a week, whatever is switched on; a strip doesn't count", () => {
    expect(eligible(rule(), ctx({ views: [view("b", ago(5 * HOUR))] }))).toBe(false);
    expect(eligible(rule({ layout: "strip" }), ctx({ views: [view("b", ago(5 * HOUR))] }))).toBe(true);
    expect(eligible(rule(), ctx({ views: [view("b", ago(5 * HOUR), { intrusive: false })] }))).toBe(true);
    const week = [view("b", ago(2 * DAY)), view("c", ago(4 * DAY)), view("d", ago(6 * DAY))];
    expect(eligible(rule(), ctx({ views: week }))).toBe(false);
    expect(eligible(rule(), ctx({ views: week.slice(0, 2) }))).toBe(true);
    expect(ANNOUNCEMENT_CAPS).toMatchObject({ perDay: 1, perWeek: 3, sponsoredPerWeek: 1 });
  });

  it("a sponsored one: once a week at most, never to an older client, and after any official one", () => {
    const ad = rule({ key: "ad", kind: "sponsored", layout: "strip" });
    expect(eligible(ad, ctx())).toBe(true);
    expect(eligible(ad, ctx({ legacy: true, platform: null }))).toBe(false);
    expect(eligible(ad, ctx({ views: [view("other-ad", ago(3 * DAY), { sponsored: true, intrusive: false })] }))).toBe(false);
    expect(eligible(ad, ctx({ views: [view("other-ad", ago(8 * DAY), { sponsored: true, intrusive: false })] }))).toBe(true);
    const official = rule({ key: "off", layout: "strip", startsAt: ago(5 * HOUR) });
    expect(pickAnnouncement([ad, official], ctx())?.key).toBe("off");
  });

  it("an older client never gets one without a picture; otherwise the one that began last", () => {
    expect(pickAnnouncement([rule({ key: "words" })], ctx({ legacy: true, platform: null }), () => false)).toBeNull();
    expect(pickAnnouncement([rule({ key: "old", startsAt: ago(5 * HOUR) }), rule({ key: "new" })], ctx())?.key).toBe("new");
  });

  it("pushes: never from 21:00 to 08:00 in Lagos, and one a Lagos day", () => {
    expect(inQuietHours(new Date("2027-02-10T19:59:00Z"))).toBe(false); // 20:59 Lagos
    expect(inQuietHours(new Date("2027-02-10T20:00:00Z"))).toBe(true); // 21:00
    expect(inQuietHours(new Date("2027-02-11T06:59:00Z"))).toBe(true); // 07:59
    expect(inQuietHours(new Date("2027-02-11T07:00:00Z"))).toBe(false); // 08:00
    expect(pushedToday([ago(2 * HOUR), null], now)).toBe(true);
    // 23:30 Lagos the day before.
    expect(pushedToday([new Date("2027-02-09T22:30:00Z")], now)).toBe(false);
  });
});
