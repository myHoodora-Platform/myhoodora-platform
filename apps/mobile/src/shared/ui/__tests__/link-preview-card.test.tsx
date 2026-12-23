import { fireEvent, render, screen } from "@testing-library/react-native";
import { LinkPreviewCard } from "../link-preview-card";
import { openLink } from "../linked-text";

jest.mock("../linked-text", () => ({ openLink: jest.fn() }));

const preview = { url: "https://lagosfoods.ng/menu", site: "lagosfoods.ng", title: "Lagos Foods menu", description: "Jollof by 2pm", image: "https://lagosfoods.ng/j.jpg" };

describe("LinkPreviewCard", () => {
  it("always names the site, and opens the link when tapped", async () => {
    await render(<LinkPreviewCard preview={preview} />);
    expect(screen.getByText("LAGOSFOODS.NG")).toBeTruthy();
    expect(screen.getByText("Jollof by 2pm")).toBeTruthy();
    expect(screen.queryByLabelText("Remove link preview")).toBeNull();
    await fireEvent.press(screen.getByRole("link"));
    expect(openLink).toHaveBeenCalledWith("https://lagosfoods.ng/menu");
  });

  it("has a ✕ in the composer that removes it", async () => {
    const onRemove = jest.fn();
    await render(<LinkPreviewCard preview={{ ...preview, image: undefined, description: undefined }} onRemove={onRemove} />);
    await fireEvent.press(screen.getByLabelText("Remove link preview"));
    expect(onRemove).toHaveBeenCalled();
  });
});
