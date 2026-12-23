import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { LoginScreen } from "../login-screen";

const mockSignIn = jest.fn();
jest.mock("../auth-api", () => ({ signIn: (...args: unknown[]) => mockSignIn(...args) }));
jest.mock("expo-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  useRouter: () => ({ canGoBack: () => true, back: jest.fn() }),
}));

// The campaign, from app-config: off unless a test switches it on.
const mockCampaign = { current: null as null | { key: string; chapter: "hoodmas" | "goals"; title: string; tagline: string; endsAt: string; prize: null } };
jest.mock("@/features/campaign/campaign-api", () => ({ useCampaignBanner: () => mockCampaign.current }));

beforeEach(() => {
  mockSignIn.mockReset();
  mockCampaign.current = null;
});

describe("LoginScreen", () => {
  it("while the festive campaign is on: its greeting over its picture, and the same form", async () => {
    await render(<LoginScreen />);
    expect(screen.queryByText("12 Days of Hoodmas is on")).toBeNull();
    mockCampaign.current = { key: "hoodmas-2026", chapter: "hoodmas", title: "12 Days of Hoodmas", tagline: "Celebrate your Hood.", endsAt: "2027-01-26T00:00:00Z", prize: null };
    await render(<LoginScreen />);
    expect(screen.getByText("12 Days of Hoodmas is on")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Log in" })).toBeTruthy();
    mockCampaign.current = { ...mockCampaign.current, chapter: "goals", title: "New Year, New Hood Goals" };
    await render(<LoginScreen />);
    expect(screen.getByText("Happy New Year from myHoodora")).toBeTruthy();
  });

  it("checks the form with the web's rules before calling Firebase", async () => {
    await render(<LoginScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Email is required")).toBeTruthy();
    expect(screen.getByText("Password is required")).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it("passes the email and password to sign-in (auth-api trims the email)", async () => {
    mockSignIn.mockResolvedValue(undefined);
    await render(<LoginScreen />);
    await fireEvent.changeText(screen.getByLabelText("Email address"), "  ada@example.com ");
    await fireEvent.changeText(screen.getByLabelText("Password"), "secret-123");
    await fireEvent.press(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith("  ada@example.com ", "secret-123"));
  });

  it("shows Firebase's refusal in the web's wording", async () => {
    mockSignIn.mockRejectedValue({ code: "auth/invalid-credential", message: "Firebase: Error" });
    await render(<LoginScreen />);
    await fireEvent.changeText(screen.getByLabelText("Email address"), "ada@example.com");
    await fireEvent.changeText(screen.getByLabelText("Password"), "wrong");
    await fireEvent.press(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Incorrect email or password.")).toBeTruthy();
  });
});
