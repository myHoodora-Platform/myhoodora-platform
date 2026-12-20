import type { User } from "firebase/auth";
import type { Prompt, PromptAnswer } from "@myhoodora/api-contract/prompts";
import { apiFetch } from "./client";

/** live: GET /prompts/:id (404 once closed, 409 if already answered). */
export async function getPrompt(user: User, id: string): Promise<Prompt> {
  return apiFetch<Prompt>(user, `/prompts/${encodeURIComponent(id)}`);
}

/** live: POST /prompts/:id/shown. Never in the way of answering. */
export function promptShown(user: User, id: string): void {
  void apiFetch(user, `/prompts/${encodeURIComponent(id)}/shown`, { method: "POST" }).catch(() => undefined);
}

/** live: POST /prompts/:id/respond → { thanks }. */
export async function answerPrompt(user: User, id: string, answer: PromptAnswer): Promise<{ thanks: string }> {
  return apiFetch(user, `/prompts/${encodeURIComponent(id)}/respond`, { method: "POST", json: { ...answer, platform: "web" } });
}
