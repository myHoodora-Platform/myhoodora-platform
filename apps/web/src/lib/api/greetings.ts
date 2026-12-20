import type { User } from "firebase/auth";
import { announcementQuery, type AdminGreeting, type AdminGreetingInput, type Greeting } from "@myhoodora/api-contract/greetings";
import { ApiError, apiFetch } from "./client";
import { USE_MOCKS } from "./config";
import { adminGet, adminSend } from "./admin/http";

/** live: GET /greetings/current?v=2&platform=web. Null when there's none for them now (the API applies the caps). */
export async function getGreeting(user: User): Promise<Greeting | null> {
  if (USE_MOCKS) return null;
  return (await apiFetch<{ greeting: Greeting | null }>(user, `/greetings/current${announcementQuery("web")}`)).greeting;
}

/** live: POST /greetings/:key/seen */
export function greetingSeen(user: User, key: string, tapped = false): Promise<void> {
  return apiFetch<void>(user, `/greetings/${key}/seen`, { method: "POST", json: tapped ? { tapped } : {} });
}

function requireLive(): void {
  if (USE_MOCKS) throw new ApiError("Greetings need the live API. Turn off preview mode to manage them.", 503, "server");
}

export async function listGreetings(user: User): Promise<AdminGreeting[]> {
  requireLive();
  return adminGet<AdminGreeting[]>(user, "/greetings");
}

export function createGreeting(user: User, input: AdminGreetingInput): Promise<AdminGreeting[]> {
  return adminSend<AdminGreeting[]>(user, "/greetings", input);
}

export function updateGreeting(user: User, key: string, input: AdminGreetingInput): Promise<AdminGreeting[]> {
  return adminSend<AdminGreeting[]>(user, `/greetings/${key}`, input, "PATCH");
}

export function deleteGreeting(user: User, key: string): Promise<AdminGreeting[]> {
  return apiFetch<AdminGreeting[]>(user, `/admin/greetings/${key}`, { method: "DELETE" });
}
