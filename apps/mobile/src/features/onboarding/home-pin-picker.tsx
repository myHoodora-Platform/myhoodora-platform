import type { AddressParts } from "@myhoodora/api-contract/lookups";
import { useState } from "react";
import { Modal } from "react-native";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { geocode, type Coords, type PositionProblem } from "@/core/location/location";
import { PinMap } from "@/shared/map/pin-map";
import { Button } from "@/shared/ui/button";
import { Text } from "@/shared/ui/text";

/** How close the map starts: the area's middle needs a street-level look, a city's (Step 4) a wider one. */
export const HOME_PIN_ZOOM = { area: 15, city: 12 } as const;

const LOCATE_PROBLEM: Record<PositionProblem, string> = {
  denied: "myHoodora isn't allowed to use your location. Search for your street or move the map instead.",
  off: "Location is off on this phone. Search for your street or move the map instead.",
  timeout: "Finding your location took too long. Search for your street or move the map instead.",
  unavailable: "We couldn't get your location just now. Search for your street or move the map instead.",
  approximate: "Your phone only shared a rough location. Move the map so the pin is on your home.",
};

/**
 * "Place your home on the map": when only the typed area was found, the neighbour moves the map so the
 * pin is on their home. What they confirm becomes a "pin" point, whose Hood is then previewed and
 * confirmed as for any other. Unlike the alert picker, moving the map looks nothing up (that would spend
 * geocoder quota on every drag); only a search does.
 */
export function HomePinPicker({ visible, start, zoom, address, onClose, onConfirm }: { visible: boolean; start: Coords; zoom: number; address: AddressParts; onClose: () => void; onConfirm: (point: Coords) => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {visible ? <Picker start={start} zoom={zoom} address={address} onClose={onClose} onConfirm={onConfirm} /> : null}
    </Modal>
  );
}

function Picker({ start, zoom, address, onClose, onConfirm }: { start: Coords; zoom: number; address: AddressParts; onClose: () => void; onConfirm: (point: Coords) => void }) {
  const user = useSignedInUser();
  const [point, setPoint] = useState(start);
  const [note, setNote] = useState<string | null>(null);
  const area = address.area.trim();

  const search = async (q: string): Promise<Coords | null> => {
    setNote(null);
    try {
      // In the area and city they typed: a street name alone is often in several places.
      const found = await geocode(user, { street: q, area: address.area, city: address.city });
      if (found.precision === "area") setNote(`We found ${area || "your area"}, not that street. Move the map so the pin is on your home.`);
      return found;
    } catch {
      setNote("We couldn't find that. Try a nearby street or landmark, or move the map to your home.");
      return null;
    }
  };

  return (
    <PinMap
      start={start}
      zoom={zoom}
      pinActive
      onClose={onClose}
      closeLabel="Close without placing your home"
      searchPlaceholder="Type your street or a landmark"
      searchLabel="Find your street or a landmark"
      hint="Or move the map so the pin is on your home."
      onSearch={search}
      onLocateStart={() => setNote(null)}
      onLocateFailed={(reason) => setNote(LOCATE_PROBLEM[reason])}
      onMoved={setPoint}
      card={
        <>
          <Text variant="label">Is the pin on your home?</Text>
          <Text variant="caption" tone="muted">
            {note ?? "Move the map until the pin's tip is on your home. Zoom in to check. Only your neighbourhood's name is shown to others."}
          </Text>
          <Button label="Use this spot" onPress={() => onConfirm(point)} />
        </>
      }
    />
  );
}
