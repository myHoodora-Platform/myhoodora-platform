import { describe, expect, it } from "vitest";
import { deadTarget } from "./usage";

/** Just enough of an element: its tag and which wrappers it sits in. */
function el(tag: string, inside: Record<string, { area?: string }> = {}): Element {
  return {
    tagName: tag.toUpperCase(),
    closest: (sel: string) => {
      const hit = inside[sel];
      return hit ? ({ getAttribute: (a: string) => (a === "data-area" ? (hit.area ?? null) : null) } as unknown as Element) : null;
    },
  } as unknown as Element;
}

describe("deadTarget: what a tap that did nothing landed on, never its words", () => {
  it("says the kind of thing and where it sits", () => {
    expect(deadTarget(el("img", { "[data-area]": { area: "post" } }))).toBe("photo in post");
    expect(deadTarget(el("h2", { header: {} }))).toBe("heading in top bar");
    expect(deadTarget(el("span", { "[role=dialog]": {}, main: {} }))).toBe("text in popup");
    expect(deadTarget(el("div", { main: {} }))).toBe("empty space in page");
    expect(deadTarget(el("svg"))).toBe("icon");
  });
  it("copes with nothing to go on", () => {
    expect(deadTarget(null)).toBe("empty space");
  });
});
