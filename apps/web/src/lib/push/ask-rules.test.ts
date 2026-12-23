import { describe, expect, it } from "vitest";
import { afterAsking, ASK_AGAIN_AFTER_MS, ASK_WORDS, isWelcomeBack, MAX_ASKS, NO_ASKS, shouldAsk, WELCOME_BACK_AFTER_MS } from "@myhoodora/api-contract/push";

const NOW = Date.UTC(2026, 11, 23, 12);

describe("asking for notifications at a good moment (contract §60)", () => {
  it("asks someone never asked, but never once they've answered the browser", () => {
    expect(shouldAsk("undetermined", NO_ASKS, NOW)).toBe(true);
    expect(shouldAsk("granted", NO_ASKS, NOW)).toBe(false);
    expect(shouldAsk("denied", NO_ASKS, NOW)).toBe(false);
    expect(shouldAsk("unsupported", NO_ASKS, NOW)).toBe(false);
  });

  it("after Not now, waits a week, and stops after three asks", () => {
    let state = afterAsking(NO_ASKS, NOW);
    expect(shouldAsk("undetermined", state, NOW + ASK_AGAIN_AFTER_MS - 1)).toBe(false);
    expect(shouldAsk("undetermined", state, NOW + ASK_AGAIN_AFTER_MS)).toBe(true);
    for (let i = 1; i < MAX_ASKS; i++) state = afterAsking(state, NOW + i * ASK_AGAIN_AFTER_MS);
    expect(state.asks).toBe(MAX_ASKS);
    expect(shouldAsk("undetermined", state, NOW + 52 * ASK_AGAIN_AFTER_MS)).toBe(false);
  });

  it("has words for every moment", () => {
    for (const m of ["post", "comment", "message", "rsvp", "group"] as const) expect(ASK_WORDS[m].title.length).toBeGreaterThan(0);
  });
});

describe("welcome back", () => {
  it("only after three days away, and not on a first visit", () => {
    expect(isWelcomeBack(null, NOW)).toBe(false);
    expect(isWelcomeBack(NOW - WELCOME_BACK_AFTER_MS + 1, NOW)).toBe(false);
    expect(isWelcomeBack(NOW - WELCOME_BACK_AFTER_MS, NOW)).toBe(true);
  });
});
