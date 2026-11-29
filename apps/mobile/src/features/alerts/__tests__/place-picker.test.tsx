import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { PlacePicker } from "../place-picker";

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

const HOOD = { name: "Lekki Phase 1", city: "Lagos", centre: [3.4746, 6.4478] as [number, number], radiusMeters: 2000 };
const named = (street: string) => ({ address: `${street}, Lekki Phase 1, Lagos`, parts: { street, area: "Lekki Phase 1", city: "Lagos" } });

beforeEach(() => {
  jest.clearAllMocks();
  mockLocation.reverseGeocode.mockResolvedValue(named("Admiralty Way"));
});

async function open() {
  const onConfirm = jest.fn();
  await render(<PlacePicker visible hood={HOOD} initial={null} onClose={jest.fn()} onConfirm={onConfirm} />);
  // The first name suggestion, for the Hood's middle.
  await act(async () => undefined);
  return onConfirm;
}

const moveMapTo = (lat: number, lng: number) => act(async () => screen.getByTestId("map").props.onRegionDidChange({ nativeEvent: { center: [lng, lat] } }));

// Unchanged by Step 3, which moved its map onto the shared PinMap.
describe("PlacePicker (alerts)", () => {
  it("names the spot under the pin, and names it again when the map moves", async () => {
    const onConfirm = await open();
    expect(mockLocation.reverseGeocode).toHaveBeenCalledWith({ uid: "u1" }, { lat: 6.4478, lng: 3.4746 });
    expect(screen.getByLabelText("The place's name").props.value).toBe("Admiralty Way");

    mockLocation.reverseGeocode.mockResolvedValue(named("Bisola Durosinmi-Etti Drive"));
    await moveMapTo(6.4501, 3.4782);
    expect(mockLocation.reverseGeocode).toHaveBeenLastCalledWith({ uid: "u1" }, { lat: 6.4501, lng: 3.4782 });
    await fireEvent.press(screen.getByText("Use this place"));
    expect(onConfirm).toHaveBeenCalledWith({ lat: 6.4501, lng: 3.4782, label: "Bisola Durosinmi-Etti Drive" });
  });

  it("searches in the Hood, keeps the typed name, and moves the map there", async () => {
    mockLocation.geocode.mockResolvedValue({ lat: 6.449, lng: 3.476, precision: "street" });
    await open();
    const box = screen.getByLabelText("Find a street, landmark or area");
    await fireEvent.changeText(box, "Allen Avenue roundabout");
    await act(async () => fireEvent(box, "submitEditing"));
    expect(mockLocation.geocode).toHaveBeenCalledWith({ uid: "u1" }, { street: "Allen Avenue roundabout", area: "Lekki Phase 1", city: "Lagos" });
    expect(mockCamera.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [3.476, 6.449], zoom: 16 }));
    expect(screen.getByLabelText("The place's name").props.value).toBe("Allen Avenue roundabout");
  });

  it("won't use a spot too far from the Hood", async () => {
    const onConfirm = await open();
    await moveMapTo(9.0579, 7.4951); // Abuja
    expect(screen.getByText(/That's too far from Lekki Phase 1/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Use this place"));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("says why it can't use the phone's location", async () => {
    mockLocation.currentPosition.mockResolvedValue({ ok: false, reason: "off" });
    await open();
    await act(async () => fireEvent.press(screen.getByLabelText("Use my location")));
    expect(screen.getByText("Location is off on this phone. Search for the place or move the map instead.")).toBeTruthy();
  });
});
