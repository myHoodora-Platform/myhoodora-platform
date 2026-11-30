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
    await fireEvent.press(screen.getByText("Ibadan"));
    expect(latest().city).toBe("Ibadan");
    expect(cityBox()).toBeNull();

    // A listed city is cleared for a fresh box, and what's typed goes into the same city field.
    await fireEvent.press(screen.getByText("My city isn't listed"));
    expect(latest().city).toBe("");
    await fireEvent.changeText(cityBox()!, "Abeokuta");
    expect(latest().city).toBe("Abeokuta");

    // Back to a listed city: the box goes away.
    await fireEvent.press(screen.getByText("Lagos"));
    expect(latest().city).toBe("Lagos");
    expect(cityBox()).toBeNull();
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

