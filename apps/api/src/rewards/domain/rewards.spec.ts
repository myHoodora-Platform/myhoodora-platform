import { effectiveWeights, formatFor, normalPhone, oddsTable, pick, prizeBlock, SEED_OUTCOMES, unlockMissing, type OutcomeRule, type PlayContext } from "./rewards";

const now = new Date("2026-12-20T12:00:00+01:00");
const later = new Date("2027-01-31T00:00:00+01:00");
const ctx = (over: Partial<PlayContext> = {}): PlayContext => ({
  open: true,
  flagged: false,
  day: { issued: {}, spentNaira: 0 },
  dailyBudgetNaira: 1_000_000,
  lifetimeNaira: 0,
  lifetimeCapNaira: 100_000,
  fallbackKey: "badge_credit",
  activeDays: 30,
  ...over,
});
/** A small seeded random, so the long run is the same every time. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const withPrizes = (patch: Partial<OutcomeRule> = {}): OutcomeRule[] =>
  SEED_OUTCOMES.map((o) => (o.key === "prize_airtime" ? { ...o, enabled: true, weight: 10, stock: 100, dailyCap: 50, ...patch } : o));

describe("reward reveal rules", () => {
  it("starts with no-prize outcomes on and every prize off at weight 0", () => {
    expect(SEED_OUTCOMES.filter((o) => o.kind === "no_prize").every((o) => o.enabled && o.weight > 0)).toBe(true);
    expect(SEED_OUTCOMES.filter((o) => o.kind === "prize").every((o) => !o.enabled && o.weight === 0)).toBe(true);
    expect(new Set(SEED_OUTCOMES.filter((o) => o.kind === "prize").map((o) => o.prizeType))).toEqual(new Set(["airtime", "data", "voucher", "hamper", "local_discount", "merchandise", "ai_trial"]));
  });

  it("follows the weights over a long run", () => {
    const weights = effectiveWeights(SEED_OUTCOMES, ctx({ open: false }));
    const total = weights.reduce((s, w) => s + w.weight, 0);
    const random = seeded(42);
    const runs = 200_000;
    const seen = new Map<string, number>();
    for (let i = 0; i < runs; i++) {
      const k = pick(weights, random())!;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    for (const w of weights) expect(Math.abs((seen.get(w.key) ?? 0) / runs - w.weight / total)).toBeLessThan(0.005);
  });

  it("never returns a prize while locked, whatever the prize rows say", () => {
    const outcomes = withPrizes({ weight: 1000 });
    const weights = effectiveWeights(outcomes, ctx({ open: false }));
    expect(weights.some((w) => w.key.startsWith("prize_"))).toBe(false);
    const random = seeded(7);
    for (let i = 0; i < 10_000; i++) expect(pick(weights, random())!.startsWith("prize_")).toBe(false);
    // Its weight went to the fallback, so the other outcomes keep their chances.
    expect(weights.find((w) => w.key === "badge_credit")!.weight).toBe(30 + 1000);
    expect(weights.find((w) => w.key === "streak_shield")!.weight).toBe(20);
  });

  it("moves a prize's weight to the fallback when it's out of stock, at its daily cap, over budget or flagged", () => {
    const outcomes = withPrizes();
    const has = (c: PlayContext, list = outcomes) => effectiveWeights(list, c).some((w) => w.key === "prize_airtime");
    expect(has(ctx())).toBe(true);
    expect(has(ctx(), withPrizes({ stock: 0 }))).toBe(false);
    expect(has(ctx(), withPrizes({ stock: null }))).toBe(true);
    expect(has(ctx({ day: { issued: { prize_airtime: 50 }, spentNaira: 0 } }))).toBe(false);
    expect(has(ctx({ day: { issued: {}, spentNaira: 999_800 } }))).toBe(false);
    expect(has(ctx({ lifetimeNaira: 99_800 }))).toBe(false);
    expect(has(ctx({ flagged: true }))).toBe(false);
    expect(prizeBlock(outcomes.find((o) => o.key === "prize_airtime")!, ctx({ flagged: true }))).toBe("flagged");
    const capped = effectiveWeights(outcomes, ctx({ day: { issued: { prize_airtime: 50 }, spentNaira: 0 } }));
    expect(capped.find((w) => w.key === "badge_credit")!.weight).toBe(40);
  });

  it("gives the AI trial only to very active neighbours, rarely; anyone else's share goes to the fallback", () => {
    const seed = SEED_OUTCOMES.find((o) => o.key === "prize_ai_trial")!;
    expect(seed).toMatchObject({ prizeType: "ai_trial", minActiveDays: 20, enabled: false, weight: 0, stock: 0 });
    const outcomes = SEED_OUTCOMES.map((o) => (o.key === "prize_ai_trial" ? { ...o, enabled: true, weight: 1, stock: 5, dailyCap: 1 } : o));
    const has = (activeDays: number) => effectiveWeights(outcomes, ctx({ activeDays })).some((w) => w.key === "prize_ai_trial");
    expect(has(19)).toBe(false);
    expect(prizeBlock(outcomes.find((o) => o.key === "prize_ai_trial")!, ctx({ activeDays: 19 }))).toBe("not_active_enough");
    expect(has(20)).toBe(true);
    expect(effectiveWeights(outcomes, ctx({ activeDays: 3 })).find((w) => w.key === "badge_credit")!.weight).toBe(31);
    // Other prizes have no gate.
    expect(prizeBlock({ ...outcomes.find((o) => o.key === "prize_airtime")!, enabled: true, weight: 1, stock: 1, dailyCap: 1 }, ctx({ activeDays: 0 }))).toBeNull();
    // The published odds say who it's for.
    expect(oddsTable(outcomes, true).find((r) => r.label === "myHoodora AI trial")).toMatchObject({ minActiveDays: 20 });
  });

  it("opens prizes only with the owner's unlock, a clearance reference, a future expiry and a live campaign", () => {
    const full = { prizesUnlocked: true, clearanceRef: "NLRC/2026/123", unlockExpiresAt: later, unlockRequestedBy: "owner" };
    expect(unlockMissing(full, true, now)).toEqual([]);
    expect(unlockMissing({ ...full, prizesUnlocked: false }, true, now)).toHaveLength(1);
    expect(unlockMissing({ ...full, clearanceRef: " " }, true, now)).toHaveLength(1);
    expect(unlockMissing({ ...full, unlockExpiresAt: now }, true, now)).toHaveLength(1);
    expect(unlockMissing(full, false, now)).toHaveLength(1);
  });

  it("publishes odds from the weights, prizes only once open", () => {
    const outcomes = withPrizes();
    expect(oddsTable(outcomes, false).some((o) => o.kind === "prize")).toBe(false);
    expect(oddsTable(outcomes, false).reduce((s, o) => s + o.percent, 0)).toBeCloseTo(100, 0);
    expect(oddsTable(outcomes, true).find((o) => o.label === "Airtime")!.percent).toBeCloseTo((10 / 110) * 100, 0);
  });

  it("reads a Nigerian number either way", () => {
    expect(normalPhone("0803 123 4567")).toBe("+2348031234567");
    expect(normalPhone("+234 803-123-4567")).toBe("+2348031234567");
    expect(normalPhone("12345")).toBeNull();
  });

  it("picks each person's format at random, about evenly, and keeps it all day", () => {
    const all = ["wheel", "scratch", "box"] as const;
    const counts = { wheel: 0, scratch: 0, box: 0 };
    for (let i = 0; i < 30_000; i++) counts[formatFor(all, `uid-${i}`, "2026-12-20", "festive-2026")]++;
    for (const f of all) expect(Math.abs(counts[f] / 30_000 - 1 / 3)).toBeLessThan(0.02);
    expect(formatFor(all, "ada", "2026-12-20")).toBe(formatFor(all, "ada", "2026-12-20"));
    // Across days the same person gets a mix.
    const days = new Set(Array.from({ length: 30 }, (_, d) => formatFor(all, "ada", `2026-12-${String(d + 1).padStart(2, "0")}`)));
    expect(days.size).toBe(3);
    expect(formatFor(["box"], "ada", "2026-12-20")).toBe("box");
    expect(formatFor(["wheel", "box"], "ada", "2026-12-20")).toMatch(/^(wheel|box)$/);
  });
});
