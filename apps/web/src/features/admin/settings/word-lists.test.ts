import { describe, expect, it } from "vitest";
import { parseWordList, wordsVerdictLine } from "./platform-page";

describe("admin word lists", () => {
  it("takes words on new lines or separated by commas, emoji included", () => {
    expect(parseWordList(" olosho* , ode buruku\n\n😡,\n mugu ")).toEqual(["olosho*", "ode buruku", "😡", "mugu"]);
  });

  it("says what a sentence would meet, naming only the admins' own words", () => {
    expect(wordsVerdictLine({ verdict: "blocked", source: "admin", term: "olosho*", nudge: null })).toEqual({ tone: "bad", line: "Refused: matches your blocked word “olosho*”." });
    expect(wordsVerdictLine({ verdict: "blocked", source: "built_in", term: null, nudge: null }).line).toBe("Refused by the built-in list.");
    expect(wordsVerdictLine({ verdict: "blocked", source: "threat", term: null, nudge: null }).line).toMatch(/threat/);
    expect(wordsVerdictLine({ verdict: "nudge", source: null, term: null, nudge: { reasons: ["insult"], term: "ewu*" } })).toEqual({
      tone: "warn",
      line: "Allowed, with the Kindness Reminder first (name-calling: your nudge word “ewu*”).",
    });
    expect(wordsVerdictLine({ verdict: "fine", source: null, term: null, nudge: null })).toEqual({ tone: "ok", line: "Allowed, no reminder." });
  });
});
