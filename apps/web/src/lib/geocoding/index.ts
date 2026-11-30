import { MapsCoGeocodingProvider } from "./providers/maps-co";

export type { AddressParts, GeocodeOptions, GeocodeResult, GeocodingProvider, ReverseGeocodeResult } from "./types";

// Swap this line to change the active geocoding provider.
export const geocodingProvider = new MapsCoGeocodingProvider();
