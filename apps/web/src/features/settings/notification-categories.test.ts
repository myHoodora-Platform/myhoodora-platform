import { describe, expect, it } from "vitest";
import { DIGEST_AVAILABLE, NOTIFICATION_CATEGORIES } from "@myhoodora/api-contract/settings";

/**
 * Settings show only switches that change something. When the API starts sending another email, flip its
 * flag in the contract and update this test with it.
 */
describe("notification settings list only what's real", () => {
  it("offers email for urgent alerts, messages and events, locks urgent push on, and has the digest", () => {
    expect(NOTIFICATION_CATEGORIES.filter((c) => c.email).map((c) => c.id)).toEqual(["urgent_alerts", "messages", "events"]);
    expect(NOTIFICATION_CATEGORIES.filter((c) => c.pushLocked).map((c) => c.id)).toEqual(["urgent_alerts"]);
    expect(DIGEST_AVAILABLE).toBe(true);
  });

  it("lists For Sale & Free for its push only (one free-item nudge a day)", () => {
    const row = NOTIFICATION_CATEGORIES.find((c) => c.id === "for_sale");
    expect(row).toMatchObject({ label: "For Sale & Free", email: false });
  });

  it("lists While you were away for its push only", () => {
    expect(NOTIFICATION_CATEGORIES.find((c) => c.id === "away")).toMatchObject({ label: "While you were away", email: false });
  });
});
