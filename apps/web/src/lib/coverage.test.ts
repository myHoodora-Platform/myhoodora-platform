import { describe, expect, it } from "vitest";
import { coverageCities, type CoverageResponse } from "@myhoodora/api-contract/coverage";
import { areaPreview, citiesByState, CITY_NOT_LISTED, cityNames, coverageStates, joinNames, listedCity, NO_STATE } from "./coverage";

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

// The City/LGA list, grouped so people find their city under their state.
describe("citiesByState", () => {
  const city = (name: string, state: string | null) => ({ city: name, state, areas: [] });

  it("groups by state, states A to Z, each state's cities A to Z", () => {
    expect(citiesByState([city("Ibadan", "Oyo"), city("Lagos", "Lagos"), city("Ikorodu", "Lagos"), city("Abuja", "FCT"), city("Epe", "Lagos"), city("Ogbomoso", "Oyo")])).toEqual([
      { state: "FCT", cities: ["Abuja"] },
      { state: "Lagos", cities: ["Epe", "Ikorodu", "Lagos"] },
      { state: "Oyo", cities: ["Ibadan", "Ogbomoso"] },
    ]);
  });

  it("ignores case when sorting, and lists a city once per state", () => {
    expect(citiesByState([city("ikeja", "Lagos"), city("Badagry", "Lagos"), city("Ikeja ", "Lagos")])).toEqual([{ state: "Lagos", cities: ["Badagry", "ikeja"] }]);
  });

  it("a city name in two states appears under each", () => {
    expect(citiesByState([city("Surulere", "Oyo"), city("Surulere", "Lagos")]).map((g) => g.state)).toEqual(["Lagos", "Oyo"]);
  });

  it("cities with no state come last, under Other", () => {
    expect(citiesByState([city("Somewhere", null), city("Zaria", "Kaduna"), city("Elsewhere", " ")])).toEqual([
      { state: "Kaduna", cities: ["Zaria"] },
      { state: NO_STATE, cities: ["Elsewhere", "Somewhere"] },
    ]);
  });
});

