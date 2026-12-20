import { LINK_PAGE_FETCHER, type FetchedPage, type LinkPageFetcher } from "../src/links/link-page-fetcher.port";
import { createTestApp, type TestApp } from "./helpers/app";
jest.mock("../src/config/firebase.config", () => jest.requireActual("./helpers/firebase-mock").firebaseMock);

const head = (title: string, extra = "") => `<html><head><title>${title}</title>${extra}</head><body></body></html>`;

/** Pages by address, standing in for the internet; counts every fetch. */
class FakeWeb implements LinkPageFetcher {
  readonly fetched: string[] = [];
  pages = new Map<string, FetchedPage>([
    ["https://lagosfoods.ng/menu", { url: "https://lagosfoods.ng/menu", html: head("Lagos Foods menu", `<meta property="og:image" content="/jollof.jpg"><meta property="og:site_name" content="Lagos Foods"><meta property="og:description" content="Jollof by 2pm">`) }],
    ["https://slow.ng/", { url: "https://slow.ng/", html: head("Slow site") }],
    ["https://short.ly/x", { url: "https://scam.ng/win", html: head("You won!") }],
  ]);
  delayMs = 0;
  async fetchPage(url: string) {
    this.fetched.push(url);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    return this.pages.get(url) ?? null;
  }
}

/**
 * Link preview cards (contract §1, "Link preview cards"): the composer asks for the card while the author
 * types, the post keeps a copy, the author can remove it, and admins' blocked sites get no card and no post.
 */
describe("Link previews", () => {
  let t: TestApp;
  const web = new FakeWeb();
  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 50 && !(await check()); i++) await new Promise((r) => setTimeout(r, 50));
  };

  beforeAll(async () => {
    t = await createTestApp((b) => b.overrideProvider(LINK_PAGE_FETCHER).useValue(web));
    const hood = await t.hood();
    await t.member("ada", hood);
    await t.member("bola", hood);
    await t.member("links-admin", hood, { role: "admin" });
  });
  afterAll(() => t.close());
  beforeEach(() => t.resetThrottle());

  it("shows the composer the card, fetched once however often it's asked for", async () => {
    const res = await t.http.get("/api/links/preview").query({ url: "lagosfoods.ng/menu?utm_source=wa#top" }).set(t.auth("ada")).expect(200);
    expect(res.body.preview).toEqual({
      url: "https://lagosfoods.ng/menu?utm_source=wa#top",
      site: "lagosfoods.ng",
      siteName: "Lagos Foods",
      title: "Lagos Foods menu",
      description: "Jollof by 2pm",
      image: "https://lagosfoods.ng/jollof.jpg",
    });
    await t.http.get("/api/links/preview").query({ url: "https://lagosfoods.ng/menu" }).set(t.auth("bola")).expect(200);
    expect(web.fetched.filter((u) => u === "https://lagosfoods.ng/menu")).toHaveLength(1);
    expect((await t.http.get("/api/links/preview").query({ url: "https://nothing.ng/" }).set(t.auth("ada")).expect(200)).body).toEqual({ preview: null });
    await t.http.get("/api/links/preview").query({ url: "not a link" }).set(t.auth("ada")).expect(400);
    await t.http.get("/api/links/preview").query({ url: "https://lagosfoods.ng/menu" }).expect(401);
  });

  it("puts the card on the post, for every reader", async () => {
    const post = (await t.http.post("/api/posts").set(t.auth("ada")).send({ message: "Lunch from lagosfoods.ng/menu is lovely" }).expect(201)).body;
    expect(post.linkPreview).toMatchObject({ url: "https://lagosfoods.ng/menu", site: "lagosfoods.ng", title: "Lagos Foods menu" });
    const seen = (await t.http.get(`/api/posts/${post._id}`).set(t.auth("bola")).expect(200)).body;
    expect(seen.linkPreview.title).toBe("Lagos Foods menu");
  });

  it("never makes a post wait for a slow site: the card arrives a moment later", async () => {
    web.delayMs = 300;
    const post = (await t.http.post("/api/posts").set(t.auth("ada")).send({ message: "Look at https://slow.ng/" }).expect(201)).body;
    expect(post.linkPreview).toBeUndefined();
    let card: unknown;
    await until(async () => Boolean((card = (await t.http.get(`/api/posts/${post._id}`).set(t.auth("bola"))).body.linkPreview)));
    expect(card).toMatchObject({ title: "Slow site" });
    web.delayMs = 0;
  });

  it("lets the author post without the card, remove it later, and bring it back", async () => {
    const without = (await t.http.post("/api/posts").set(t.auth("ada")).send({ message: "lagosfoods.ng/menu", linkPreview: false }).expect(201)).body;
    expect(without.linkPreview).toBeUndefined();

    const post = (await t.http.post("/api/posts").set(t.auth("ada")).send({ message: "Try lagosfoods.ng/menu" }).expect(201)).body;
    await t.http.patch(`/api/posts/${post._id}`).set(t.auth("bola")).send({ linkPreview: false }).expect(403);
    const removed = (await t.http.patch(`/api/posts/${post._id}`).set(t.auth("ada")).send({ linkPreview: false }).expect(200)).body;
    expect(removed.linkPreview).toBeUndefined();
    expect(removed.editedAt).toBeNull();
    // Removed stays removed through an edit of the text.
    const edited = (await t.http.patch(`/api/posts/${post._id}`).set(t.auth("ada")).send({ message: "Really, try lagosfoods.ng/menu" }).expect(200)).body;
    expect(edited.linkPreview).toBeUndefined();
    const back = (await t.http.patch(`/api/posts/${post._id}`).set(t.auth("ada")).send({ linkPreview: true }).expect(200)).body;
    expect(back.linkPreview.title).toBe("Lagos Foods menu");
    // Editing the link away takes the card with it.
    const noLink = (await t.http.patch(`/api/posts/${post._id}`).set(t.auth("ada")).send({ message: "Never mind" }).expect(200)).body;
    expect(noLink.linkPreview).toBeUndefined();
  });

  it("gives posts with photos no card", async () => {
    const post = (await t.http.post("/api/posts").set(t.auth("ada")).send({ message: "lagosfoods.ng/menu", mediaUrls: ["https://res.cloudinary.com/demo/image/upload/v1/x.jpg"] }).expect(201)).body;
    expect(post.linkPreview).toBeUndefined();
  });

  it("blocked sites: refused in posts, comments and messages, and their cards disappear", async () => {
    const card = (await t.http.post("/api/posts").set(t.auth("ada")).send({ message: "Food at lagosfoods.ng/menu" }).expect(201)).body;
    const saved = await t.http.patch("/api/admin/settings").set(t.auth("links-admin")).send({ blockedSites: ["https://www.LagosFoods.ng/menu", "scam.ng", "not a site", "scam.ng"] }).expect(200);
    expect(saved.body.blockedSites).toEqual(["lagosfoods.ng", "scam.ng"]);

    const refused = (await t.http.post("/api/posts").set(t.auth("ada")).send({ message: "Prizes at win.scam.ng today" }).expect(400)).body;
    expect(JSON.stringify(refused.message)).toContain("Links to win.scam.ng aren't allowed on myHoodora");
    await t.http.post(`/api/posts/${card._id}/comments`).set(t.auth("bola")).send({ content: "see scam.ng" }).expect(400);
    const convo = (await t.http.post("/api/conversations").set(t.auth("ada")).send({ recipientUid: "bola" }).expect(201)).body._id;
    await t.http.post(`/api/conversations/${convo}/messages`).set(t.auth("ada")).send({ body: "https://scam.ng/claim" }).expect(400);

    // The card already posted goes at once; a link that redirects to a blocked site never gets one.
    expect((await t.http.get(`/api/posts/${card._id}`).set(t.auth("bola")).expect(200)).body.linkPreview).toBeUndefined();
    expect((await t.http.get("/api/links/preview").query({ url: "https://short.ly/x" }).set(t.auth("ada")).expect(200)).body.preview).toBeNull();

    await t.http.patch("/api/admin/settings").set(t.auth("ada")).send({ blockedSites: [] }).expect(403);
    await t.http.patch("/api/admin/settings").set(t.auth("links-admin")).send({ blockedSites: [] }).expect(200);
    expect((await t.http.get(`/api/posts/${card._id}`).set(t.auth("bola")).expect(200)).body.linkPreview.title).toBe("Lagos Foods menu");
  });
});
