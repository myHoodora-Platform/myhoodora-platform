import { distanceMeters } from "@/lib/geo";
import { API_BASE_URL } from "@/lib/api/config";
import type { AddressParts, GeocodeResult } from "./types";

/** One of our open Hoods, found by the name someone typed as their area. */
export interface OwnHood {
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

/** A street the geocoder found this far outside the Hood's edge is still taken as in it: its circle is a rough one. */
const EDGE_SLACK_M = 500;

/**
 * Our own Hood with the typed area's name, in the typed city, asked of the API before the geocoder's word is
 * taken: the geocoder may not know the place ("Masifa", Ogbomoso), or may know another of the same name.
 * Server-only (the API wants LOOKUP_OUTCOMES_KEY, and a Hood's centre isn't public). Null without the key,
 * when there's no such Hood, or when the API can't be reached: then the lookup goes on as it always did.
 */
export async function findOwnHood({ area, city }: Pick<AddressParts, "area" | "city">): Promise<OwnHood | null> {
  const key = process.env.LOOKUP_OUTCOMES_KEY?.trim();
  if (!key) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/internal/hood-by-name?${new URLSearchParams({ name: area, city })}`, {
      headers: { "x-lookup-key": key },
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) return null;
    const hood = ((await res.json()) as { hood?: Partial<OwnHood> | null } | null)?.hood;
    return hood && typeof hood.lat === "number" && typeof hood.lng === "number" && typeof hood.radiusMeters === "number" && typeof hood.name === "string"
      ? { name: hood.name, lat: hood.lat, lng: hood.lng, radiusMeters: hood.radiusMeters }
      : null;
  } catch {
    return null;
  }
}

/**
 * With our Hood known: the geocoder's street if it's inside that Hood, else the Hood's middle as an area
 * point, for them to place their home on the map. Never the geocoder's idea of the area, which may be elsewhere.
 */
export function withinOwnHood(hood: OwnHood, found: GeocodeResult | null): GeocodeResult {
  if (found?.precision === "street" && distanceMeters(found, hood) <= hood.radiusMeters + EDGE_SLACK_M) return found;
  return { lat: hood.lat, lng: hood.lng, precision: "area", basis: "area" };
}
