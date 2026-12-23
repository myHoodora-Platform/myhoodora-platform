import { describe, expect, it } from "vitest";
import { analyticsHeader, setUsageChoice } from "./consent-flag";

describe("analytics header", () => {
  it("tells the API yes or no, and nothing when never asked", () => {
    // No browser storage here: never asked.
    expect(analyticsHeader()).toEqual({});
    setUsageChoice("granted");
    expect(analyticsHeader()).toEqual({ "X-Analytics": "yes" });
    setUsageChoice("denied");
    expect(analyticsHeader()).toEqual({ "X-Analytics": "no" });
    setUsageChoice(null);
    expect(analyticsHeader()).toEqual({});
  });
});
