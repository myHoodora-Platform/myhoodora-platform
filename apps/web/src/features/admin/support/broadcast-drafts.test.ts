import { describe, expect, it } from "vitest";
import type { CampaignAdmin } from "@myhoodora/api-contract/campaigns";
import { broadcastDrafts } from "./broadcast-drafts";

const campaign = { hoodmasTitle: "12 Days of Hoodmas", goalsTitle: "New Year, New Hood Goals", challengesEndAt: "2027-01-18T23:00:00.000Z" } as CampaignAdmin;

describe("broadcastDrafts", () => {
  it("fits a push, so nobody has to open it to read the end", () => {
    for (const d of broadcastDrafts(campaign)) {
      expect(d.title.length, d.key).toBeLessThanOrEqual(60);
      expect(d.body.length, d.key).toBeLessThanOrEqual(280);
    }
  });

  it("uses the campaign's own last day", () => {
    expect(broadcastDrafts(campaign).find((d) => d.key === "new-year")?.body).toContain("18 January");
  });
});
