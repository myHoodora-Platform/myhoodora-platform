import { describe, expect, it } from "vitest";
import type { RewardsView } from "@myhoodora/api-contract/rewards";
import { wheelLabels, wheelLines } from "@myhoodora/api-contract/rewards";
import { activeGateLine, claimConsentExtra, claimLine, entryCopy, resultHeadline, wheelTurn } from "./reward-copy";

const base: RewardsView = { available: false, reason: null, formats: ["wheel"], format: "wheel", outcomes: [], today: null, history: [], terms: null };
const play = (kind: "no_prize" | "prize") => ({ id: "p", format: "wheel" as const, day: "2026-12-20", playedAt: "2026-12-20T10:00:00Z", outcome: { key: "k", label: "Badge boost", description: "d", kind } });

describe("festive surprise copy", () => {
  it("never speaks of prizes or winning in any locked state", () => {
    const states: RewardsView[] = [
      { ...base, available: true },
      ...(["closed", "not_eligible", "no_challenge_today"] as const).map((reason) => ({ ...base, reason })),
      { ...base, reason: "played_today", today: play("no_prize") },
    ];
    for (const s of states) {
      const c = entryCopy(s);
      expect(`${c.title} ${c.body} ${c.action ?? ""}`).not.toMatch(/prize|win|won/i);
    }
    expect(resultHeadline(play("no_prize"))).toBe("Badge boost");
  });

  it("only offers the button when a surprise is ready", () => {
    expect(entryCopy({ ...base, available: true }).action).toBe("Open it");
    expect(entryCopy({ ...base, reason: "played_today" }).action).toBeNull();
    expect(entryCopy({ ...base, reason: "no_challenge_today" }).body).toMatch(/challenge/);
  });

  it("names a prize only for a prize outcome", () => {
    expect(resultHeadline(play("prize"))).toMatch(/won/);
  });

  it("turns the wheel so the chosen slice lands under the pointer", () => {
    for (const n of [3, 5, 8]) {
      for (let i = 0; i < n; i++) {
        const rest = wheelTurn(i, n) % 360;
        // Where the slice's middle sits after turning, measured clockwise from the top.
        const at = (i * (360 / n) + 360 / n / 2 + rest) % 360;
        expect(at).toBeCloseTo(0, 6);
        expect(wheelTurn(i, n)).toBeGreaterThanOrEqual(360 * 5);
      }
    }
    expect(wheelTurn(-1, 4)).toBe(wheelTurn(0, 4));
  });

  it("describes a claim's status", () => {
    const c = { id: "c", status: "pending" as const, expiresAt: "", submitted: false, needsPhone: true, toAccountEmail: false, detailsDeleteAt: "" };
    expect(claimLine(c)).toMatch(/Waiting/);
    expect(claimLine({ ...c, submitted: true })).toMatch(/being checked/);
    expect(claimLine({ ...c, status: "fulfilled" })).toBe("Sent");
  });

  it("says what the claim form's consent covers, and who a gated prize is for", () => {
    expect(claimConsentExtra({ needsPhone: true, toAccountEmail: false })).toBe(" and this phone number");
    expect(claimConsentExtra({ needsPhone: false, toAccountEmail: true })).toBe(" and my account's email");
    expect(claimConsentExtra({ needsPhone: false, toAccountEmail: false })).toBe("");
    expect(activeGateLine(20)).toBe("Very active neighbours only: active on at least 20 of the last 30 days.");
  });

  it("fits wheel labels: long ones on two lines, upright on both halves", () => {
    expect(wheelLines("Badge boost")).toEqual(["Badge boost"]);
    expect(wheelLines("Tomorrow's challenge")).toEqual(["Tomorrow's", "challenge"]);
    expect(wheelLines("Hood Team shout-out")).toEqual(["Hood Team", "shout-out"]);
    const l = wheelLabels(["Badge boost", "Streak shield", "Bonus challenge", "Hood Team shout-out", "Tomorrow's challenge"]);
    expect(l[0]).toMatchObject({ anchor: "end", rotate: 36 - 90 });
    expect(l[4]).toMatchObject({ anchor: "start", rotate: 324 + 90 });
    expect(l[0]!.fontSize).toBeGreaterThanOrEqual(10);
  });
});
