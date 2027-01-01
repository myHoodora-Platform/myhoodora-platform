import type { ComposeInput, HoodTarget } from "@myhoodora/api-contract/hood-content";
import { fromLagosInput } from "../seasons/lagos-time";

export interface EventDraft {
  name: string;
  details: string;
  /** datetime-local value, read as Lagos time. */
  starts: string;
  place: string;
  mediaUrls: string[];
  pinDays: number;
  /** datetime-local value in Lagos time; empty = now. */
  postAt: string;
}

export const EMPTY_EVENT: EventDraft = { name: "", details: "", starts: "", place: "", mediaUrls: [], pinDays: 0, postAt: "" };

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** What still needs fixing before it can go out (the API checks the same), or null. */
export function eventProblem(d: EventDraft, now = Date.now()): string | null {
  if (!d.name.trim()) return "Add the event's name.";
  const starts = fromLagosInput(d.starts);
  if (!starts) return "Choose when it starts.";
  const start = Date.parse(starts);
  if (start < now - HOUR) return "That date has already passed.";
  if (start > now + 366 * DAY) return "Events can be up to a year ahead.";
  if (!d.place.trim()) return "Say where it is.";
  if (d.postAt) {
    const at = Date.parse(fromLagosInput(d.postAt) ?? "");
    if (!Number.isFinite(at)) return "Check the posting time.";
    if (at < now) return "The posting time has already passed.";
    if (at > now + 90 * DAY) return "Schedule up to 90 days ahead.";
    if (at >= start) return "Post it before the event starts.";
  }
  return null;
}

/** An event post's first line is its title in every app, so the name goes on a line of its own. */
export function toComposeInput(d: EventDraft, target: HoodTarget): ComposeInput {
  return {
    ...target,
    category: "event",
    message: [d.name.trim(), d.details.trim()].filter(Boolean).join("\n\n"),
    eventDate: fromLagosInput(d.starts) ?? undefined,
    eventLocation: d.place.trim(),
    mediaUrls: d.mediaUrls.length ? d.mediaUrls : undefined,
    pinDays: d.pinDays || undefined,
    runAt: d.postAt ? (fromLagosInput(d.postAt) ?? undefined) : undefined,
  };
}
