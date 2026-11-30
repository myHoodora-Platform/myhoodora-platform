import { ApiError } from "@myhoodora/api-contract/errors";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { useOnboarding } from "../use-onboarding";

const user = { uid: "u1", displayName: null };
const mockRefreshProfile = jest.fn();
let mockProfile: Record<string, unknown> = { isOnboarded: false };
jest.mock("@/core/auth/auth-provider", () => ({
  useSignedInUser: () => user,
  useAuth: () => ({ profile: mockProfile, refreshProfile: mockRefreshProfile }),
}));

const mockLocation = { currentPosition: jest.fn(), geocode: jest.fn(), reverseGeocode: jest.fn() };
jest.mock("@/core/location/location", () => ({
  currentPosition: (...a: unknown[]) => mockLocation.currentPosition(...a),
  geocode: (...a: unknown[]) => mockLocation.geocode(...a),
  reverseGeocode: (...a: unknown[]) => mockLocation.reverseGeocode(...a),
  POSITION_PROBLEM: { denied: "Location is off for myHoodora.", off: "off", timeout: "timeout", unavailable: "unavailable", approximate: "approximate" },
}));

const mockStore = { readDraft: jest.fn(), saveDraft: jest.fn(), clearDraft: jest.fn(), clearOnboardingSkipped: jest.fn() };
jest.mock("@/core/onboarding/onboarding-store", () => ({
  readDraft: (...a: unknown[]) => mockStore.readDraft(...a),
  saveDraft: (...a: unknown[]) => mockStore.saveDraft(...a),
  clearDraft: (...a: unknown[]) => mockStore.clearDraft(...a),
  clearOnboardingSkipped: (...a: unknown[]) => mockStore.clearOnboardingSkipped(...a),
}));

const mockApi = { completeOnboarding: jest.fn(), previewLocation: jest.fn(), verifyLocation: jest.fn(), requestHood: jest.fn() };
jest.mock("../onboarding-api", () => ({
  completeOnboarding: (...a: unknown[]) => mockApi.completeOnboarding(...a),
  previewLocation: (...a: unknown[]) => mockApi.previewLocation(...a),
  verifyLocation: (...a: unknown[]) => mockApi.verifyLocation(...a),
  requestHood: (...a: unknown[]) => mockApi.requestHood(...a),
}));

const LEKKI = { id: "h1", name: "Lekki Phase 1", city: "Lagos" };
const HOME = { lat: 6.4474, lng: 3.472 };

beforeEach(() => {
  jest.clearAllMocks();
  mockProfile = { isOnboarded: false };
  mockStore.readDraft.mockResolvedValue(null);
  mockStore.saveDraft.mockResolvedValue(undefined);
  mockStore.clearDraft.mockResolvedValue(undefined);
  mockStore.clearOnboardingSkipped.mockResolvedValue(undefined);
  mockApi.previewLocation.mockResolvedValue({ hood: LEKKI, nearbyHoods: [] });
  mockApi.completeOnboarding.mockResolvedValue({});
  mockApi.verifyLocation.mockResolvedValue({ verificationStatus: "verified", neighborhoodId: "h1" });
  mockRefreshProfile.mockResolvedValue(true);
});

async function started() {
  const hook = await renderHook(() => useOnboarding());
  await waitFor(() => expect(hook.result.current.step).toBe("details"));
  return hook;
}

/** Name and a typed address that the geocoder finds at street level. */
async function typedAndConfirming(precision: "street" | "area" = "street") {
  mockLocation.geocode.mockResolvedValue({ ...HOME, precision });
  const hook = await started();
  // "Are you at home right now?" No: the typed address (Step 5).
  await act(async () => hook.result.current.chooseAtHome(false));
  await act(async () => {
    hook.result.current.editName("Ada Okafor");
    hook.result.current.editAddress({ street: "12 Admiralty Way", area: "Lekki Phase 1", city: "Lagos" });
  });
  await act(() => hook.result.current.toConfirm());
  expect(hook.result.current.step).toBe("confirm");
  return hook;
}

/** Name, then "Yes, I'm at home", with the phone answering as given. */
async function atHomeWith(position: unknown) {
  mockLocation.currentPosition.mockResolvedValue(position);
  const hook = await started();
  await act(async () => hook.result.current.editName("Ada Okafor"));
  await act(async () => hook.result.current.chooseAtHome(true));
  await waitFor(() => expect(hook.result.current.locate.status).not.toBe("locating"));
  return hook;
}

describe("useOnboarding", () => {
  it("manual entry: finds the address, shows its Hood, saves, then verifies into that Hood", async () => {
    const hook = await typedAndConfirming();
    await waitFor(() => expect(hook.result.current.preview?.hood?.name).toBe("Lekki Phase 1"));
    await act(() => hook.result.current.confirm());
    expect(mockApi.completeOnboarding).toHaveBeenCalledWith(user, { displayName: "Ada Okafor", address: "12 Admiralty Way, Lekki Phase 1, Lagos", coords: HOME });
    expect(mockApi.verifyLocation).toHaveBeenCalledWith(user, HOME, "h1", "street");
    expect(mockStore.clearDraft).toHaveBeenCalledWith("u1");
    expect(hook.result.current.step).toBe("joined");
    expect(hook.result.current.joinedHood).toBe("Lekki Phase 1");
  });

  it("shows field errors and asks nothing of the API while the form is incomplete: first the path, then the address", async () => {
    const hook = await started();
    await act(() => hook.result.current.toConfirm());
    expect(hook.result.current.errors).toEqual({ name: expect.any(String), atHome: "Tell us whether you're at home right now." });
    await act(async () => hook.result.current.chooseAtHome(false));
    await act(() => hook.result.current.toConfirm());
    expect(hook.result.current.errors).toMatchObject({ name: expect.any(String), street: expect.any(String) });
    expect(mockLocation.geocode).not.toHaveBeenCalled();
    expect(mockLocation.currentPosition).not.toHaveBeenCalled();
    expect(hook.result.current.step).toBe("details");
  });

  // Step 5: at home, the phone's location and no address.
  it("at home with a good fix: no address asked for or looked up; previews, saves only the point, verifies as GPS", async () => {
    const hook = await atHomeWith({ ok: true, coords: HOME, accuracyM: 25 });
    expect(hook.result.current.point).toEqual({ value: HOME, source: "gps", accuracyM: 25 });
    await act(() => hook.result.current.toConfirm());
    expect(hook.result.current.errors).toBeNull();
    expect(hook.result.current.step).toBe("confirm");
    await waitFor(() => expect(hook.result.current.preview?.hood?.name).toBe("Lekki Phase 1"));
    await act(() => hook.result.current.confirm());
    expect(mockApi.completeOnboarding).toHaveBeenCalledWith(user, { displayName: "Ada Okafor", coords: HOME });
    expect(mockApi.verifyLocation).toHaveBeenCalledWith(user, HOME, "h1", "gps");
    expect(mockLocation.reverseGeocode).not.toHaveBeenCalled();
    expect(mockLocation.geocode).not.toHaveBeenCalled();
    expect(hook.result.current.address).toEqual({ street: "", area: "", city: "" });
  });

  it("at home with a fix looser than 500 m: no Hood until the home is placed on the map, then it joins as a pin", async () => {
    const PLACED = { lat: 6.4481, lng: 3.4733 };
    const hook = await atHomeWith({ ok: true, coords: HOME, accuracyM: 700 });
    await act(() => hook.result.current.toConfirm());
    expect(hook.result.current.step).toBe("confirm");
    expect(mockApi.previewLocation).not.toHaveBeenCalled();
    await act(async () => hook.result.current.placePin(PLACED));
    await waitFor(() => expect(hook.result.current.preview?.hood?.name).toBe("Lekki Phase 1"));
    await act(() => hook.result.current.confirm());
    expect(mockApi.completeOnboarding).toHaveBeenCalledWith(user, { displayName: "Ada Okafor", coords: PLACED });
    expect(mockApi.verifyLocation).toHaveBeenCalledWith(user, PLACED, "h1", "pin");
  });

  it("at home but the location is refused: one line, no way on without it, and 'type instead' goes to the address", async () => {
    const hook = await atHomeWith({ ok: false, reason: "denied" });
    expect(hook.result.current.locate).toEqual({ status: "failed", message: "Location is off for myHoodora. You can allow it in Settings." });
    await act(() => hook.result.current.toConfirm());
    expect(hook.result.current.step).toBe("details");
    expect(hook.result.current.problem).toBe("We need your location first. Try again, or type your address instead.");
    await act(async () => hook.result.current.chooseAtHome(false));
    expect(hook.result.current.atHome).toBe(false);
    expect(hook.result.current.locate).toEqual({ status: "idle" });
    await act(() => hook.result.current.toConfirm());
    expect(hook.result.current.errors?.street).toEqual(expect.any(String));
  });

  it("choosing to type the address drops a GPS fix, and one that arrives late is ignored", async () => {
    let answer: (v: unknown) => void = () => undefined;
    mockLocation.currentPosition.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const hook = await started();
    await act(async () => hook.result.current.chooseAtHome(true));
    await act(async () => hook.result.current.chooseAtHome(false));
    await act(async () => answer({ ok: true, coords: HOME, accuracyM: 25 }));
    expect(hook.result.current.point).toBeNull();
    expect(hook.result.current.locate).toEqual({ status: "idle" });
  });

  it("keeps the path in the draft", async () => {
    await atHomeWith({ ok: true, coords: HOME, accuracyM: 25 });
    await waitFor(() => expect(mockStore.saveDraft).toHaveBeenLastCalledWith("u1", expect.objectContaining({ atHome: true, source: "gps" })));
  });

  it("resumes on the path from the draft", async () => {
    mockStore.readDraft.mockResolvedValue({ name: "Ada", address: { street: "", area: "", city: "" }, atHome: true, coords: HOME, source: "gps", accuracyM: 25, step: "confirm" });
    const hook = await renderHook(() => useOnboarding());
    await waitFor(() => expect(hook.result.current.step).toBe("confirm"));
    expect(hook.result.current.atHome).toBe(true);
  });

  it("only the area found, then the home placed on the map: previews that pin's Hood and verifies it as a pin (Step 3)", async () => {
    const PLACED = { lat: 6.4481, lng: 3.4733 };
    const hook = await typedAndConfirming("area");
    expect(mockApi.previewLocation).not.toHaveBeenCalled();
    await act(async () => hook.result.current.placePin(PLACED));
    expect(hook.result.current.point).toEqual({ value: PLACED, source: "pin", accuracyM: null });
    await waitFor(() => expect(hook.result.current.preview?.hood?.name).toBe("Lekki Phase 1"));
    expect(mockApi.previewLocation).toHaveBeenCalledWith(user, PLACED);
    await act(() => hook.result.current.confirm());
    expect(mockApi.verifyLocation).toHaveBeenCalledWith(user, PLACED, "h1", "pin");
  });

  it("a placed pin stays when the address is edited, as GPS does", async () => {
    const PLACED = { lat: 6.4481, lng: 3.4733 };
    const hook = await typedAndConfirming("area");
    await act(async () => hook.result.current.placePin(PLACED));
    await act(async () => hook.result.current.editAddress({ street: "14 Admiralty Way" }));
    expect(hook.result.current.point).toEqual({ value: PLACED, source: "pin", accuracyM: null });
  });

  it("asks for a city's middle when nothing else is found, and keeps where an area point came from (§48)", async () => {
    mockLocation.geocode.mockResolvedValue({ lat: 6.5244, lng: 3.3792, precision: "area", basis: "city" });
    const hook = await started();
    await act(async () => hook.result.current.chooseAtHome(false));
    await act(async () => {
      hook.result.current.editName("Ada Okafor");
      hook.result.current.editAddress({ street: "12 Allen Avenue", area: "Nowhere Estate", city: "Lagos" });
    });
    await act(() => hook.result.current.toConfirm());
    expect(mockLocation.geocode).toHaveBeenCalledWith(user, { street: "12 Allen Avenue", area: "Nowhere Estate", city: "Lagos" }, { cityFallback: true });
    expect(hook.result.current.point).toEqual({ value: { lat: 6.5244, lng: 3.3792 }, source: "area", accuracyM: null, basis: "city" });
    // Still only an area point: no Hood until it's placed on the home.
    expect(mockApi.previewLocation).not.toHaveBeenCalled();
    await waitFor(() => expect(mockStore.saveDraft).toHaveBeenLastCalledWith("u1", expect.objectContaining({ source: "area", basis: "city" })));
  });

  it("resumes a city-middle point from the draft with its basis", async () => {
    mockStore.readDraft.mockResolvedValue({ name: "Ada", address: { street: "12 Allen Avenue", area: "Nowhere Estate", city: "Lagos" }, coords: { lat: 6.5244, lng: 3.3792 }, source: "area", basis: "city", accuracyM: null, step: "confirm" });
    const hook = await renderHook(() => useOnboarding());
    await waitFor(() => expect(hook.result.current.step).toBe("confirm"));
    expect(hook.result.current.point?.basis).toBe("city");
  });

  it("only the area found: no Hood is asked for, and joining is not offered", async () => {
    const hook = await typedAndConfirming("area");
    expect(mockApi.previewLocation).not.toHaveBeenCalled();
    await act(() => hook.result.current.confirm());
    expect(mockApi.completeOnboarding).not.toHaveBeenCalled();
  });

  it("a 409 (the point isn't in that Hood) changes nothing and returns to confirm with the reason", async () => {
    mockApi.verifyLocation.mockRejectedValue(new ApiError("That pin is in Ikoyi, not Lekki Phase 1. Check it and confirm again.", 409, "client"));
    const hook = await typedAndConfirming();
    await waitFor(() => expect(hook.result.current.preview).not.toBeNull());
    await act(() => hook.result.current.confirm());
    expect(hook.result.current.step).toBe("confirm");
    expect(hook.result.current.problem).toMatch(/Ikoyi/);
  });

  it("a failed check keeps the saved details: 'try again' only checks again", async () => {
    mockApi.verifyLocation.mockRejectedValueOnce(new ApiError("Request timed out", 0, "timeout"));
    const hook = await typedAndConfirming();
    await waitFor(() => expect(hook.result.current.preview).not.toBeNull());
    await act(() => hook.result.current.confirm());
    expect(hook.result.current.step).toBe("failed");
    await act(() => hook.result.current.retryCheck());
    expect(hook.result.current.step).toBe("joined");
    expect(mockApi.completeOnboarding).toHaveBeenCalledTimes(1);
    expect(mockApi.verifyLocation).toHaveBeenCalledTimes(2);
  });

  it("a refused save returns to the form with the reason, and everything typed is still there", async () => {
    mockApi.completeOnboarding.mockRejectedValue(new ApiError("displayName must be shorter", 400, "client"));
    const hook = await typedAndConfirming();
    await waitFor(() => expect(hook.result.current.preview).not.toBeNull());
    await act(() => hook.result.current.confirm());
    expect(hook.result.current.step).toBe("details");
    expect(hook.result.current.problem).toBe("We couldn't save your details: displayName must be shorter");
    expect(hook.result.current.name).toBe("Ada Okafor");
    expect(mockApi.verifyLocation).not.toHaveBeenCalled();
  });

  it("taps faster than a render still save once", async () => {
    const hook = await typedAndConfirming();
    await waitFor(() => expect(hook.result.current.preview).not.toBeNull());
    await act(async () => {
      void hook.result.current.confirm();
      void hook.result.current.confirm();
    });
    await waitFor(() => expect(hook.result.current.step).toBe("joined"));
    expect(mockApi.completeOnboarding).toHaveBeenCalledTimes(1);
  });

  it("outside every Hood but near some: offers them, and sends the request", async () => {
    mockApi.previewLocation.mockResolvedValue({ hood: null, nearbyHoods: [{ id: "h2", name: "Ajah", city: "Lagos", distanceMeters: 800 }] });
    mockApi.verifyLocation.mockResolvedValue({ verificationStatus: "unverified", reason: "outside_coverage", nearbyHoods: [{ id: "h2", name: "Ajah", city: "Lagos", distanceMeters: 800 }] });
    mockApi.requestHood.mockResolvedValue({});
    const hook = await typedAndConfirming();
    await waitFor(() => expect(hook.result.current.preview).not.toBeNull());
    await act(() => hook.result.current.confirm());
    expect(mockApi.verifyLocation).toHaveBeenCalledWith(user, HOME, undefined, "street");
    expect(hook.result.current.step).toBe("nearby");
    expect(hook.result.current.selectedHoodId).toBe("h2");
    await act(() => hook.result.current.requestToJoin());
    expect(mockApi.requestHood).toHaveBeenCalledWith(user, "h2");
    expect(hook.result.current.step).toBe("requested");
  });

  it("resumes from this phone's draft, on the step it reached", async () => {
    mockStore.readDraft.mockResolvedValue({ name: "Ada", address: { street: "1 Bode Thomas", area: "Surulere", city: "Lagos" }, coords: HOME, source: "street", accuracyM: null, step: "confirm" });
    const hook = await renderHook(() => useOnboarding());
    await waitFor(() => expect(hook.result.current.step).toBe("confirm"));
    expect(hook.result.current.name).toBe("Ada");
    await waitFor(() => expect(mockApi.previewLocation).toHaveBeenCalledWith(user, HOME));
  });

  it("without a draft, starts from what an earlier attempt saved on the account", async () => {
    mockProfile = { isOnboarded: true, displayName: "Ada Okafor", location: { address: "12 Admiralty Way, Lekki Phase 1, Lagos", lat: 6.4, lng: 3.4 } };
    const hook = await started();
    expect(hook.result.current.name).toBe("Ada Okafor");
    expect(hook.result.current.address).toEqual({ street: "12 Admiralty Way", area: "Lekki Phase 1", city: "Lagos" });
    expect(hook.result.current.point?.source).toBe("saved");
  });

  it("leaves only once the profile has reloaded, and says so when it can't", async () => {
    const hook = await started();
    mockRefreshProfile.mockResolvedValueOnce(false);
    await act(() => hook.result.current.finish());
    expect(hook.result.current.finished).toBe(false);
    expect(hook.result.current.problem).toMatch(/couldn't load your account/);
    await act(() => hook.result.current.finish());
    expect(hook.result.current.finished).toBe(true);
  });
});
