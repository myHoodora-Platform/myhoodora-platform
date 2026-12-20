import { describe, expect, it } from "vitest";
import { siteFromEntry } from "@/features/admin/settings/platform-page";

describe("blocked sites in the admin page", () => {
  it("keeps the bare site from whatever is pasted, as the API does", () => {
    expect(siteFromEntry("https://www.Scam.ng/win?x=1")).toBe("scam.ng");
    expect(siteFromEntry("*.scam.ng")).toBe("scam.ng");
    expect(siteFromEntry("bit.ly")).toBe("bit.ly");
    expect(siteFromEntry("not a site")).toBeNull();
  });
});
