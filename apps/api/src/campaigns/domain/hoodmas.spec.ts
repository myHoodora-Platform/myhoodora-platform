import { chapterAt, datesProblem, earned, progress, tagPattern, type Facts } from "./hoodmas";

const d = (s: string) => new Date(`${s}T00:00:00+01:00`);
const dates = { startsAt: d("2026-12-15"), hoodmasEndsAt: d("2026-12-27"), goalsStartAt: d("2027-01-01"), challengesEndAt: d("2027-01-19"), endsAt: d("2027-01-26") };
const none: Facts = { hoodmasPosts: 0, goalPosts: 0, posts: 0, postsAnswered: 0, voices: 0, invitesVerified: 0, hasPhoto: false, hasBio: false, activeInNewYear: false };

describe("Hoodmas rules", () => {
  it("moves through its chapters on Lagos midnights", () => {
    const at = (iso: string) => chapterAt(dates, new Date(iso));
    expect(at("2026-12-14T22:59:59Z")).toBeNull();
    expect(at("2026-12-14T23:00:00Z")).toBe("hoodmas");
    expect(at("2026-12-28T12:00:00Z")).toBe("between");
    expect(at("2026-12-31T23:00:00Z")).toBe("goals");
    expect(at("2027-01-20T12:00:00Z")).toBe("closing");
    expect(at("2027-01-25T23:00:00Z")).toBeNull();
  });

  it("refuses dates out of order", () => {
    expect(datesProblem(dates)).toBeNull();
    expect(datesProblem({ ...dates, goalsStartAt: d("2026-12-20") })).toMatch(/in order/);
    expect(datesProblem({ ...dates, endsAt: d("2027-06-01") })).toMatch(/three months/);
  });

  it("earns nothing for nothing, and Champion only for everything", () => {
    expect(earned(none)).toEqual([]);
    const all: Facts = { hoodmasPosts: 1, goalPosts: 1, posts: 2, postsAnswered: 9, voices: 3, invitesVerified: 1, hasPhoto: true, hasBio: true, activeInNewYear: true };
    expect(earned(all)).toHaveLength(6);
    expect(earned({ ...all, hasBio: false })).not.toContain("hoodmas_champion");
    expect(progress(all).find((c) => c.key === "warmth")).toMatchObject({ done: 3, target: 3 });
  });

  it("reads the tag as a word", () => {
    const t = tagPattern("#Hoodmas");
    for (const yes of ["#hoodmas", "Lights on Allen! #Hoodmas.", "(#HOODMAS)"]) expect(t.test(yes)).toBe(true);
    for (const no of ["hoodmas", "#HoodmasSale", "x#Hoodmas", "##Hoodmas"]) expect(t.test(no)).toBe(false);
  });
});
