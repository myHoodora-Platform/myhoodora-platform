import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { RewardOutcomeView, RewardPlayView } from "@myhoodora/api-contract/rewards";
import { GiftBoxes, ScratchCard, Wheel } from "../reveal-formats";

// Reanimated doesn't run under Jest: a plain View, and animations that finish at once.
jest.mock("react-native-reanimated", () => {
  const { View } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: { View },
    Easing: { bezier: () => () => 0 },
    runOnJS: (f: (...a: unknown[]) => void) => f,
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withSpring: (v: number) => v,
    withTiming: (v: number, _c: unknown, done?: (f: boolean) => void) => (done?.(true), v),
  };
});
jest.mock("@/shared/hooks/use-reduced-motion", () => ({ useReducedMotion: () => false }));

const outcomes: RewardOutcomeView[] = [
  { key: "badge_credit", label: "Badge boost", description: "A step towards a badge.", kind: "no_prize" },
  { key: "streak_shield", label: "Streak shield", description: "One missed day forgiven.", kind: "no_prize" },
];
const play: RewardPlayView = { id: "p1", format: "wheel", day: "2026-12-20", playedAt: "2026-12-20T10:00:00Z", outcome: outcomes[1]! };

describe("festive reveal formats", () => {
  it("the wheel asks the server, then lands on what it picked", async () => {
    const reveal = jest.fn().mockResolvedValue(play);
    const onDone = jest.fn();
    await render(<Wheel outcomes={outcomes} reveal={reveal} onDone={onDone} />);
    await fireEvent.press(screen.getByRole("button", { name: "Spin" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(play));
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("the wheel stays put when the server refuses", async () => {
    const onDone = jest.fn();
    await render(<Wheel outcomes={outcomes} reveal={jest.fn().mockResolvedValue(null)} onDone={onDone} />);
    await fireEvent.press(screen.getByRole("button", { name: "Spin" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Spin" })).toBeEnabled());
    expect(onDone).not.toHaveBeenCalled();
  });

  it("the scratch card shows the server's result under the tiles", async () => {
    jest.useFakeTimers();
    const onDone = jest.fn();
    await render(<ScratchCard outcomes={outcomes} reveal={jest.fn().mockResolvedValue(play)} onDone={onDone} />);
    await fireEvent.press(screen.getByRole("button", { name: "Reveal it all at once" }));
    expect(await screen.findByText("Streak shield")).toBeTruthy();
    jest.runAllTimers();
    expect(onDone).toHaveBeenCalledWith(play);
    jest.useRealTimers();
  });

  it("a gift box opens once, and the others can't be picked", async () => {
    jest.useFakeTimers();
    const reveal = jest.fn().mockResolvedValue(play);
    const onDone = jest.fn();
    await render(<GiftBoxes outcomes={outcomes} reveal={reveal} onDone={onDone} />);
    await fireEvent.press(screen.getByRole("button", { name: "Box 2" }));
    await fireEvent.press(screen.getByRole("button", { name: "Box 3" }));
    jest.runAllTimers();
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(play);
    jest.useRealTimers();
  });
});
