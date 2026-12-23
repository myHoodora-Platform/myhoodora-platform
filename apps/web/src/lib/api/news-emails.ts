import type { User } from "firebase/auth";
import type { NewsEmails } from "@myhoodora/api-contract/news-emails";
import { API_BASE_URL, USE_MOCKS } from "./config";
import { apiFetch } from "./client";

/** live: GET /news-emails/me. Null without the API. */
export async function getNewsEmails(user: User): Promise<NewsEmails | null> {
  return USE_MOCKS ? null : apiFetch<NewsEmails>(user, "/news-emails/me");
}

/** live: PUT /news-emails/me (409 until their email address is confirmed). */
export async function setNewsEmails(user: User, on: boolean, via: "settings" | "ask_card"): Promise<NewsEmails> {
  return apiFetch<NewsEmails>(user, "/news-emails/me", { method: "PUT", json: { on, via } });
}

/** Which emails an unsubscribe link stops: news and greetings, or the neighbourhood digest. */
export type EmailList = "news" | "digest";
export type LinkState = { on: boolean; email: string; list?: EmailList; frequency?: "daily" | "weekly" };

/** The `list` query value of an unsubscribe link: anything but "digest" is news. */
export function emailListOf(value: string | null): EmailList {
  return value === "digest" ? "digest" : "news";
}

/** live: GET /news-emails/link. Looking changes nothing. Null: the link isn't one of ours. */
export async function getUnsubscribeLink(token: string, list: EmailList = "news"): Promise<LinkState | null> {
  const res = await fetch(`${API_BASE_URL}/news-emails/link?t=${encodeURIComponent(token)}&list=${list}`, { signal: AbortSignal.timeout(10_000) });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error("unavailable");
  return (await res.json()) as LinkState;
}

/** live: POST /news-emails/link, signed out. `frequency`: the digest's, to restore on Undo. */
export async function setByUnsubscribeLink(token: string, on: boolean, list: EmailList = "news", frequency?: "daily" | "weekly"): Promise<LinkState> {
  const res = await fetch(`${API_BASE_URL}/news-emails/link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, on, via: "unsubscribe_page", list, ...(frequency && { frequency }) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error("unavailable");
  return (await res.json()) as LinkState;
}
