import { NO_ASKS, type AskMoment, type AskState } from "@myhoodora/api-contract/push";
import type { User } from "firebase/auth";
import { apiFetch } from "../api/client";
import { getAppConfig } from "../api/app-config";
import { USE_MOCKS } from "../api/config";

/**
 * Browser notifications on the website (contract §60). The browser's PushSubscription, as JSON, is this
 * browser's token in `PUT /push/devices` (platform "web"), next to the app's phones. Nothing is asked of
 * the browser here unprompted: asking is notification-ask.tsx's job, at good moments.
 */
export type BrowserPermission = "granted" | "denied" | "undetermined" | "unsupported";

const TOKEN_KEY = "mh-web-push-token";
const ASK_KEY = "mh-push-ask.v1";

export function browserSupportsPush(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
}

/** The website's key, or null while the API has browser notifications off. */
async function serverKey(): Promise<string | null> {
  if (USE_MOCKS) return null;
  return (await getAppConfig())?.webPushKey ?? null;
}

export async function browserPermission(): Promise<BrowserPermission> {
  if (!browserSupportsPush() || !(await serverKey())) return "unsupported";
  const p = Notification.permission;
  return p === "granted" ? "granted" : p === "denied" ? "denied" : "undetermined";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Subscribes (if allowed) and tells the API; safe to call on every visit. Never prompts. */
export async function registerBrowserPush(user: User): Promise<boolean> {
  const key = await serverKey();
  if (!key || !browserSupportsPush() || Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  const token = JSON.stringify(sub.toJSON());
  await apiFetch<void>(user, "/push/devices", { method: "PUT", json: { token, platform: "web" } });
  localStorage.setItem(TOKEN_KEY, token);
  return true;
}

/** Asks the browser (it shows its own prompt), then registers. */
export async function enableBrowserPush(user: User): Promise<BrowserPermission> {
  if (!browserSupportsPush()) return "unsupported";
  const result = await Notification.requestPermission();
  if (result === "granted") await registerBrowserPush(user);
  return result === "granted" ? "granted" : result === "denied" ? "denied" : "undetermined";
}

/** Signing out of this browser: stop its notifications for this person. */
export async function unregisterBrowserPush(user: User): Promise<void> {
  if (typeof window === "undefined") return;
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  localStorage.removeItem(TOKEN_KEY);
  await apiFetch<void>(user, `/push/devices/${encodeURIComponent(token)}`, { method: "DELETE" }).catch(() => undefined);
}

// ── Good moments ─────────────────────────────────────────────────────────────

type Listener = (moment: AskMoment) => void;
const listeners = new Set<Listener>();

export function askForNotifications(moment: AskMoment): void {
  for (const l of listeners) l(moment);
}

export function onAskMoment(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function readAskState(): AskState {
  try {
    const s = JSON.parse(localStorage.getItem(ASK_KEY) ?? "null") as Partial<AskState> | null;
    return s ? { asks: Number(s.asks) || 0, lastAskAt: typeof s.lastAskAt === "number" ? s.lastAskAt : null } : NO_ASKS;
  } catch {
    return NO_ASKS;
  }
}

export function saveAskState(state: AskState): void {
  try {
    localStorage.setItem(ASK_KEY, JSON.stringify(state));
  } catch {
    // Private mode or storage full: it asks again next time, which is fine.
  }
}
