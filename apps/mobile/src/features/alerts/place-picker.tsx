import type { AlertPlace } from "@myhoodora/api-contract/types";
import { GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import { MapPin } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, StyleSheet, TextInput, View } from "react-native";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { geocode, reverseGeocode, type Coords } from "@/core/location/location";
import { PinMap } from "@/shared/map/pin-map";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { Button } from "@/shared/ui/button";
import { Text } from "@/shared/ui/text";
import { cleanLabel, LOCATE_PROBLEM, PLACE_LABEL_MAX, placeLabel, withinReach } from "./alert-place";
import { circle } from "./hood-map";

export interface HoodArea {
  name: string;
  city?: string;
  /** [lng, lat] */
  centre: [number, number];
  radiusMeters: number;
}

/**
 * "Where is it?" for an alert, two ways (not everyone can drop a pin): type the street or area and we
 * find it on the map, or move the map under the pin (or use your location). Either way the map shows
 * the spot, with its name to check or change, before it's used.
 */
export function PlacePicker({ visible, hood, initial, onClose, onConfirm }: { visible: boolean; hood: HoodArea; initial: AlertPlace | null; onClose: () => void; onConfirm: (place: AlertPlace) => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {visible ? <Picker hood={hood} initial={initial} onClose={onClose} onConfirm={onConfirm} /> : null}
    </Modal>
  );
}

function Picker({ hood, initial, onClose, onConfirm }: { hood: HoodArea; initial: AlertPlace | null; onClose: () => void; onConfirm: (place: AlertPlace) => void }) {
  const t = useTheme();
  const user = useSignedInUser();
  const start = initial ? { lat: initial.lat, lng: initial.lng } : { lat: hood.centre[1], lng: hood.centre[0] };
  const [point, setPoint] = useState(start);
  const [label, setLabel] = useState(initial?.label ?? "");
  // Once they've written the name themselves, moving the map no longer replaces it.
  const typedName = useRef(!!initial?.label);
  const [note, setNote] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const lookup = useRef(0);
  const area = useMemo(() => circle(hood.centre[0], hood.centre[1], hood.radiusMeters), [hood]);
  const centre = { lat: hood.centre[1], lng: hood.centre[0] };
  const ok = withinReach(centre, hood.radiusMeters, point);

  // The map settled somewhere new: suggest that place's name (unless they wrote their own).
  const settled = ({ lat, lng }: Coords) => {
    setPoint({ lat, lng });
    if (typedName.current) return;
    const ticket = ++lookup.current;
    setNaming(true);
    void reverseGeocode(user, { lat, lng })
      .then((found) => ticket === lookup.current && setLabel(placeLabel(found)))
      .catch(() => undefined)
      .finally(() => ticket === lookup.current && setNaming(false));
  };

  const search = async (q: string): Promise<Coords | null> => {
    setNote(null);
    try {
      // Looked for in the neighbourhood first, the way people say it ("Allen Avenue roundabout").
      const found = await geocode(user, { street: q, area: hood.name, city: hood.city ?? "" });
      typedName.current = true;
      setLabel(cleanLabel(q));
      if (found.precision === "area") setNote(`We found ${hood.name}, not that exact spot. Move the map so the pin is on it.`);
      return found;
    } catch {
      setNote("We couldn't find that. Try a nearby street or landmark, or move the map to the spot.");
      return null;
    }
  };

  useEffect(() => {
    // The first suggestion, for a pin that hasn't moved yet.
    if (initial) return;
    let alive = true;
    void reverseGeocode(user, start)
      .then((found) => alive && !typedName.current && setLabel(placeLabel(found)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <PinMap
      start={start}
      zoom={initial ? 16 : 14.5}
      pinActive={ok}
      onClose={onClose}
      closeLabel="Close without choosing a place"
      searchPlaceholder="Type a street, landmark or area"
      searchLabel="Find a street, landmark or area"
      hint="Or move the map so the pin is on the spot."
      onSearch={search}
      onLocateStart={() => setNote(null)}
      onLocateFailed={(reason) => setNote(LOCATE_PROBLEM[reason])}
      onMoved={settled}
      card={
        <>
          <Text variant="label">Where is it happening?</Text>
          {note ? (
            <Text variant="caption" tone="muted">
              {note}
            </Text>
          ) : null}
          <View style={[styles.nameBox, { borderColor: t.colors.border }]}>
            <MapPin size={18} color={t.colors.mutedForeground} />
            <TextInput
              value={label}
              onChangeText={(v) => {
                typedName.current = true;
                setLabel(v);
              }}
              maxLength={PLACE_LABEL_MAX}
              placeholder={naming ? "Finding the name…" : "Name the place, e.g. Allen Avenue roundabout"}
              placeholderTextColor={t.colors.mutedForeground}
              accessibilityLabel="The place's name"
              style={[styles.nameInput, { color: t.colors.foreground, fontFamily: t.fonts.regular }]}
            />
          </View>
          {ok ? null : (
            <Text variant="caption" tone="destructive">
              That&apos;s too far from {hood.name}. Alerts are for what&apos;s happening nearby.
            </Text>
          )}
          <Button label="Use this place" disabled={!ok} onPress={() => onConfirm({ lat: point.lat, lng: point.lng, ...(cleanLabel(label) && { label: cleanLabel(label) }) })} />
        </>
      }
    >
      <GeoJSONSource id="hood" data={area}>
        <Layer type="fill" id="hood-fill" paint={{ "fill-color": "#147C73", "fill-opacity": 0.06 }} />
        <Layer type="line" id="hood-line" paint={{ "line-color": "#147C73", "line-width": 2, "line-dasharray": [2, 2] }} />
      </GeoJSONSource>
    </PinMap>
  );
}

const styles = StyleSheet.create({
  nameBox: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, minHeight: MIN_TOUCH },
  nameInput: { flex: 1, fontSize: 16, paddingVertical: 8 },
});
