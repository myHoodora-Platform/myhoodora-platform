import { describe, expect, it } from "vitest";
import { addressProblem, HOME_GPS_MAX_M, joinAddress, pinFollowsAddress, pinNeedsPlacing, splitAddress, stepOneProblem } from "./address";

describe("onboarding address", () => {
  it("needs a street with a name, an area and a city", () => {
    const ok = { street: "12 Admiralty Way", area: "Lekki Phase 1", city: "Lagos" };
    expect(addressProblem(ok)).toBeNull();
    expect(addressProblem({ ...ok, street: "12" })).toMatch(/street name/);
    expect(addressProblem({ ...ok, area: " " })).toMatch(/area or estate/);
    expect(addressProblem({ ...ok, area: "12 admiralty way" })).toMatch(/not the street again/);
    expect(addressProblem({ ...ok, city: "" })).toMatch(/city/);
  });

  it("joins the parts for the account, and splits an older one-line address back out", () => {
    expect(joinAddress({ street: " 12 Admiralty Way", area: "Lekki Phase 1 ", city: "Lagos" })).toBe("12 Admiralty Way, Lekki Phase 1, Lagos");
    expect(splitAddress("12 Admiralty Way, Lekki Phase 1, Eti-Osa, Lagos")).toEqual({ street: "12 Admiralty Way", area: "Lekki Phase 1, Eti-Osa", city: "Lagos" });
    expect(splitAddress("Allen Avenue, Ikeja")).toEqual({ street: "Allen Avenue", area: "Ikeja", city: "" });
  });

  it("moves the pin with the address only when the pin came from the address", () => {
    expect(["gps", "pin", "street", "area", "saved", null].filter((s) => pinFollowsAddress(s as never))).toEqual(["street", "area", "saved"]);
  });
});

// Step 5: "Are you at home right now?" decides what step 1 asks for.
describe("step 1 by path", () => {
  const ADDRESS = { street: "12 Admiralty Way", area: "Lekki Phase 1", city: "Lagos" };
  const NO_ADDRESS = { street: "", area: "", city: "" };
  const check = (over: Partial<Parameters<typeof stepOneProblem>[0]>) => stepOneProblem({ name: "Ada Okafor", atHome: true, address: NO_ADDRESS, pinSource: "gps", ...over });

  it("always needs the name, within the API's bounds", () => {
    expect(check({ name: " " })).toBe("Please enter your name.");
    expect(check({ name: "A" })).toMatch(/at least 2/);
    expect(check({ name: "x".repeat(61) })).toMatch(/60 characters/);
  });

  it("asks which path before anything else", () => {
    expect(check({ atHome: null })).toBe("Tell us whether you're at home right now.");
  });

  it("at home: no address is needed, only the device's location", () => {
    expect(check({})).toBeNull();
    for (const pinSource of [null, "saved", "street", "area", "pin"] as const) {
      expect(check({ pinSource })).toBe("We need your location first. Try again, or type your address instead.");
    }
  });

  it("not at home: the address is required, whatever the pin", () => {
    expect(check({ atHome: false, address: NO_ADDRESS })).toMatch(/street name/);
    expect(check({ atHome: false, address: { ...ADDRESS, area: "" } })).toMatch(/area or estate/);
    expect(check({ atHome: false, address: ADDRESS, pinSource: null })).toBeNull();
  });
});

describe("pins that must be placed before a Hood is shown", () => {
  it("an area's middle, and a device location looser than the at-home limit", () => {
    expect(HOME_GPS_MAX_M).toBe(500);
    expect(pinNeedsPlacing("area", null)).toBe(true);
    expect(pinNeedsPlacing("gps", 501)).toBe(true);
    expect(pinNeedsPlacing("gps", 500)).toBe(false);
    expect(pinNeedsPlacing("gps", null)).toBe(false);
    for (const source of ["pin", "street", "saved", null] as const) expect(pinNeedsPlacing(source, 900)).toBe(false);
  });
});

