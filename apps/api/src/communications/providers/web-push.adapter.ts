import webpush, { WebPushError, type PushSubscription } from "web-push";
import type { PushMessage, PushOutcome, PushProvider, PushReceipt } from "./providers";

/** Sent at once per batch: browsers' push services are fast, but a slow one shouldn't hold up the rest. */
const BATCH = 20;
const REQUEST_TIMEOUT_MS = 10_000;
/** A push the browser can't take within a day isn't worth showing any more. */
const TTL_SECONDS = 24 * 60 * 60;
/** A subscription is an endpoint URL and two short keys; anything much longer isn't one. */
const MAX_TOKEN_LENGTH = 1_500;

export interface WebPushKeys {
  publicKey: string;
  privateKey: string;
  /** "mailto:…" or an https URL: who browser push services can contact about these pushes. */
  subject: string;
}

/** The token a browser registers: its PushSubscription as JSON. Null if it isn't one. */
export function parseWebSubscription(token: string): PushSubscription | null {
  if (token.length > MAX_TOKEN_LENGTH || !token.startsWith("{")) return null;
  try {
    const s = JSON.parse(token) as Partial<PushSubscription>;
    if (typeof s.endpoint !== "string" || !s.endpoint.startsWith("https://")) return null;
    if (typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") return null;
    return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
  } catch {
    return null;
  }
}

/** What the website's service worker (apps/web/public/sw.js) reads from a push. */
export function webPushPayload(m: PushMessage): string {
  return JSON.stringify({ title: m.title, body: m.body, image: m.image, data: m.data ?? {} });
}

/**
 * Browser notifications for the website (Web Push with VAPID keys: RFC 8030 and 8292). Chrome, Edge,
 * Firefox and Android browsers; Safari on iPhone only once the site is added to the Home Screen.
 * 404 and 410 mean the browser dropped the subscription (site data cleared, permission removed), so the
 * token is reported as dead. There are no receipts: a push service that took the message is all we learn.
 */
export class WebPushAdapter implements PushProvider {
  readonly name = "web-push";

  constructor(
    private readonly keys: WebPushKeys,
    private readonly sender: (subscription: PushSubscription, payload: string, options: webpush.RequestOptions) => Promise<unknown> = (s, p, o) => webpush.sendNotification(s, p, o),
  ) {}

  accepts(token: string): boolean {
    return parseWebSubscription(token) !== null;
  }

  async send(messages: PushMessage[]): Promise<PushOutcome[]> {
    const outcomes: PushOutcome[] = [];
    for (let i = 0; i < messages.length; i += BATCH) outcomes.push(...(await Promise.all(messages.slice(i, i + BATCH).map((m) => this.sendOne(m)))));
    return outcomes;
  }

  private async sendOne(m: PushMessage): Promise<PushOutcome> {
    const subscription = parseWebSubscription(m.token);
    if (!subscription) return { ok: false, unregistered: true, error: "NotASubscription" };
    try {
      await this.sender(subscription, webPushPayload(m), {
        TTL: TTL_SECONDS,
        timeout: REQUEST_TIMEOUT_MS,
        vapidDetails: { subject: this.keys.subject, publicKey: this.keys.publicKey, privateKey: this.keys.privateKey },
      });
      return { ok: true };
    } catch (err) {
      const status = err instanceof WebPushError ? err.statusCode : undefined;
      if (status === 404 || status === 410) return { ok: false, unregistered: true, error: `Gone (${status})` };
      return { ok: false, unregistered: false, error: status ? `HTTP ${status}` : (err as Error).message };
    }
  }
}

/**
 * Several push services behind the one port: each token goes to the first provider that accepts it
 * (Expo tokens to Expo, browser subscriptions to web push), and outcomes come back in the order sent.
 */
export class RoutingPushProvider implements PushProvider {
  readonly name: string;

  constructor(private readonly providers: PushProvider[]) {
    this.name = providers.map((p) => p.name).join("+");
  }

  accepts(token: string): boolean {
    return this.providers.some((p) => p.accepts(token));
  }

  async send(messages: PushMessage[]): Promise<PushOutcome[]> {
    const outcomes: PushOutcome[] = new Array(messages.length);
    const groups = new Map<PushProvider, number[]>();
    messages.forEach((m, i) => {
      const p = this.providers.find((x) => x.accepts(m.token));
      if (!p) outcomes[i] = { ok: false, unregistered: true, error: "NoProvider" };
      else groups.set(p, [...(groups.get(p) ?? []), i]);
    });
    for (const [p, indexes] of groups) {
      const sent = await p.send(indexes.map((i) => messages[i]!));
      indexes.forEach((i, n) => (outcomes[i] = sent[n] ?? { ok: false, unregistered: false, error: "NoOutcome" }));
    }
    return outcomes;
  }

  async receipts(ticketIds: string[]): Promise<Map<string, PushReceipt>> {
    const out = new Map<string, PushReceipt>();
    for (const p of this.providers) if (p.receipts) for (const [k, v] of await p.receipts(ticketIds)) out.set(k, v);
    return out;
  }
}
