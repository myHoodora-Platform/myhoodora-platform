import type { PushMessage, PushOutcome, PushProvider, PushReceipt } from "./providers";

/** Expo accepts at most 100 messages per request. */
const BATCH = 100;
const REQUEST_TIMEOUT_MS = 10_000;
const SEND_URL = "https://exp.host/--/api/v2/push/send";
const RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
/** Expo answers for at most 1,000 tickets per request; a smaller page keeps the reply small. */
const RECEIPTS_BATCH = 300;
const EXPO_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;

interface ExpoTicket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

/**
 * Expo's push service (https://docs.expo.dev/push-notifications/sending-notifications/). One API for
 * Android (FCM) and iOS (APNs); the platform credentials live with the app's EAS project, not here.
 * With "enhanced push security" on in the Expo project, EXPO_ACCESS_TOKEN must be set.
 *
 * A ticket says Expo took the message; a receipt, ready some minutes later and kept a day, says whether
 * Apple or Google did. DeviceNotRegistered in either is reported so the token is dropped.
 */
export class ExpoPushAdapter implements PushProvider {
  readonly name = "expo";

  constructor(
    private readonly accessToken?: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  accepts(token: string): boolean {
    return EXPO_TOKEN.test(token);
  }

  async send(messages: PushMessage[]): Promise<PushOutcome[]> {
    const outcomes: PushOutcome[] = [];
    for (let i = 0; i < messages.length; i += BATCH) outcomes.push(...(await this.sendBatch(messages.slice(i, i + BATCH))));
    return outcomes;
  }

  async receipts(ticketIds: string[]): Promise<Map<string, PushReceipt>> {
    const out = new Map<string, PushReceipt>();
    for (let i = 0; i < ticketIds.length; i += RECEIPTS_BATCH) {
      const response = await this.fetchImpl(RECEIPTS_URL, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", ...(this.accessToken && { Authorization: `Bearer ${this.accessToken}` }) },
        body: JSON.stringify({ ids: ticketIds.slice(i, i + RECEIPTS_BATCH) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Expo receipts: HTTP ${response.status}`);
      const body = (await response.json().catch(() => null)) as { data?: Record<string, ExpoTicket> } | null;
      for (const [id, r] of Object.entries(body?.data ?? {})) {
        out.set(id, r.status === "ok" ? { ok: true } : { ok: false, unregistered: r.details?.error === "DeviceNotRegistered", error: r.details?.error ?? r.message ?? "error" });
      }
    }
    return out;
  }

  private async sendBatch(batch: PushMessage[]): Promise<PushOutcome[]> {
    const failAll = (error: string): PushOutcome[] => batch.map(() => ({ ok: false, unregistered: false, error }));
    let response: Response;
    try {
      response = await this.fetchImpl(SEND_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(this.accessToken && { Authorization: `Bearer ${this.accessToken}` }),
        },
        body: JSON.stringify(batch.map((m) => ({ to: m.token, title: m.title, body: m.body, data: m.data, sound: "default", priority: "high", ...(m.image && { richContent: { image: m.image } }) }))),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      return failAll(`request failed: ${(err as Error).message}`);
    }
    if (!response.ok) return failAll(`HTTP ${response.status}`);
    const body = (await response.json().catch(() => null)) as { data?: ExpoTicket[] } | null;
    const tickets = body?.data;
    if (!Array.isArray(tickets) || tickets.length !== batch.length) return failAll("unexpected response");
    return tickets.map((t) =>
      t.status === "ok" ? { ok: true, ...(t.id && { ticketId: t.id }) } : { ok: false, unregistered: t.details?.error === "DeviceNotRegistered", error: t.details?.error ?? t.message ?? "error" },
    );
  }
}
