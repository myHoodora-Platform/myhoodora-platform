import { WebPushError } from "web-push";
import type { PushMessage, PushOutcome, PushProvider } from "./providers";
import { parseWebSubscription, RoutingPushProvider, WebPushAdapter, webPushPayload } from "./web-push.adapter";

const KEYS = { publicKey: "test-public", privateKey: "test-private", subject: "mailto:hello@example.com" };
const sub = (endpoint = "https://fcm.googleapis.com/fcm/send/abc") => JSON.stringify({ endpoint, expirationTime: null, keys: { p256dh: "p256", auth: "auth" } });
const msg = (token: string, title = "Hello"): PushMessage => ({ token, title, body: "Body", data: { href: "/p/1", pushId: "x" } });

describe("web push subscriptions", () => {
  it("reads a browser's subscription and refuses anything else", () => {
    expect(parseWebSubscription(sub())).toEqual({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "p256", auth: "auth" } });
    expect(parseWebSubscription("ExponentPushToken[abc]")).toBeNull();
    expect(parseWebSubscription(sub("http://insecure.example/x"))).toBeNull();
    expect(parseWebSubscription(JSON.stringify({ endpoint: "https://a.example" }))).toBeNull();
    expect(parseWebSubscription("{not json")).toBeNull();
    expect(parseWebSubscription(sub(`https://a.example/${"x".repeat(1_600)}`))).toBeNull();
  });

  it("carries what the service worker shows and where a tap goes", () => {
    expect(JSON.parse(webPushPayload(msg(sub())))).toEqual({ title: "Hello", body: "Body", data: { href: "/p/1", pushId: "x" } });
  });
});

describe("WebPushAdapter", () => {
  it("sends with the VAPID keys and reports dropped subscriptions as dead", async () => {
    const calls: { endpoint: string; options: unknown }[] = [];
    const adapter = new WebPushAdapter(KEYS, async (s, _payload, options) => {
      calls.push({ endpoint: s.endpoint, options });
      if (s.endpoint.endsWith("/gone")) throw new WebPushError("Gone", 410, {}, "", s.endpoint);
      if (s.endpoint.endsWith("/busy")) throw new WebPushError("Busy", 503, {}, "", s.endpoint);
      return {};
    });
    const out = await adapter.send([msg(sub()), msg(sub("https://a.example/gone")), msg(sub("https://a.example/busy")), msg("not-a-subscription")]);
    expect(out).toEqual([
      { ok: true },
      { ok: false, unregistered: true, error: "Gone (410)" },
      { ok: false, unregistered: false, error: "HTTP 503" },
      { ok: false, unregistered: true, error: "NotASubscription" },
    ]);
    expect(calls[0]!.options).toMatchObject({ TTL: 86_400, vapidDetails: { subject: KEYS.subject, publicKey: KEYS.publicKey, privateKey: KEYS.privateKey } });
    expect(calls).toHaveLength(3);
  });
});

describe("RoutingPushProvider", () => {
  const fake = (name: string, prefix: string): PushProvider & { got: string[] } => {
    const got: string[] = [];
    return {
      name,
      got,
      accepts: (t) => t.startsWith(prefix),
      send: async (ms): Promise<PushOutcome[]> => ms.map((m) => (got.push(m.token), { ok: true, ticketId: `${name}:${m.token}` })),
      receipts: async (ids) => new Map(ids.filter((id) => id.startsWith(`${name}:`)).map((id) => [id, { ok: true } as const])),
    };
  };

  it("sends each token to the service that takes it, and keeps the order", async () => {
    const a = fake("expo", "Expo");
    const b = fake("web", "{");
    const router = new RoutingPushProvider([a, b]);
    expect(router.name).toBe("expo+web");
    expect(router.accepts("ExpoPushToken[1]")).toBe(true);
    expect(router.accepts("nope")).toBe(false);
    const out = await router.send([msg("{1"), msg("ExpoPushToken[2]"), msg("nope"), msg("{3")]);
    expect(out.map((o) => (o.ok ? o.ticketId : o.error))).toEqual(["web:{1", "expo:ExpoPushToken[2]", "NoProvider", "web:{3"]);
    expect(a.got).toEqual(["ExpoPushToken[2]"]);
    expect(b.got).toEqual(["{1", "{3"]);
    expect([...(await router.receipts(["expo:ExpoPushToken[2]", "web:{1"])).keys()]).toEqual(["expo:ExpoPushToken[2]", "web:{1"]);
  });
});
