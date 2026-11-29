import { describe, expect, it } from "vitest";
import { coverageCities, type CoverageResponse } from "@myhoodora/api-contract/coverage";
import { areaPreview, CITY_NOT_LISTED, cityNames, coverageStates, joinNames, listedCity } from "./coverage";

const live: CoverageResponse = {
  total: 6,
  states: [
    { state: "Lagos", hoods: 3, cities: [{ city: "Lagos", areas: ["Ikeja", "Yaba", "Ajah"] }] },
    { state: "Ogun", hoods: 3, cities: [{ city: "Abeokuta", areas: ["Ake", "Lafenwa"] }, { city: "Obafemi Owode", areas: ["Mowe"] }] },
  ],
};

describe("coverage", () => {
  it("lists cities with the most Hoods first, each keeping its state", () => {
    expect(coverageCities(live).map((c) => `${c.city}/${c.state}`)).toEqual(["Lagos/Lagos", "Abeokuta/Ogun", "Obafemi Owode/Ogun"]);
  });

  it("names the states once each, most Hoods first, in a sentence", () => {
    expect(joinNames(coverageStates(coverageCities(live)))).toBe("Lagos and Ogun");
    expect(joinNames(["Lagos", "Oyo", "Ogun"])).toBe("Lagos, Oyo and Ogun");
    expect(joinNames(["Lagos"])).toBe("Lagos");
  });

  it("keeps a long city's list short", () => {
    expect(areaPreview(["A", "B", "C"], 2)).toBe("A · B and 1 more");
    expect(areaPreview(["A", "B"], 2)).toBe("A · B");
  });
});

// The City/LGA field on both sign-up forms (onboarding Step 2 of the verification brief).
describe("City/LGA options", () => {
  const cities = [
    { city: "Lagos", state: "Lagos", areas: ["Ikeja", "Yaba"] },
    { city: "Ibadan", state: "Oyo", areas: ["Bodija"] },
    // The same name as a city in another state is listed once.
    { city: "lagos ", state: "Other", areas: ["Somewhere"] },
    { city: "Ikorodu", state: "Lagos", areas: ["Ikorodu"] },
  ];

  it("lists each city once, in the coverage order", () => {
    expect(cityNames(cities)).toEqual(["Lagos", "Ibadan", "Ikorodu"]);
  });

  it("matches a typed or prefilled city to its listed spelling, ignoring case and spaces", () => {
    const names = cityNames(cities);
    expect(listedCity(names, "lagos")).toBe("Lagos");
    expect(listedCity(names, "  IBADAN ")).toBe("Ibadan");
  });

  it("a city we're not live in, or none, matches nothing (the form shows it as not listed)", () => {
    const names = cityNames(cities);
    expect(listedCity(names, "Abeokuta")).toBeUndefined();
    expect(listedCity(names, "")).toBeUndefined();
    expect(listedCity(names, "   ")).toBeUndefined();
  });

  it("names the escape option the same on both platforms", () => {
    expect(CITY_NOT_LISTED).toBe("My city isn't listed");
  });
});
