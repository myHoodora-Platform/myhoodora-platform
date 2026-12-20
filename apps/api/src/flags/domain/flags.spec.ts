import { bucket, compare, decide, hash, normalCdf, type FlagRule } from "./flags";

const flag = (patch: Partial<FlagRule> = {}): FlagRule => ({ key: "new-composer", on: true, rollout: 100, ...patch });
const people = Array.from({ length: 10_000 }, (_, i) => `u${i}`);

describe("feature flags", () => {
  it("hashes the same way every time", () => {
    expect(hash("abc")).toBe(hash("abc"));
    expect(hash("abc")).not.toBe(hash("abd"));
    expect(bucket("f", "ada")).toBe(bucket("f", "ada"));
  });

  it("is off when switched off, or for the wrong platform, Hood or group", () => {
    const v = { uid: "ada", platform: "android", hoodId: "h1", inCohort: false };
    expect(decide(flag({ on: false }), v)).toEqual({ on: false });
    expect(decide(flag({ platforms: ["ios"] }), v)).toEqual({ on: false });
    expect(decide(flag({ hoodIds: ["h2"] }), v)).toEqual({ on: false });
    expect(decide(flag({ cohort: "c1" }), v)).toEqual({ on: false });
    expect(decide(flag({ cohort: "c1" }), { ...v, inCohort: true })).toEqual({ on: true });
  });

  it("reaches about the rollout's share, and widening it keeps everyone who had it", () => {
    const on = (rollout: number) => new Set(people.filter((uid) => decide(flag({ rollout }), { uid, platform: "web" }).on));
    const ten = on(10);
    const fifty = on(50);
    expect(ten.size).toBeGreaterThan(900);
    expect(ten.size).toBeLessThan(1100);
    expect(fifty.size).toBeGreaterThan(4800);
    expect([...ten].every((u) => fifty.has(u))).toBe(true);
    expect(on(0).size).toBe(0);
  });

  it("splits versions by weight, and a person keeps theirs", () => {
    const f = flag({ variants: [{ key: "control", weight: 1 }, { key: "big-button", weight: 3 }] });
    const counts: Record<string, number> = {};
    for (const uid of people) {
      const d = decide(f, { uid, platform: "web" });
      if (d.on && d.variant) counts[d.variant] = (counts[d.variant] ?? 0) + 1;
    }
    expect(counts.control! / 10_000).toBeGreaterThan(0.22);
    expect(counts.control! / 10_000).toBeLessThan(0.28);
    expect(decide(f, { uid: "ada", platform: "web" })).toEqual(decide(f, { uid: "ada", platform: "web" }));
  });

  it("says how sure a difference is, and nothing with too few people", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    const clear = compare({ people: 1000, converted: 100 }, { people: 1000, converted: 150 });
    expect(clear.lift).toBeCloseTo(0.05);
    expect(clear.confidence!).toBeGreaterThan(0.99);
    const noise = compare({ people: 200, converted: 20 }, { people: 200, converted: 22 });
    expect(noise.confidence!).toBeLessThan(0.5);
    expect(compare({ people: 10, converted: 1 }, { people: 10, converted: 5 })).toEqual(expect.objectContaining({ enough: false, confidence: null }));
  });
});
