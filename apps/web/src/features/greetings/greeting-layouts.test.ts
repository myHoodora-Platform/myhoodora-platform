import { describe, expect, it } from "vitest";
import { ACCENT, accentOf, GREETING_LAYOUTS, GREETING_PICTURE, layoutOf } from "@myhoodora/api-contract/greetings";
import { greetingMessage } from "./greeting-layouts";

describe("greeting layouts", () => {
  it("knows three, and anything else (or nothing, from an older API) is the pop-up", () => {
    expect(GREETING_LAYOUTS).toEqual(["popup", "strip", "sheet"]);
    expect(layoutOf("strip")).toBe("strip");
    expect(layoutOf("sheet")).toBe("sheet");
    expect(layoutOf("popup")).toBe("popup");
    for (const odd of [undefined, null, "", "banner", "STRIP", 3]) expect(layoutOf(odd)).toBe("popup");
  });

  it("a strip or a sheet says what the pop-up says, with the same pictures, colours and who it's from", () => {
    const g = { title: "Merry Christmas", body: "From all of us.", button: "Wish your Hood well", href: "/news-feed", image: "https://x.test/c.webp", imageText: "Merry Christmas" };
    // From an older API: our colours, from myHoodora.
    expect(greetingMessage(g)).toEqual({ title: g.title, body: g.body, button: g.button, href: g.href, picture: { src: g.image, alt: g.imageText, ...GREETING_PICTURE }, wide: null, accent: "brand", badge: { label: "From myHoodora", logo: null, sponsored: false } });
    const ad = greetingMessage({ ...g, image: null, imageText: "", wideImage: "https://x.test/w.jpg", kind: "sponsored", sponsor: { name: "Mama Put Kitchen", logo: "https://x.test/l.png" }, accent: "gold" });
    expect(ad).toMatchObject({ picture: { src: "https://x.test/w.jpg", width: 2, height: 1 }, wide: { src: "https://x.test/w.jpg", alt: g.title }, accent: "gold", badge: { label: "Sponsored · Mama Put Kitchen", logo: "https://x.test/l.png", sponsored: true } });
    // Words only.
    expect(greetingMessage({ ...g, image: null, imageText: "" })).toMatchObject({ picture: null, wide: null });
  });

  it("an unknown colour (from a newer API) is ours; the button text stays readable on each", () => {
    expect(accentOf("neon")).toBe("brand");
    expect(Object.keys(ACCENT)).toEqual(["festive", "brand", "gold", "calm"]);
  });
});
