import { blockedSiteOf, findLinks, firstBlockedLink, firstLink, normaliseSite, siteOf } from "./find-links";
import { parsePage, tidy } from "./open-graph";
import { isPublicAddress } from "./public-address";

describe("links in text (mirror of the contract's finder)", () => {
  it("finds links as people write them, not emails or numbers", () => {
    expect(findLinks("Menu at lagosfoods.ng/menu, or www.jumia.com.ng! Email ade@gmail.com, price 1.5")).toEqual(["https://lagosfoods.ng/menu", "https://www.jumia.com.ng/"]);
    expect(firstLink("see (https://example.com/a_(b)) ok")).toBe("https://example.com/a_(b)");
    expect(firstLink("nothing here e.g. this")).toBeNull();
  });

  it("names the site without www and in lower case", () => {
    expect(siteOf("https://WWW.Jumia.com.ng/x?y")).toBe("jumia.com.ng");
  });

  it("keeps an admin's blocked site as a bare name, whatever they pasted", () => {
    expect(normaliseSite(" https://www.Scam.ng/win?x=1 ")).toBe("scam.ng");
    expect(normaliseSite("*.scam.ng")).toBe("scam.ng");
    expect(normaliseSite("bit.ly")).toBe("bit.ly");
    expect(normaliseSite("not a site")).toBeNull();
    expect(normaliseSite("localhost")).toBeNull();
  });

  it("blocks the site and everything under it, never a look-alike", () => {
    const sites = ["scam.ng"];
    expect(blockedSiteOf("https://scam.ng/a", sites)).toBe("scam.ng");
    expect(blockedSiteOf("https://win.scam.ng/a", sites)).toBe("scam.ng");
    expect(blockedSiteOf("https://notscam.ng/a", sites)).toBeNull();
    expect(blockedSiteOf("https://scam.ng.example.com/", sites)).toBeNull();
    expect(firstBlockedLink("Free money at lagos.ng and WIN.scam.ng/now", sites)).toBe("https://win.scam.ng/now");
    expect(firstBlockedLink("Free money at lagos.ng", sites)).toBeNull();
  });
});

describe("public addresses (what a link preview may connect to)", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "localhost", ""])(
    "refuses %s",
    (ip) => expect(isPublicAddress(ip)).toBe(false),
  );
  it.each(["8.8.8.8", "102.89.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("allows %s", (ip) => expect(isPublicAddress(ip)).toBe(true));
});

describe("reading a page for its card", () => {
  const page = (head: string) => `<!doctype html><html><head>${head}</head><body><h1>Ignored</h1><meta property="og:title" content="From the body"></body></html>`;

  it("prefers Open Graph, then Twitter, then the plain title", () => {
    expect(
      parsePage(
        page(`<title>Plain</title><meta name="twitter:title" content="Tweet"><meta content="Jollof &amp; Chicken &#8211; ₦3,500" property="og:title">
        <meta property="og:description" content="Order by 2pm"><meta property="og:image" content="/img/jollof.jpg"><meta property="og:site_name" content="Lagos Foods">`),
        "https://lagosfoods.ng/menu",
      ),
    ).toEqual({ title: "Jollof & Chicken – ₦3,500", description: "Order by 2pm", image: "https://lagosfoods.ng/img/jollof.jpg", siteName: "Lagos Foods" });
    expect(parsePage(page(`<title> Just a\n title </title><meta name="description" content="Words">`), "https://a.ng/")).toEqual({ title: "Just a title", description: "Words" });
  });

  it("gives nothing for a page without a title, and never reads the body or scripts", () => {
    expect(parsePage(page(`<script>var t = '<title>Not me</title>'</script>`), "https://a.ng/")).toBeNull();
    expect(parsePage(page(`<!-- <title>Hidden</title> -->`), "https://a.ng/")).toBeNull();
  });

  it("only keeps https pictures (an http one is asked for over https), never a data: or javascript: one", () => {
    expect(parsePage(page(`<title>T</title><meta property="og:image" content="http://cdn.a.ng/p.jpg">`), "https://a.ng/")?.image).toBe("https://cdn.a.ng/p.jpg");
    expect(parsePage(page(`<title>T</title><meta property="og:image" content="javascript:alert(1)">`), "https://a.ng/")?.image).toBeUndefined();
    expect(parsePage(page(`<title>T</title><meta property="og:image" content="data:image/png;base64,AAAA">`), "https://a.ng/")?.image).toBeUndefined();
  });

  it("cuts long words at a word, and drops a description that only repeats the title", () => {
    expect(tidy("word ".repeat(60), 40)).toMatch(/^(word ){6}word…$/);
    expect(parsePage(page(`<title>Same</title><meta name="description" content="Same">`), "https://a.ng/")).toEqual({ title: "Same" });
  });
});
