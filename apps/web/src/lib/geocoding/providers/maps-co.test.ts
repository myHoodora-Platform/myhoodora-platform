import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cityQuery, MapsCoGeocodingProvider, partsOf, streetOnly, withoutHouseNumber } from "./maps-co";

// Ikeja's middle, an Allen Avenue in Ikeja (900 m away), and an Allen Avenue across Lagos (about 25 km).
const IKEJA = { lat: "6.6018", lon: "3.3515" };
const ALLEN_IKEJA = { lat: "6.6010", lon: "3.3597" };
const ALLEN_ELSEWHERE = { lat: "6.4300", lon: "3.5200" };

/** Answers each search by its exact query; anything else finds nothing. */
function geocoder(answers: Record<string, { lat: string; lon: string }[]>) {
  const fetchMock = vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    return Response.json(answers[url.searchParams.get("q") ?? ""] ?? []);
  });
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.map(([u]) => new URL(String(u)).searchParams.get("q"));
}

const geocode = (street: string, area = "Ikeja", city = "Lagos") => new MapsCoGeocodingProvider().geocode({ street, area, city });

beforeEach(() => {
  process.env.GEOCODE_MAPS_CO_API_KEY = "test-key";
});
afterEach(() => vi.unstubAllGlobals());

describe("geocode", () => {
  it("takes the street in the area given, not one of the same name elsewhere", async () => {
    // The full address finds nothing (Nominatim's strict chain); the street alone finds both Allen Avenues.
    geocoder({ "Ikeja, Lagos": [IKEJA], "Allen Avenue, Lagos": [ALLEN_ELSEWHERE, ALLEN_IKEJA] });
    expect(await geocode("Allen Avenue")).toEqual({ lat: 6.601, lng: 3.3597, precision: "street", basis: "street" });
  });

  it("when the street is only found elsewhere, gives the middle of the area and says so", async () => {
    geocoder({ "Ikeja, Lagos": [IKEJA], "Allen Avenue, Lagos": [ALLEN_ELSEWHERE] });
    expect(await geocode("Allen Avenue")).toEqual({ lat: 6.6018, lng: 3.3515, precision: "area", basis: "area" });
  });

  it("drops a house number the map data doesn't have", async () => {
    const queries = geocoder({ "Ikeja, Lagos": [IKEJA], "Allen Avenue, Ikeja, Lagos": [ALLEN_IKEJA] });
    expect(await geocode("12 Allen Avenue")).toMatchObject({ precision: "street" });
    expect(queries()).toEqual(["12 Allen Avenue, Ikeja, Lagos", "Ikeja, Lagos", "Allen Avenue, Ikeja, Lagos"]);
  });

  it("stops at the first street match near the area", async () => {
    const queries = geocoder({ "Allen Avenue, Ikeja, Lagos": [ALLEN_IKEJA], "Ikeja, Lagos": [IKEJA] });
    await geocode("Allen Avenue");
    expect(queries()).toEqual(["Allen Avenue, Ikeja, Lagos", "Ikeja, Lagos"]);
  });

  it("the whole address typed into the street field: looks up the street once, in the area given", async () => {
    const queries = geocoder({ "Ikeja, Lagos": [IKEJA], "Allen Avenue, Ikeja, Lagos": [ALLEN_IKEJA] });
    expect(await geocode("12 Allen Avenue, Ikeja, Lagos")).toEqual({ lat: 6.601, lng: 3.3597, precision: "street", basis: "street" });
    // Without the guard the first query was "12 Allen Avenue, Ikeja, Lagos, Ikeja, Lagos", which finds nothing.
    expect(queries()).toEqual(["12 Allen Avenue, Ikeja, Lagos", "Ikeja, Lagos", "Allen Avenue, Ikeja, Lagos"]);
  });

  it("finds nothing rather than guess when neither the address nor the area is known", async () => {
    geocoder({ "Allen Avenue, Lagos": [ALLEN_IKEJA] });
    expect(await geocode("Allen Avenue", "Nowhere Estate")).toBeNull();
  });
});

// Step 4 (§48): when neither the street nor the area is found, the middle of a city we're live in.
describe("geocode: city-middle fallback", () => {
  const LAGOS = { lat: "6.5244", lon: "3.3792" };
  const fallback = (street: string, area: string, state: string | null = "Lagos") =>
    new MapsCoGeocodingProvider().geocode({ street, area, city: "lagos" }, { cityFallback: { city: "Lagos", state } });

  it("starts the pin in the city's middle (as the live list spells it), still an area point: installed builds ask to move it", async () => {
    const queries = geocoder({ "Lagos, Lagos State": [LAGOS] });
    expect(await fallback("12 Allen Avenue", "Nowhere Estate")).toEqual({ lat: 6.5244, lng: 3.3792, precision: "area", basis: "city" });
    expect(queries().at(-1)).toBe("Lagos, Lagos State");
  });

  it("without a state, looks up the city alone", async () => {
    const queries = geocoder({ Lagos: [LAGOS] });
    expect(await fallback("12 Allen Avenue", "Nowhere Estate", null)).toMatchObject({ basis: "city" });
    expect(queries().at(-1)).toBe("Lagos");
  });

  it("finds nothing when even the city can't be found", async () => {
    geocoder({});
    expect(await fallback("12 Allen Avenue", "Nowhere Estate")).toBeNull();
  });

  it("only when nothing else was found: a street found without its area is still the street", async () => {
    geocoder({ "12 Allen Avenue, Nowhere Estate, lagos": [ALLEN_IKEJA], "Lagos, Lagos State": [LAGOS] });
    expect(await fallback("12 Allen Avenue", "Nowhere Estate")).toMatchObject({ precision: "street", basis: "street" });
  });

  it("without the fallback (flag off, city not live, or not asked), finds nothing as before, and looks up no city", async () => {
    const queries = geocoder({ "Lagos, Lagos State": [LAGOS], Lagos: [LAGOS] });
    expect(await geocode("12 Allen Avenue", "Nowhere Estate")).toBeNull();
    expect(queries()).not.toContain("Lagos, Lagos State");
    expect(queries()).not.toContain("Lagos");
  });

  it.each([
    ["Ikeja", "Lagos", "Ikeja, Lagos State"],
    ["Ibadan", "Oyo State", "Ibadan, Oyo State"],
    ["Abuja", "Federal Capital Territory", "Abuja, Federal Capital Territory"],
    ["Lagos", null, "Lagos"],
    ["Lagos", " ", "Lagos"],
  ])("cityQuery(%s, %s) → %s", (city, state, query) => expect(cityQuery(city, state)).toBe(query));
});

describe("streetOnly: the street field without the area or city typed after it", () => {
  const parts = (street: string, area = "Ikeja", city = "Lagos") => streetOnly({ street, area, city });

  it.each([
    ["12 Allen Avenue, Ikeja, Lagos", "12 Allen Avenue"],
    ["12 Allen Avenue, Ikeja", "12 Allen Avenue"],
    ["12 Allen Avenue, Lagos", "12 Allen Avenue"],
    ["12 Allen Avenue, Lagos, Ikeja", "12 Allen Avenue"],
    ["12 Allen Avenue, IKEJA, lagos.", "12 Allen Avenue"],
    ["12 Allen Avenue, Ikeja, Lagos State", "12 Allen Avenue"],
    ["12 Allen Avenue, Ikeja, Lagos,", "12 Allen Avenue"],
  ])("%s → %s", (typed, street) => expect(parts(typed)).toBe(street));

  it.each([
    // Nothing to remove: the street comes back exactly as typed.
    ["12 Allen Avenue"],
    ["Block 4, Flat 2, Allen Avenue"],
    // Only whole parts after a comma: a street named after the area or city stays.
    ["12 Ikeja Road"],
    ["5 Lagos Street, Ikeja Road"],
  ])("%s is left alone", (typed) => expect(parts(typed)).toBe(typed));

  it("never empties the field: a street that is only the area or city stays as typed", () => {
    expect(parts("Ikeja")).toBe("Ikeja");
    expect(parts("Ikeja, Lagos")).toBe("Ikeja");
  });
});

describe("address parts", () => {
  it("reads a reverse-geocoded place into onboarding's fields", () => {
    expect(partsOf({ house_number: "12", road: "Admiralty Way", suburb: "Lekki Phase 1", county: "Eti-Osa", state: "Lagos State" })).toEqual({
      street: "12 Admiralty Way",
      area: "Lekki Phase 1",
      city: "Lagos",
    });
    expect(partsOf({ road: "Awolowo Avenue", neighbourhood: "Old Bodija", city: "Ibadan" })).toEqual({ street: "Awolowo Avenue", area: "Old Bodija", city: "Ibadan" });
  });

  it("strips a leading house number, and keeps a street that is only a number", () => {
    expect(withoutHouseNumber("12 Admiralty Way")).toBe("Admiralty Way");
    expect(withoutHouseNumber("No. 4b, Allen Avenue")).toBe("Allen Avenue");
    expect(withoutHouseNumber("Allen Avenue")).toBe("Allen Avenue");
    expect(withoutHouseNumber("21")).toBe("21");
  });
});
