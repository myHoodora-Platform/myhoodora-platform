/**
 * Where myHoodora is live. The source of truth is the live Hoods: `GET /neighborhoods/coverage` (public)
 * lists every open Hood by state and city, leaving out the store reviewers' demo Hoods. The web and the
 * app show that, and fall back to the short list below only when the API can't be reached.
 */

/** `GET /neighborhoods/coverage`: most Hoods first, each state's cities likewise, each city's Hoods by name. */
export interface CoverageResponse {
  total: number;
  states: { state: string | null; hoods: number; cities: { city: string; areas: string[] }[] }[];
}

/** One city and its Hoods, the shape the sign-up screens list. */
export interface CoverageCity {
  city: string;
  state: string | null;
  areas: readonly string[];
}

/**
 * Fallback only, for when the API can't be reached: a few well-known areas per city, not every Hood.
 * Use the live list (`coverageCities`) wherever it's available.
 */
export const COVERAGE = [
  {
    city: "Lagos",
    state: "Lagos",
    areas: ["Ikeja", "Victoria Island", "Ikoyi", "Lekki Phase 1", "Ajah", "Yaba", "Surulere", "Gbagada", "Magodo", "Apapa", "Festac Town", "Ikorodu"],
  },
  {
    city: "Ibadan",
    state: "Oyo",
    areas: ["Bodija", "Dugbe", "Mokola", "Agodi", "Jericho", "Challenge", "Iwo Road", "Eleyele", "Apata", "Ring Road"],
  },
] as const;

/** The number of areas in the fallback list: not how many Hoods are live (that's `CoverageResponse.total`). */
export const COVERAGE_COUNT = COVERAGE.reduce((n, c) => n + c.areas.length, 0);

/** The live answer as a list of cities, most Hoods first. */
export function coverageCities(res: CoverageResponse): CoverageCity[] {
  return res.states
    .flatMap((s) => s.cities.map((c) => ({ city: c.city, state: s.state, areas: c.areas })))
    .sort((a, b) => b.areas.length - a.areas.length || a.city.localeCompare(b.city));
}

/** The states in a list of cities, most Hoods first, each once. */
export function coverageStates(cities: readonly CoverageCity[]): string[] {
  const count = new Map<string, number>();
  for (const c of cities) if (c.state) count.set(c.state, (count.get(c.state) ?? 0) + c.areas.length);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s);
}

/** "Ikeja · Yaba · Surulere and 12 more": a city's first few Hoods, for a list that stays short. */
export function areaPreview(areas: readonly string[], max = 8): string {
  if (areas.length <= max) return areas.join(" · ");
  return `${areas.slice(0, max).join(" · ")} and ${areas.length - max} more`;
}

/** "Lagos, Oyo and Ogun". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The sign-up forms' last City/LGA option: it reveals a text box for a city we're not live in yet. The
 * typed value still goes into `address.city`.
 */
export const CITY_NOT_LISTED = "My city isn't listed";

/** The cities' names, each once (a name can be a city in two states), in the list's order. */
export function cityNames(cities: readonly CoverageCity[]): string[] {
  const seen = new Set<string>();
  return cities.map((c) => c.city).filter((name) => {
    const key = name.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The heading for cities whose Hoods have no state set yet. Listed last. */
export const NO_STATE = "Other";

/**
 * The City/LGA list as people pick from it: grouped by state, states A to Z, each state's cities A to Z
 * (each once). Cities whose state isn't known come last, under NO_STATE.
 */
export function citiesByState(cities: readonly CoverageCity[]): { state: string; cities: string[] }[] {
  const byState = new Map<string, Map<string, string>>();
  for (const c of cities) {
    const state = c.state?.trim() || NO_STATE;
    const names = byState.get(state) ?? new Map<string, string>();
    const key = c.city.trim().toLowerCase();
    if (!names.has(key)) names.set(key, c.city.trim());
    byState.set(state, names);
  }
  const az = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
  return [...byState.entries()]
    .sort(([a], [b]) => (a === NO_STATE ? 1 : b === NO_STATE ? -1 : az(a, b)))
    .map(([state, names]) => ({ state, cities: [...names.values()].sort(az) }));
}

/**
 * The listed name a city matches, ignoring case and spaces at the ends, or undefined. A prefilled city
 * (a draft, a saved profile, a GPS lookup) that isn't listed shows as "My city isn't listed", text kept.
 */
export function listedCity(names: readonly string[], city: string): string | undefined {
  const key = city.trim().toLowerCase();
  return key ? names.find((name) => name.trim().toLowerCase() === key) : undefined;
}
