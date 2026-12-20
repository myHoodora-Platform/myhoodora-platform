import { after, NextRequest, NextResponse } from "next/server";
import { guardLookup } from "@/lib/auth/lookup-guard";
import { CITY_FALLBACK_PARAM } from "@myhoodora/api-contract/lookups";
import { getCoverage } from "@/lib/api/coverage";
import { API_BASE_URL } from "@/lib/api/config";
import { geocodingProvider, type AddressParts, type GeocodeOptions } from "@/lib/geocoding";
import { findOwnHood, withinOwnHood } from "@/lib/geocoding/own-hood";

/** Per part. The API keeps the whole address to 200 characters. */
const PART_MAX = 100;

/**
 * What the geocoder made of an address (contract §47): the street, only the area, only the city's middle
 * (§48), nothing, or a failure.
 */
type GeocodeOutcome = "street" | "area" | "city" | "not_found" | "timeout" | "error";

/** The city-middle fallback (§48): off unless the server's GEOCODE_CITY_FALLBACK is exactly "on". */
const cityFallbackOn = () => process.env.GEOCODE_CITY_FALLBACK === "on";

/**
 * When onboarding asks for it (`fallback=city`) and the flag is on: the typed city as the live list spells
 * it, if we're live there, with its state for the lookup. Not live there, or not asked: no fallback, and not-found stays 404.
 */
async function cityFallback(params: URLSearchParams, city: string): Promise<GeocodeOptions["cityFallback"]> {
  if (!cityFallbackOn() || params.get("fallback") !== CITY_FALLBACK_PARAM.fallback) return undefined;
  const key = city.trim().toLowerCase();
  const live = (await getCoverage(3600)).cities.find((c) => c.city.trim().toLowerCase() === key);
  return live ? { city: live.city, state: live.state } : undefined;
}

/**
 * One structured line per lookup, so we can see where addresses aren't found, and the same counted by
 * the API for the Verification page (§49), since the host keeps logs only briefly. City and area only:
 * the street and house number are personal data and are never logged or sent.
 */
function logOutcome(outcome: GeocodeOutcome, { city, area }: Pick<AddressParts, "city" | "area">) {
  console.info(JSON.stringify({ event: "geocode_outcome", outcome, city, area }));
  const key = process.env.LOOKUP_OUTCOMES_KEY?.trim();
  if (!key) return;
  // After the answer has gone: counting never slows a lookup down, and a lost count doesn't matter.
  after(() =>
    fetch(`${API_BASE_URL}/internal/lookup-outcomes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-lookup-key": key },
      body: JSON.stringify({ outcome, city, area }),
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    }).then(
      () => undefined,
      () => undefined,
    ),
  );
}

/**
 * Signed-in visitors only (onboarding): each call can cost several requests of the geocoder's quota.
 * `?street&area&city`, all required: without the area, a street is too easily matched to one of the
 * same name elsewhere. `{ lat, lng, precision, basis }`; precision "area" means the street wasn't found
 * there. With `fallback=city` (onboarding) and the flag on, an address whose street and area are both
 * unknown, in a city we're live in, gets the city's middle (`basis: "city"`) instead of 404.
 * An area that is one of our own Hoods' names, in that city, is never "not found": the street if the
 * geocoder finds it inside the Hood, else the Hood's middle (`precision: "area"`), whatever the geocoder says.
 */
export async function GET(request: NextRequest) {
  const refused = await guardLookup(request, "geocode");
  if (refused) return refused;

  const params = request.nextUrl.searchParams;
  const parts: AddressParts = { street: params.get("street")?.trim() ?? "", area: params.get("area")?.trim() ?? "", city: params.get("city")?.trim() ?? "" };
  if (!parts.street || !parts.area || !parts.city) {
    return NextResponse.json({ error: "Street, area and city are all needed" }, { status: 400 });
  }
  if (Object.values(parts).some((p) => p.length > PART_MAX)) {
    return NextResponse.json({ error: "Address is too long" }, { status: 400 });
  }

  const own = await findOwnHood(parts);
  try {
    const found = await geocodingProvider.geocode(parts, { cityFallback: own ? undefined : await cityFallback(params, parts.city) }).catch((err: unknown) => {
      // Our Hood is answer enough when the geocoder fails.
      if (own) return null;
      throw err;
    });
    const result = own ? withinOwnHood(own, found) : found;
    if (!result) {
      logOutcome("not_found", parts);
      return NextResponse.json({ error: "Address not found" }, { status: 404 });
    }
    logOutcome(result.basis === "city" ? "city" : result.precision, parts);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      logOutcome("timeout", parts);
      return NextResponse.json({ error: "Address lookup timed out" }, { status: 504 });
    }
    logOutcome("error", parts);
    console.error("Geocoding request failed:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
