import { closeLoopDraft, groupStats, lagosHour, lagosWeekday, median, percentages, pollResultsText, statsOf, type PostEngagement } from "./engagement";

describe("percentages", () => {
  it("always adds up to 100", () => {
    expect(percentages([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentages([24, 11, 6])).toEqual([58, 27, 15]);
    expect(percentages([2, 1]).reduce((a, b) => a + b)).toBe(100);
    expect(percentages([0, 0])).toEqual([0, 0]);
  });
});

describe("pollResultsText", () => {
  const options = [
    { id: "o1", text: "Saturday 10 am" },
    { id: "o2", text: "Sunday after service" },
    { id: "o3", text: "Wednesday 7 pm" },
  ];

  it("lists the options most votes first, with whole percentages and the turnout", () => {
    const r = pollResultsText(options, { o1: 11, o2: 24, o3: 6 });
    expect(r?.total).toBe(41);
    expect(r?.text.split("\n")).toEqual(["Results are in 🗳️", "• Sunday after service: 58%", "• Saturday 10 am: 27%", "• Wednesday 7 pm: 15%", "Thank you to the 41 neighbours who voted 🙏"]);
  });

  it("keeps the options' order on a tie, and lists options nobody chose", () => {
    const r = pollResultsText(options, { o1: 2, o2: 2 });
    expect(r?.text).toContain("• Saturday 10 am: 50%\n• Sunday after service: 50%\n• Wednesday 7 pm: 0%");
  });

  it("stays quiet below three votes", () => {
    expect(pollResultsText(options, { o1: 1, o2: 1 })).toBeNull();
  });
});

describe("performance stats", () => {
  const at = (iso: string) => new Date(iso);
  const post = (over: Partial<PostEngagement>): PostEngagement => ({ contentItemId: "i1", createdAt: at("2026-11-16T07:00:00Z"), reactions: 0, comments: 0, commenters: 0, ...over });

  it("averages per post, counts days in Lagos time, and how many became conversations", () => {
    const s = statsOf([
      post({ reactions: 10, comments: 4, commenters: 3, firstCommentAt: at("2026-11-16T07:30:00Z") }),
      post({ createdAt: at("2026-11-16T22:30:00Z"), reactions: 2, comments: 0, commenters: 0 }), // 23:30 in Lagos, same day
      post({ createdAt: at("2026-11-17T23:30:00Z"), reactions: 3, comments: 5, commenters: 5, firstCommentAt: at("2026-11-18T01:00:00Z") }), // 00:30 on the 18th
    ]);
    expect(s).toEqual({ posts: 3, days: 2, avgReactions: 5, avgComments: 3, avgCommenters: 2.7, conversationRate: 0.67, medianMinutesToFirstComment: 60 });
  });

  it("has no first-comment time when nobody commented", () => {
    expect(statsOf([post({})]).medianMinutesToFirstComment).toBeNull();
    expect(median([5, 1, 3, 9])).toBe(4);
  });

  it("groups by Lagos weekday and hour", () => {
    const posts = [post({ createdAt: at("2026-11-16T06:30:00Z") }), post({ createdAt: at("2026-11-16T18:00:00Z") }), post({ createdAt: at("2026-11-17T18:00:00Z") })];
    expect(groupStats(posts, lagosWeekday).map((g) => [g.key, g.stats.posts])).toEqual([
      [0, 2],
      [1, 1],
    ]);
    expect(groupStats(posts, lagosHour).map((g) => [g.key, g.stats.posts])).toEqual([
      [7, 1],
      [19, 2],
    ]);
  });
});

describe("closeLoopDraft", () => {
  it("thanks the Hood, lists answers without names, and invites more", () => {
    const draft = closeLoopDraft("Oko-Oba", ["Mama Ayo in the market,   fast and fair", "", "x".repeat(200)]);
    expect(draft.split("\n")[0]).toBe("Thank you, Oko-Oba! Here's what you shared 🙌");
    expect(draft).toContain("• Mama Ayo in the market, fast and fair");
    expect(draft).toContain(`• ${"x".repeat(117)}…`);
    expect(draft.split("\n").at(-1)).toBe("Missed it? Add yours below 👇");
  });
});
