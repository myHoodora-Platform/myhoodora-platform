import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { HOME_PIN_ZOOM, HomePinPicker } from "../home-pin-picker";

// MapLibre is native: a View stands in for the map, and the camera records where it was sent.
const mockCamera = { easeTo: jest.fn() };
jest.mock("@maplibre/maplibre-react-native", () => {
  const { forwardRef, useImperativeHandle } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return {
    Map: ({ children, onRegionDidChange }: { children?: unknown; onRegionDidChange?: unknown }) => (
      <View testID="map" onRegionDidChange={onRegionDidChange}>
        {children as never}
      </View>
    ),
    Camera: forwardRef(function Camera(_: unknown, ref: unknown) {
      useImperativeHandle(ref, () => mockCamera);
      return null;
    }),
    GeoJSONSource: ({ children }: { children?: unknown }) => children,
    Layer: () => null,
  };
});
// Native animation: a plain View, as in the app-update prompt tests.
jest.mock("react-native-reanimated", () => {
  const { View } = jest.requireActual("react-native");
  return { __esModule: true, default: { View }, useAnimatedStyle: () => ({}) };
});
jest.mock("@/shared/hooks/use-keyboard-height", () => ({ useKeyboardHeight: () => ({ get: () => 0 }) }));
jest.mock("@/core/auth/auth-provider", () => ({ useSignedInUser: () => ({ uid: "u1" }) }));
const mockLocation = { currentPosition: jest.fn(), geocode: jest.fn(), reverseGeocode: jest.fn() };
jest.mock("@/core/location/location", () => ({
  currentPosition: (...a: unknown[]) => mockLocation.currentPosition(...a),
  geocode: (...a: unknown[]) => mockLocation.geocode(...a),
  reverseGeocode: (...a: unknown[]) => mockLocation.reverseGeocode(...a),
}));

const AREA_MIDDLE = { lat: 6.4478, lng: 3.4746 };
const ADDRESS = { street: "12 Admiralty Way", area: "Lekki Phase 1", city: "Lagos" };

beforeEach(() => jest.clearAllMocks());

async function open() {
  const onConfirm = jest.fn();
  const onClose = jest.fn();
  await render(<HomePinPicker visible start={AREA_MIDDLE} zoom={HOME_PIN_ZOOM.area} address={ADDRESS} onClose={onClose} onConfirm={onConfirm} />);
  return { onConfirm, onClose };
}

const moveMapTo = (lat: number, lng: number) => act(() => screen.getByTestId("map").props.onRegionDidChange({ nativeEvent: { center: [lng, lat] } }));

// Step 3 of the onboarding verification brief: place your home on the map.
describe("HomePinPicker", () => {
  it("unmoved, uses the point it started on", async () => {
    const { onConfirm } = await open();
    await fireEvent.press(screen.getByText("Use this spot"));
    expect(onConfirm).toHaveBeenCalledWith(AREA_MIDDLE);
  });

  it("uses where the map was moved to, and looks nothing up while it moves (no geocoder quota)", async () => {
    const { onConfirm } = await open();
    await moveMapTo(6.4492, 3.4771);
    await moveMapTo(6.4501, 3.4782);
    await fireEvent.press(screen.getByText("Use this spot"));
    expect(onConfirm).toHaveBeenCalledWith({ lat: 6.4501, lng: 3.4782 });
    expect(mockLocation.reverseGeocode).not.toHaveBeenCalled();
    expect(mockLocation.geocode).not.toHaveBeenCalled();
  });

  it("searches in the area and city they typed, and moves the map there", async () => {
    mockLocation.geocode.mockResolvedValue({ lat: 6.4489, lng: 3.4761, precision: "street" });
    await open();
    await fireEvent.changeText(screen.getByLabelText("Find your street or a landmark"), "Admiralty Way");
    await act(async () => fireEvent(screen.getByLabelText("Find your street or a landmark"), "submitEditing"));
    expect(mockLocation.geocode).toHaveBeenCalledWith({ uid: "u1" }, { street: "Admiralty Way", area: "Lekki Phase 1", city: "Lagos" });
    expect(mockCamera.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [3.4761, 6.4489] }));
  });

  it("says when a search only found the area, or nothing", async () => {
    mockLocation.geocode.mockResolvedValueOnce({ ...AREA_MIDDLE, precision: "area" }).mockRejectedValueOnce(new Error("not found"));
    await open();
    const box = screen.getByLabelText("Find your street or a landmark");
    await fireEvent.changeText(box, "Admiralty Way");
    await act(async () => fireEvent(box, "submitEditing"));
    expect(screen.getByText("We found Lekki Phase 1, not that street. Move the map so the pin is on your home.")).toBeTruthy();
    await act(async () => fireEvent(box, "submitEditing"));
    expect(screen.getByText("We couldn't find that. Try a nearby street or landmark, or move the map to your home.")).toBeTruthy();
  });

  it("goes to the phone's location, or says why it can't", async () => {
    mockLocation.currentPosition.mockResolvedValueOnce({ ok: true, coords: { lat: 6.45, lng: 3.48 }, accuracyM: 20 }).mockResolvedValueOnce({ ok: false, reason: "denied" });
    await open();
    await act(async () => fireEvent.press(screen.getByLabelText("Use my location")));
    expect(mockCamera.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [3.48, 6.45] }));
    await act(async () => fireEvent.press(screen.getByLabelText("Use my location")));
    expect(screen.getByText(/isn't allowed to use your location/)).toBeTruthy();
  });

  it("closes without placing anything", async () => {
    const { onClose, onConfirm } = await open();
    await fireEvent.press(screen.getByLabelText("Close without placing your home"));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
