import NetInfo from "@react-native-community/netinfo";
import { analyticsHeader } from "@/core/analytics/consent-flag";
import { onlineManager } from "@tanstack/react-query";
import { ApiError, FRIENDLY_MESSAGES, REQUEST_TIMEOUT_MS, errorFor, isHtmlPage, transportError } from "@myhoodora/api-contract/errors";
import type { User } from "@firebase/auth";
import { config } from "@/core/config/env";
import { reportEdgePage } from "@/core/monitoring/monitoring";

/**
 * Requests to the API, and to the web server's address lookups, with the signed-in person's
 * Firebase ID token. Errors are classified exactly as on the web (@myhoodora/api-contract), so
 * the same failure reads the same in both apps (docs/api-contract.md §0).
 */
export type RequestInitWithJson = Omit<RequestInit, "body"> & {
  json?: unknown;
  body?: BodyInit;
  /** Longer than the default for uploads on slow mobile data. */
  timeoutMs?: number;
};

/** Called with every 401, so the session can end (a 503 never counts: contract §26). */
let onUnauthorized: (() => void) | undefined;
export function setUnauthorizedHandler(handler: (() => void) | undefined) {
  onUnauthorized = handler;
}

async function isOffline(): Promise<boolean> {
  const state = await NetInfo.fetch().catch(() => null);
  return state?.isConnected === false;
}

async function request<T>(url: string, user: User | null, init: RequestInitWithJson = {}): Promise<T> {
  const { json, headers, signal, timeoutMs = REQUEST_TIMEOUT_MS, ...rest } = init;
  // Always try: NetInfo can miss a reconnect (the iOS simulator always does), and a request that
  // gets through is better proof than its say-so. "Offline" is only the reason once one fails.
  const token = user
    ? await user.getIdToken().catch(async () => {
        throw transportError((await isOffline()) ? "offline" : "network");
      })
    : null;
  // AbortSignal.timeout is not guaranteed under Hermes: a timer and a controller do the same job.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  signal?.addEventListener("abort", () => controller.abort());

  const allHeaders: Record<string, string> = {
    Accept: "application/json",
    ...(token && { Authorization: `Bearer ${token}` }),
    ...analyticsHeader(),
    ...(json !== undefined && { "Content-Type": "application/json" }),
    ...(headers as Record<string, string> | undefined),
  };
  let response: Answer;
  try {
    response =
      rest.body instanceof FormData
        ? await sendForm(url, { method: rest.method, headers: allHeaders, body: rest.body, signal: controller.signal })
        : await fetch(url, { ...rest, signal: controller.signal, headers: allHeaders, body: json !== undefined ? JSON.stringify(json) : rest.body });
  } catch {
    if (timedOut) throw transportError("timeout");
    if (signal?.aborted) throw new ApiError("Cancelled", 0, "network");
    throw transportError((await isOffline()) ? "offline" : "network");
  } finally {
    clearTimeout(timer);
  }
  // Any answer means we're connected, whatever NetInfo last said: clear the strip, resume paused loads.
  if (!onlineManager.isOnline()) onlineManager.setOnline(true);

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (isHtmlPage(text)) reportPage(response, url);
    const error = errorFor(response.status, text, response.headers.get("Retry-After"));
    if (error.kind === "auth") onUnauthorized?.();
    throw error;
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  try {
    return (text ? JSON.parse(text) : undefined) as T;
  } catch {
    // A 2xx that isn't JSON (a proxy's error page) is a server fault.
    if (isHtmlPage(text)) reportPage(response, url);
    throw new ApiError(FRIENDLY_MESSAGES.server, response.status, "server");
  }
}

/** What `request` reads from an answer: a fetch Response, or an upload's XMLHttpRequest. */
type Answer = Pick<Response, "ok" | "status" | "text"> & { headers: { get(name: string): string | null } };

/**
 * Photo and document uploads go through XMLHttpRequest, not fetch. Since Expo 57 the global fetch is
 * expo/fetch, which can't send React Native's `{ uri, name, type }` file parts: it throws before
 * anything leaves the phone (iOS and Android alike), which read as "can't reach myHoodora".
 * React Native's XMLHttpRequest reads the file from its uri natively and sets the multipart boundary.
 */
export function sendForm(url: string, init: { method?: string; headers: Record<string, string>; body: FormData; signal: AbortSignal }): Promise<Answer> {
  return new Promise((resolve, reject) => {
    if (init.signal.aborted) return reject(new Error("Aborted"));
    const xhr = new XMLHttpRequest();
    xhr.open(init.method ?? "POST", url);
    for (const [name, value] of Object.entries(init.headers)) {
      // The multipart Content-Type (with its boundary) is XMLHttpRequest's to set.
      if (name.toLowerCase() !== "content-type") xhr.setRequestHeader(name, value);
    }
    xhr.onload = () => {
      const text = typeof xhr.responseText === "string" ? xhr.responseText : "";
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, text: async () => text, headers: { get: (name) => xhr.getResponseHeader(name) } });
    };
    xhr.onerror = () => reject(new Error("Network request failed"));
    xhr.ontimeout = () => reject(new Error("Network request timed out"));
    xhr.onabort = () => reject(new Error("Aborted"));
    init.signal.addEventListener("abort", () => xhr.abort());
    xhr.send(init.body);
  });
}

/** Something in front of the API answered with a web page: tell the team (see reportEdgePage). */
function reportPage(response: Answer, url: string): void {
  // The host and the route's first two parts ("/api/feed", skipping the "/v1"): enough to group by, with no ids or query.
  const match = /^https?:\/\/([^/?#]+)([^?#]*)/.exec(url);
  const parts = (match?.[2] ?? "").split("/").filter((part) => part && !/^v\d+$/.test(part));
  reportEdgePage({
    status: response.status,
    host: match?.[1] ?? "unknown",
    route: parts.slice(0, 2).map((part) => `/${part}`).join("") || "/",
    server: response.headers.get("server"),
    mitigated: response.headers.get("cf-mitigated"),
    ray: response.headers.get("cf-ray"),
  });
}

/** The API (`EXPO_PUBLIC_API_URL`), signed in. `path` starts with "/", e.g. "/users/me". */
export function apiFetch<T>(user: User, path: string, init?: RequestInitWithJson): Promise<T> {
  return request<T>(`${config().apiUrl}${path}`, user, init);
}

/** The API's public routes, signed in or not (e.g. "/app-config", read before anyone signs in). */
export function apiFetchPublic<T>(path: string, init?: RequestInitWithJson): Promise<T> {
  return request<T>(`${config().apiUrl}${path}`, null, init);
}

/** The web server's own routes (`EXPO_PUBLIC_WEB_URL`), e.g. "/api/geocode". Signed in with the same token. */
export function webFetch<T>(user: User, path: string, init?: RequestInitWithJson): Promise<T> {
  return request<T>(`${config().webUrl}${path}`, user, init);
}
