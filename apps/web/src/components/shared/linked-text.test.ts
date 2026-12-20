import { describe, expect, it } from "vitest";
import { clampParts, firstLink, linkParts } from "@myhoodora/api-contract/links";

const links = (s: string) => linkParts(s).filter((p) => p.href).map((p) => [p.text, p.href]);

describe("links in what people write", () => {
  it("finds https, www and bare names, without the sentence's punctuation", () => {
    expect(links("See https://lagosfoods.ng/menu?x=1. Thanks!")).toEqual([["https://lagosfoods.ng/menu?x=1", "https://lagosfoods.ng/menu?x=1"]]);
    expect(links("Visit www.myhoodora.com, or lagosfoods.ng/order (open now)")).toEqual([
      ["www.myhoodora.com", "https://www.myhoodora.com/"],
      ["lagosfoods.ng/order", "https://lagosfoods.ng/order"],
    ]);
    expect(links("(see https://en.wikipedia.org/wiki/Lagos_(state)) ok")).toEqual([["https://en.wikipedia.org/wiki/Lagos_(state)", "https://en.wikipedia.org/wiki/Lagos_(state)"]]);
    expect(links("bit.ly/abc")).toEqual([["bit.ly/abc", "https://bit.ly/abc"]]);
  });

  it("leaves emails, abbreviations, file names, numbers and other schemes as text", () => {
    for (const s of ["email ade@gmail.com please", "e.g. 1.5 litres, Mr.Ola", "file.txt and notes.pdf", "javascript:alert(1)", "ftp://x.com", "https://user:pw@evil.com"]) expect(links(s)).toEqual([]);
  });

  it("gives back the text exactly, and the first link for a preview", () => {
    const s = "Gate code changed 🔐 www.a.com and https://b.ng/x, ok?";
    expect(linkParts(s).map((p) => p.text).join("")).toBe(s);
    expect(firstLink(s)).toBe("https://www.a.com/");
    expect(firstLink("no links here")).toBeNull();
  });

  it("never cuts a link in half for 'see more'", () => {
    expect(clampParts(linkParts("abc https://example.com/long def"), 10)).toEqual({ parts: [{ text: "abc" }], clipped: true });
    expect(clampParts(linkParts("abc https://example.com def"), 100).clipped).toBe(false);
    expect(clampParts(linkParts("hello world"), 5)).toEqual({ parts: [{ text: "hello" }], clipped: true });
  });
});
