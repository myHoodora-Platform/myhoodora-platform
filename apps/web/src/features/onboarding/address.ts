// The address rules are shared with the mobile app (packages/api-contract); the pin rules are this page's own.
import { addressProblem, gpsTooLoose, type AddressParts } from "@myhoodora/api-contract/lookups";

export { EMPTY_ADDRESS, HOME_GPS_MAX_M, addressProblem, gpsTooLoose, joinAddress, splitAddress, type AddressParts } from "@myhoodora/api-contract/lookups";

/** Where the pin came from. GPS and a pin placed on the map are trusted; a typed address is only as good as its match. */
export type PinSource =
  /** The device's location. */
  | "gps"
  /** The neighbour put it there on the map. */
  | "pin"
  /** The typed street, found in the typed area. */
  | "street"
  /** Only the typed area was found: the pin is in its middle until the neighbour moves it. */
  | "area"
  /** From an earlier attempt, saved on the account. */
  | "saved";

/** Editing the address moves the pin only when the pin came from the address. */
export const pinFollowsAddress = (source: PinSource | null) => source === "street" || source === "area" || source === "saved";

/** The API's OnboardingDto.displayName bounds. */
export const NAME_MIN = 2;
export const NAME_MAX = 60;

/** "Are you at home right now?": yes, no, or not answered yet. */
export type AtHome = boolean | null;

/**
 * What stops step 1, by the path chosen (Step 5 of the verification brief): the name always; then, at
 * home, a location from the device (no address is asked for); not at home, the typed address. Keyed on
 * the path, not on where the pin came from.
 */
export function stepOneProblem({ name, atHome, address, pinSource }: { name: string; atHome: AtHome; address: AddressParts; pinSource: PinSource | null }): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Please enter your name.";
  if (trimmed.length < NAME_MIN) return `Your name needs at least ${NAME_MIN} characters.`;
  if (trimmed.length > NAME_MAX) return `Please keep your name to ${NAME_MAX} characters or fewer.`;
  if (atHome === null) return "Tell us whether you're at home right now.";
  if (atHome) return pinSource === "gps" ? null : "We need your location first. Try again, or type your address instead.";
  return addressProblem(address);
}

/**
 * A pin that can't decide a Hood until it's moved onto the home: only an area's (or a city's) middle, or a
 * device location looser than HOME_GPS_MAX_M. Moving it makes it a "pin".
 */
export const pinNeedsPlacing = (source: PinSource | null, accuracyM: number | null) => source === "area" || (source === "gps" && gpsTooLoose(accuracyM));
