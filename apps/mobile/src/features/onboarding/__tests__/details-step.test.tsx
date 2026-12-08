import { fireEvent, render, screen } from "@testing-library/react-native";
import { useEffect, useState } from "react";
import type { AddressParts } from "@myhoodora/api-contract/lookups";
import { ConfirmStep, confirmButton, DetailsStep } from "../onboarding-steps";
import type { Onboarding } from "../use-onboarding";

// The live cities, as the coverage list gives them (most Hoods first).
jest.mock("../use-coverage", () => ({
  useCoverage: () => [
    { city: "Lagos", state: "Lagos", areas: ["Ikeja", "Yaba"] },
    { city: "Ibadan", state: "Oyo", areas: ["Bodija"] },
  ],
}));

/** Every address the form has held, latest last. */
const seen = jest.fn<void, [AddressParts]>();
const latest = () => seen.mock.calls.at(-1)![0];
beforeEach(() => seen.mockClear());

/** Just enough of the onboarding hook for the form: the address lives here, as in useOnboarding. */
function Harness({ start, errors }: { start: AddressParts; errors?: Record<string, string> }) {
  const [address, setAddress] = useState(start);
  useEffect(() => seen(address), [address]);
  const o = {
    name: "Ada Okafor",
    editName: jest.fn(),
    // The typed-address path (Step 5's "No").
    atHome: false,
    chooseAtHome: jest.fn(),
    address,
    editAddress: (patch: Partial<AddressParts>) => setAddress((a) => ({ ...a, ...patch })),
    point: null,
    problem: null,
    errors: errors ?? null,
    locate: { status: "idle" },
    locateMe: jest.fn(),
    forgetLocation: jest.fn(),
    toConfirm: jest.fn(),
  } as unknown as Onboarding;
  return <DetailsStep o={o} />;
}

const EMPTY = { street: "", area: "", city: "" };
const cityBox = () => screen.queryByLabelText("Your city or LGA");

// Step 2 of the onboarding verification brief: labels, and City/LGA from the live list.
describe("DetailsStep address fields", () => {
  it("labels the fields Street address, Area and City/LGA", async () => {
    await render(<Harness start={EMPTY} />);
    expect(screen.getByLabelText("Street address")).toBeTruthy();
    expect(screen.getByLabelText("Area")).toBeTruthy();
    expect(screen.getByText("City/LGA")).toBeTruthy();
    expect(screen.getByPlaceholderText("e.g. Lekki Phase 1 or Magodo GRA")).toBeTruthy();
  });

  it("offers the live cities and hides the text box until 'My city isn't listed'", async () => {
    await render(<Harness start={EMPTY} />);
    expect(cityBox()).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Ibadan" }));
    expect(latest().city).toBe("Ibadan");
    expect(cityBox()).toBeNull();

    // A listed city is cleared for a fresh box, and what's typed goes into the same city field.
    await fireEvent.press(screen.getByText("My city isn't listed"));
    expect(latest().city).toBe("");
    await fireEvent.changeText(cityBox()!, "Abeokuta");
    expect(latest().city).toBe("Abeokuta");

    // Back to a listed city: the box goes away.
    await fireEvent.press(screen.getByRole("button", { name: "Lagos" }));
    expect(latest().city).toBe("Lagos");
    expect(cityBox()).toBeNull();
  });

  it("groups the cities under their state, states A to Z", async () => {
    await render(<Harness start={EMPTY} />);
    expect(screen.getByLabelText("Cities in Lagos")).toBeTruthy();
    expect(screen.getByLabelText("Cities in Oyo")).toBeTruthy();
    const order = screen.getAllByLabelText(/^Cities in /).map((g) => g.props.accessibilityLabel);
    expect(order).toEqual(["Cities in Lagos", "Cities in Oyo"]);
  });

  it("a prefilled city that matches a listed one, in any case, selects it", async () => {
    await render(<Harness start={{ ...EMPTY, city: "lagos" }} />);
    expect(cityBox()).toBeNull();
    expect(screen.getByRole("button", { name: "Lagos" }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it("a prefilled city we're not live in shows as not listed, with its text kept", async () => {
    await render(<Harness start={{ ...EMPTY, city: "Abeokuta" }} />);
    expect(cityBox()?.props.value).toBe("Abeokuta");
    expect(latest().city).toBe("Abeokuta");
  });

  it("a missing city still shows its error when the text box is hidden", async () => {
    await render(<Harness start={EMPTY} errors={{ city: "Add your city, e.g. “Lagos”." }} />);
    expect(screen.getByText("Add your city, e.g. “Lagos”.")).toBeTruthy();
  });
});

// Step 3: an area-only point opens the map instead of a disabled "Find your home first".
describe("confirmButton", () => {
  const LEKKI = { hood: { id: "h1", name: "Lekki Phase 1", city: "Lagos" }, nearbyHoods: [] };
  const step = (source: string, preview: unknown = LEKKI) => ({ point: { value: { lat: 6.44, lng: 3.47 }, source, accuracyM: null }, preview }) as unknown as Onboarding;

  it("only the area found: places the home on the map", () => {
    expect(confirmButton(step("area", null))).toEqual({ label: "Place your home on the map", enabled: true, placeOnMap: true });
  });

  it("a placed pin joins the Hood it's in, like GPS", () => {
    expect(confirmButton(step("pin"))).toEqual({ label: "Yes, join Lekki Phase 1", enabled: true });
    expect(confirmButton(step("gps"))).toEqual({ label: "Yes, join Lekki Phase 1", enabled: true });
  });
});

// Step 4 (§48): an area point in the city's middle says so.
describe("ConfirmStep wording for an area point", () => {
  const confirming = (basis?: "area" | "city") =>
    ({
      address: { street: "12 Allen Avenue", area: "Nowhere Estate", city: "Lagos" },
      point: { value: { lat: 6.52, lng: 3.38 }, source: "area", accuracyM: null, ...(basis && { basis }) },
      problem: null,
      locate: { status: "idle" },
      locateMe: jest.fn(),
      backToDetails: jest.fn(),
    }) as unknown as Onboarding;

  it("the city's middle: names the city and asks for the pin", async () => {
    await render(<ConfirmStep o={confirming("city")} />);
    expect(screen.getByText("We couldn't find Nowhere Estate. We've started the map in Lagos. Move the pin onto your home.")).toBeTruthy();
  });

  it("the area's middle (or a build that sent no basis): as before", async () => {
    for (const basis of ["area", undefined] as const) {
      await render(<ConfirmStep o={confirming(basis)} />);
      expect(screen.getByText(/We couldn't find 12 Allen Avenue in Nowhere Estate/)).toBeTruthy();
    }
  });
});

// Step 5: "Are you at home right now?"
describe("DetailsStep: are you at home?", () => {
  const step = (over: Record<string, unknown>) =>
    ({
      name: "Ada Okafor",
      editName: jest.fn(),
      atHome: null,
      chooseAtHome: jest.fn(),
      address: EMPTY,
      editAddress: jest.fn(),
      point: null,
      problem: null,
      errors: null,
      locate: { status: "idle" },
      locateMe: jest.fn(),
      forgetLocation: jest.fn(),
      toConfirm: jest.fn(),
      ...over,
    }) as unknown as Onboarding;

  it("asks first, with no address fields until they answer No", async () => {
    const o = step({});
    await render(<DetailsStep o={o} />);
    expect(screen.getByText("Are you at home right now?")).toBeTruthy();
    expect(screen.queryByLabelText("Street address")).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: "Yes, I'm at home" }));
    expect(o.chooseAtHome).toHaveBeenCalledWith(true);
    await fireEvent.press(screen.getByRole("radio", { name: "No" }));
    expect(o.chooseAtHome).toHaveBeenCalledWith(false);
  });

  it("at home: shows the location, never the address fields", async () => {
    await render(<DetailsStep o={step({ atHome: true, locate: { status: "found", accuracyM: 40 } })} />);
    expect(screen.getByText("Location found")).toBeTruthy();
    expect(screen.getByText("Within about 40 m. You'll check it on a map next.")).toBeTruthy();
    expect(screen.queryByLabelText("Street address")).toBeNull();
  });

  it("at home but refused: one line, then try again or type instead", async () => {
    const o = step({ atHome: true, locate: { status: "failed", message: "Location Services are off on this phone." } });
    await render(<DetailsStep o={o} />);
    expect(screen.getByText("Location Services are off on this phone.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(o.locateMe).toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Type your address instead"));
    expect(o.chooseAtHome).toHaveBeenCalledWith(false);
  });

  it("says when the question hasn't been answered", async () => {
    await render(<DetailsStep o={step({ errors: { atHome: "Tell us whether you're at home right now." } })} />);
    expect(screen.getByText("Tell us whether you're at home right now.")).toBeTruthy();
  });
});

describe("ConfirmStep at home", () => {
  const LEKKI = { hood: { id: "h1", name: "Lekki Phase 1", city: "Lagos" }, nearbyHoods: [] };
  const at = (accuracyM: number) =>
    ({
      atHome: true,
      address: EMPTY,
      point: { value: { lat: 6.44, lng: 3.47 }, source: "gps", accuracyM },
      preview: LEKKI,
      previewError: null,
      problem: null,
      locate: { status: "found", accuracyM },
      locateMe: jest.fn(),
      backToDetails: jest.fn(),
      retryPreview: jest.fn(),
    }) as unknown as Onboarding;

  it("names it 'Your current location', with no address", async () => {
    await render(<ConfirmStep o={at(25)} />);
    expect(screen.getByText("Your current location")).toBeTruthy();
    expect(screen.queryByText("Your address")).toBeNull();
  });

  it("a fix looser than 500 m asks for the pin, and the button opens the map", async () => {
    await render(<ConfirmStep o={at(700)} />);
    expect(screen.getByText("Your phone placed you within about 700 m. Move the pin onto your home.")).toBeTruthy();
    expect(confirmButton(at(700))).toEqual({ label: "Place your home on the map", enabled: true, placeOnMap: true });
    expect(confirmButton(at(500))).toEqual({ label: "Yes, join Lekki Phase 1", enabled: true });
  });
});

