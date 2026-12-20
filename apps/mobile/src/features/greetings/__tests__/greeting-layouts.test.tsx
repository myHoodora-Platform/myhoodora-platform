import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import type { Greeting } from "@myhoodora/api-contract/greetings";
import { FestiveSheet, FestiveStrip, greetingMessage, showGreetingStrip, useGreetingStrip } from "../greeting-layouts";
// The shared sheet's motion (Reanimated, gestures) doesn't run under Jest; its contents are what's checked here.
jest.mock("react-native-gesture-handler", () => ({ GestureHandlerRootView: jest.requireActual("react-native").View }));
jest.mock("@/shared/ui/bottom-sheet", () => ({
  BottomSheet: ({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) => (
    <>
      {children}
      {footer}
    </>
  ),
}));

const greeting = {
  key: "christmas-2026",
  title: "Merry Christmas",
  body: "From all of us at myHoodora.",
  button: "Wish your Hood well",
  href: "/news-feed",
  image: "https://x.test/c.webp",
  imageText: "Merry Christmas",
  layout: "strip",
} as Greeting;

describe("greeting layouts", () => {
  it("the strip: its words, a press to go, and a close of its own", async () => {
    const onPress = jest.fn();
    const onClose = jest.fn();
    await render(<FestiveStrip message={greetingMessage(greeting)} onPress={onPress} onClose={onClose} />);
    expect(screen.getByText("Merry Christmas")).toBeTruthy();
    expect(screen.getByText("Wish your Hood well")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Close Merry Christmas" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: /Wish your Hood well$/ }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("the sheet: the same words and its button", async () => {
    const onPress = jest.fn();
    const onClose = jest.fn();
    await render(<FestiveSheet message={greetingMessage(greeting)} onPress={onPress} onClose={onClose} />);
    expect(screen.getByText("From all of us at myHoodora.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Wish your Hood well" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("words only: a band in its colours, who it's from, and Not now closes it", async () => {
    const onPress = jest.fn();
    const onClose = jest.fn();
    await render(<FestiveSheet message={greetingMessage({ ...greeting, image: null, accent: "calm" })} onPress={onPress} onClose={onClose} />);
    expect(screen.getByText("From myHoodora")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Not now" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  it("a sponsor's: labelled as theirs, on the strip too", async () => {
    const message = greetingMessage({ ...greeting, kind: "sponsored", sponsor: { name: "Mama Put Kitchen", logo: null } });
    await render(<FestiveStrip message={message} onPress={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByText("SPONSORED · MAMA PUT KITCHEN")).toBeTruthy();
  });

  it("hands a strip greeting to the feed, and takes it back when it's closed", async () => {
    function Feed() {
      const strip = useGreetingStrip();
      return <Text>{strip ? strip.greeting.title : "nothing"}</Text>;
    }
    await render(<Feed />);
    expect(screen.getByText("nothing")).toBeTruthy();
    await act(async () => showGreetingStrip({ greeting, onClose: jest.fn(), onPress: jest.fn() }));
    expect(screen.getByText("Merry Christmas")).toBeTruthy();
    await act(async () => showGreetingStrip(null));
    expect(screen.getByText("nothing")).toBeTruthy();
  });
});
