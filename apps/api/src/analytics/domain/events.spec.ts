import { cleanTarget, consentOf } from "./events";

describe("cleanTarget: what a tap hit, without anything personal", () => {
  it("keeps short button words and the shape of a link", () => {
    expect(cleanTarget("post like")).toBe("post like");
    expect(cleanTarget("  Create   post ")).toBe("Create post");
    expect(cleanTarget("link (/for-sale/[id])")).toBe("link (/for-sale/[id])");
  });
  it("hides numbers, drops emails, web addresses and sentences", () => {
    expect(cleanTarget("Call 08031234567")).toBe("Call #");
    expect(cleanTarget("ada@example.com")).toBeUndefined();
    expect(cleanTarget("https://example.com/ada")).toBeUndefined();
    expect(cleanTarget("link https://example.com")).toBe("link (other site)");
    expect(cleanTarget("I left my keys by the gate this morning")).toBeUndefined();
  });
  it("ignores anything that isn't text, and cuts long names", () => {
    expect(cleanTarget(42)).toBeUndefined();
    expect(cleanTarget("")).toBeUndefined();
    expect(cleanTarget("a".repeat(100))).toHaveLength(60);
  });
});

describe("consentOf", () => {
  it("reads the X-Analytics header as yes, no or unset", () => {
    expect(consentOf("yes")).toBe("yes");
    expect(consentOf("no")).toBe("no");
    expect(consentOf(undefined)).toBe("unset");
    expect(consentOf("maybe")).toBe("unset");
  });
});
