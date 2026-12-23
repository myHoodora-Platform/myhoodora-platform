import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SeeMoreText } from "../see-more-text";

/** What onTextLayout reports for the hidden full-text copy. */
async function layOut(lines: string[]) {
  const measure = screen.getByTestId("see-more-measure", { includeHiddenElements: true });
  await act(async () => fireEvent(measure, "textLayout", { nativeEvent: { lines: lines.map((text) => ({ text })) } }));
}

describe("SeeMoreText", () => {
  it("shows no 'See more' when the text fits", async () => {
    await render(<SeeMoreText id="a" text="Short" lines={5} />);
    await layOut(["Short"]);
    expect(screen.queryByText("See more")).toBeNull();
  });

  it("clamps when the rendered lines overflow, then opens in place and stays open", async () => {
    const lines = ["1\n", "2\n", "3\n", "4\n", "5\n", "6"];
    const view = await render(<SeeMoreText id="b" text={lines.join("")} lines={5} />);
    await layOut(lines);
    await fireEvent.press(screen.getByText("See more"));
    expect(screen.queryByText("See more")).toBeNull();
    expect(screen.getByText(lines.join(""))).toBeTruthy();

    // Scrolled away and back (remounted): still open.
    await view.rerender(<SeeMoreText key="remounted" id="b" text={lines.join("")} lines={5} />);
    expect(screen.queryByText("See more")).toBeNull();
  });

  it("opens the post instead for very long text", async () => {
    const open = jest.fn();
    const long = "word ".repeat(500);
    await render(<SeeMoreText id="c" text={long} lines={5} onOpenPost={open} />);
    await layOut(Array.from({ length: 40 }, () => "word word word word "));
    await fireEvent.press(screen.getByText("See more"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.getByText("See more")).toBeTruthy();
  });
});

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(() => Promise.resolve({ type: "opened" })) }));

describe("links in post text", () => {
  it("makes links tappable and opens them in the in-app browser", async () => {
    const WebBrowser = jest.requireMock("expo-web-browser") as { openBrowserAsync: jest.Mock };
    await render(<SeeMoreText id="links-1" text="Menu at lagosfoods.ng/menu. Call ade@gmail.com" lines={5} />);
    await layOut(["Menu at lagosfoods.ng/menu. Call ade@gmail.com"]);
    const link = screen.getByRole("link", { name: "lagosfoods.ng/menu" });
    await fireEvent.press(link);
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://lagosfoods.ng/menu");
    // The email address stays text.
    expect(screen.queryByRole("link", { name: /gmail/ })).toBeNull();
  });

  it("never shows half a link when the text is clamped", async () => {
    const text = "Line one\nLine two\nSee https://example.com/a-very-long-path here\nmore";
    await render(<SeeMoreText id="links-2" text={text} lines={2} />);
    // The clamp lands in the middle of the link.
    await layOut(["Line one\n", "Line two\nSee https://exam", "ple.com/a-very-long-path here\n", "more"]);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("See more")).toBeTruthy();
  });
});
