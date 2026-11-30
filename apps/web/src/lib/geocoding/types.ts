import type { AddressParts, GeocodeResult, ReverseGeocodeResult } from "@myhoodora/api-contract/lookups";

// The result shapes are shared with the mobile app, which calls the same routes.
export type { AddressParts, GeocodeResult, ReverseGeocodeResult };

export interface GeocodingProvider {
  /**
   * Resolves an address to coordinates, or null if neither the street nor the area can be found. With
   * `cityFallback`, that last case gives the city's middle instead (`precision: "area"`, `basis: "city"`).
   */
  geocode(address: AddressParts, options?: GeocodeOptions): Promise<GeocodeResult | null>;
  /** Resolves coordinates to an address, or null if no match is found. */
  reverseGeocode(lat: number, lng: number): Promise<ReverseGeocodeResult | null>;
  /** A place in Nigeria by its name (a city, for a new Hood's starting point), or null if it can't be found. */
  locatePlace(name: string): Promise<{ lat: number; lng: number } | null>;
}

export interface GeocodeOptions {
  /**
   * The typed city is one we're live in: when nothing else is found, start the pin in its middle. `city`
   * is the live list's spelling of it, `state` its state when known.
   */
  cityFallback?: { city: string; state: string | null };
}
