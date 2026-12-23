import { addDays, atWat, dateDraw, performancePick, rotationPick, upcomingPicks, watDate, watHour, weekdayIndex, type DailyItemStat } from "./schedule";

describe("Lagos time", () => {
  it("turns a moment into the Lagos date and hour", () => {
    // 23:30 UTC is already 00:30 the next day in Lagos.
    expect(watDate(new Date("2026-11-17T23:30:00Z"))).toBe("2026-11-18");
    expect(watHour(new Date("2026-11-17T23:30:00Z"))).toBe(0);
    expect(watDate(new Date("2026-11-17T22:59:00Z"))).toBe("2026-11-17");
  });

  it("finds the moment for a Lagos date and time", () => {
    expect(atWat("2026-11-18", "08:00").toISOString()).toBe("2026-11-18T07:00:00.000Z");
    expect(atWat("2026-12-31", "00:00").toISOString()).toBe("2026-12-30T23:00:00.000Z");
  });

  it("counts days and weekdays", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(weekdayIndex("2026-11-16")).toBe(0); // Monday
    expect(weekdayIndex("2026-11-22")).toBe(6); // Sunday
  });
});

describe("rotationPick", () => {
  const daily = Array.from({ length: 60 }, (_, i) => `D${String(i + 1).padStart(2, "0")}`);

  it("lines the weekday themes up: Mondays get Monday items", () => {
    expect(rotationPick(daily, "2026-11-16")).toBe("D01");
    expect(rotationPick(daily, "2026-11-22")).toBe("D07");
    expect(rotationPick(daily, "2026-11-23")).toBe("D08");
  });

  it("goes round the whole weeks (spares are only picked by hand)", () => {
    // 8 whole weeks after the anchor Monday: back to the start.
    expect(rotationPick(daily, "2027-01-11")).toBe("D01");
    expect(rotationPick(daily, "2027-01-10")).toBe("D56");
  });

  it("copes with dates before the anchor and with a short bank", () => {
    expect(rotationPick(daily, "2026-11-15")).toBe("D56");
    expect(rotationPick(["D01", "D02"], "2026-11-20")).toBe("D01");
    expect(rotationPick([], "2026-11-20")).toBeNull();
  });
});

describe("performancePick", () => {
  const daily = Array.from({ length: 56 }, (_, i) => `D${String(i + 1).padStart(2, "0")}`);
  // Mondays' slot: D01, D08, D15 … D50.
  const mondays = Array.from({ length: 8 }, (_, k) => `D${String(k * 7 + 1).padStart(2, "0")}`);
  const none = new Map<string, DailyItemStat>();

  it("keeps the weekday theme: a Monday only ever gets a Monday item", () => {
    for (let w = 0; w < 20; w++) expect(mondays).toContain(performancePick(daily, addDays("2026-11-16", w * 7), none, new Map()));
  });

  it("with no history, goes round least-used first and never repeats within six weeks", () => {
    const dates = Array.from({ length: 8 }, (_, w) => addDays("2026-11-16", w * 7));
    const picks = upcomingPicks(daily, dates, none, new Map());
    expect(new Set(picks).size).toBe(8);
  });

  it("mostly sends the item neighbours answer most, and sometimes tries a less-tested one", () => {
    const stats = new Map<string, DailyItemStat>(mondays.map((c, i) => [c, { days: 5, avgCommenters: c === "D22" ? 9 : i }]));
    stats.set("D50", { days: 0, avgCommenters: 0 });
    const dates = Array.from({ length: 400 }, (_, i) => addDays("2026-11-16", i * 7));
    const picks = dates.map((d) => performancePick(daily, d, stats, new Map()));
    const best = picks.filter((p) => p === "D22").length / picks.length;
    expect(best).toBeGreaterThan(0.7);
    expect(best).toBeLessThan(0.9);
    expect(picks).toContain("D50");
  });

  it("rests an item that went out recently, even the best one", () => {
    const stats = new Map<string, DailyItemStat>(mondays.map((c) => [c, { days: 5, avgCommenters: c === "D22" ? 9 : 1 }]));
    const lastUsed = new Map([["D22", "2026-11-16"]]);
    expect(performancePick(daily, "2026-11-23", stats, lastUsed)).not.toBe("D22");
  });

  it("is the same on every server for the same date, and chosen days win", () => {
    const stats = new Map<string, DailyItemStat>(mondays.map((c, i) => [c, { days: 4, avgCommenters: i }]));
    expect(performancePick(daily, "2026-12-07", stats, new Map())).toBe(performancePick(daily, "2026-12-07", stats, new Map()));
    expect(upcomingPicks(daily, ["2026-12-07"], stats, new Map(), { "2026-12-07": "D99" })).toEqual(["D99"]);
    expect(dateDraw("2026-12-07")).toBe(dateDraw("2026-12-07"));
  });

  it("falls back to the simple rotation for a bank smaller than a week", () => {
    expect(performancePick(["D01", "D02"], "2026-11-20", none, new Map())).toBe("D01");
  });
});
