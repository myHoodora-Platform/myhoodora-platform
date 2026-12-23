/**
 * The jobs other modules record for the nudges module to run (jobs/jobs.service.ts). Chat, posts and
 * listings only enqueue: they import these names, never NudgesModule, so nothing depends on email.
 */
import { MESSAGE_EMAIL_DELAY_MS, nextNudgeTime } from "./domain/nudge-rules";
import type { EnqueueOptions } from "../jobs/jobs.service";

/** 30 minutes after a message: email anyone who still hasn't read it or opened myHoodora. */
export const MESSAGE_EMAIL_JOB = "message.email";
/** After an urgent alert's pushes: email the neighbours who haven't seen it. */
export const ALERT_EMAIL_JOB = "alert.email";
/** A new event or free item: one push a day, to the neighbours who asked for them. */
export const HOOD_NUDGE_JOB = "hood.nudge";

export type HoodNudgeKind = "events" | "free";

/** One job per conversation per half hour of messages, however many arrive. */
export function messageEmailJob(conversationId: string, at: Date): { payload: Record<string, unknown>; opts: EnqueueOptions } {
  const bucket = Math.floor(at.getTime() / MESSAGE_EMAIL_DELAY_MS);
  return {
    payload: { conversationId, messageAt: at.toISOString() },
    opts: { dedupeKey: `${MESSAGE_EMAIL_JOB}:${conversationId}:${bucket}`, runAt: new Date(at.getTime() + MESSAGE_EMAIL_DELAY_MS), maxAttempts: 3 },
  };
}

/** A new event or free item, told about in daytime only. */
export function hoodNudgeJob(kind: HoodNudgeKind, id: string, now = new Date()): { payload: Record<string, unknown>; opts: EnqueueOptions } {
  return { payload: { kind, id }, opts: { dedupeKey: `${HOOD_NUDGE_JOB}:${kind}:${id}`, runAt: nextNudgeTime(now), maxAttempts: 3 } };
}
