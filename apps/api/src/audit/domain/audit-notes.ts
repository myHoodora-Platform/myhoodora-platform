/**
 * Plain words for what a settings change did, for the activity log. Services write them with each
 * change (`describeChanges`). Notes written before this, a list of field names or a JSON object, are
 * put into the same words when the log is read (`readableAuditNote`), for settings actions only.
 */

/** The actions whose notes are written by code, never typed by staff. */
export const SETTINGS_ACTIONS = new Set([
  "rewards_settings",
  "rewards_outcome",
  "engagement_settings",
  "campaign_on",
  "campaign_off",
  "campaign_update",
  "greeting_on",
  "greeting_off",
  "greeting_update",
]);

type Format = "naira" | "onOff" | "switch" | "count" | "limit" | "days" | "date" | "text" | "edited";

/** Every audited field: its words and how its value is shown. Long texts only say they changed. */
const FIELDS: Record<string, { label: string; format: Format }> = {
  // Festive rewards: settings
  "formats.wheel": { label: "Wheel", format: "onOff" },
  "formats.scratch": { label: "Scratch card", format: "onOff" },
  "formats.box": { label: "Gift box", format: "onOff" },
  fallbackKey: { label: "Fallback result", format: "text" },
  lifetimeCapNaira: { label: "Lifetime cap", format: "naira" },
  dailyBudgetNaira: { label: "Daily budget", format: "naira" },
  claimDays: { label: "Time to claim", format: "days" },
  retentionDays: { label: "Kept for", format: "days" },
  "content.rules": { label: "Rules", format: "edited" },
  "content.noPurchase": { label: "No-purchase note", format: "edited" },
  "content.sponsorDisclaimer": { label: "Sponsor note", format: "edited" },
  "content.permitRef": { label: "Permit reference", format: "edited" },
  // Festive rewards: one result
  label: { label: "Name", format: "text" },
  description: { label: "Description", format: "edited" },
  weight: { label: "Weight", format: "count" },
  stock: { label: "Stock", format: "limit" },
  dailyCap: { label: "Daily cap", format: "limit" },
  enabled: { label: "On", format: "switch" },
  valueNaira: { label: "Value", format: "naira" },
  minActiveDays: { label: "Active days needed", format: "limit" },
  // Campaign and greetings
  startsAt: { label: "Starts", format: "date" },
  endsAt: { label: "Ends", format: "date" },
  hoodmasEndsAt: { label: "Hoodmas ends", format: "date" },
  goalsStartAt: { label: "Goals start", format: "date" },
  challengesEndAt: { label: "Challenges end", format: "date" },
  hoodmasTitle: { label: "Hoodmas title", format: "edited" },
  hoodmasTagline: { label: "Hoodmas tagline", format: "edited" },
  goalsTitle: { label: "Goals title", format: "edited" },
  goalsTagline: { label: "Goals tagline", format: "edited" },
  prize: { label: "Prize", format: "edited" },
  prizeRules: { label: "Prize rules", format: "edited" },
  layout: { label: "Layout", format: "text" },
  push: { label: "Push", format: "onOff" },
  title: { label: "Title", format: "edited" },
  body: { label: "Message", format: "edited" },
  button: { label: "Button", format: "edited" },
  href: { label: "Link", format: "edited" },
  art: { label: "Picture", format: "edited" },
  imageUrl: { label: "Image", format: "edited" },
  wideImageUrl: { label: "Wide image", format: "edited" },
  kind: { label: "Kind", format: "text" },
  sponsor: { label: "Sponsor", format: "edited" },
  audience: { label: "Audience", format: "edited" },
  platforms: { label: "Platforms", format: "edited" },
  repeat: { label: "Repeats", format: "edited" },
  accent: { label: "Colour", format: "edited" },
  // Launch challenge
  challengeName: { label: "Challenge name", format: "text" },
  challengeStartsAt: { label: "Challenge starts", format: "date" },
  challengeEndsAt: { label: "Challenge ends", format: "date" },
  minInvites: { label: "Invites needed", format: "count" },
  streaksOn: { label: "Streaks", format: "onOff" },
  badgesOn: { label: "Badges", format: "onOff" },
};

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

function dateWords(v: unknown): string {
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Words for a field the dictionary doesn't know: challengeEndsAt → "Challenge ends at". */
function fieldLabel(key: string): string {
  const known = FIELDS[key]?.label;
  if (known) return known;
  const spaced = (key.split(".").pop() ?? key).replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function change(key: string, value: unknown): string {
  const label = fieldLabel(key);
  const format = FIELDS[key]?.format ?? "text";
  if (value === null) return format === "date" ? `${label}: none` : `${label}: no limit`;
  switch (format) {
    case "switch":
      return value ? "Switched on" : "Switched off";
    case "onOff":
      return `${label} ${value ? "on" : "off"}`;
    case "naira":
      return typeof value === "number" ? `${label} ${naira(value)}` : `${label} edited`;
    case "days":
      return `${label} ${String(value)} day${value === 1 ? "" : "s"}`;
    case "date":
      return `${label} ${dateWords(value)}`;
    case "edited":
      return `${label} edited`;
    default:
      return typeof value === "object" ? `${label} edited` : `${label} ${String(value)}`;
  }
}

/** What changed, with the new values: "Weight 2 · Stock 20 · Value ₦500 · Switched on". */
export function describeChanges(changes: Record<string, unknown>): string {
  return Object.entries(changes)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => change(k, v))
    .join(" · ");
}

function normal(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
  return v ?? null;
}

function at(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** The entries of `next` (dotted paths allowed) whose value differs from `current`'s: forms send every field. */
export function changedOnly(next: Record<string, unknown>, current: unknown): Record<string, unknown> {
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && JSON.stringify(normal(v)) !== JSON.stringify(normal(at(current, k)))));
}

/** The note for a saved form: only what changed, in words. */
export function changeNote(next: Record<string, unknown>, current: unknown): string {
  return describeChanges(changedOnly(next, current)) || "Saved, nothing changed";
}

/** Only which parts changed: "Changed: Wheel, Scratch card, Lifetime cap". */
export function describeFields(keys: string[]): string {
  return `Changed: ${keys.map(fieldLabel).join(", ")}`;
}

/**
 * An activity-log note as plain words. Notes from before `describeChanges` were a JSON object of the
 * new values or a comma list of field names; anything else, a moderator's own words, is left as it is.
 */
export function readableAuditNote(note: string): string {
  const t = note.trim();
  if (t.startsWith("{")) {
    try {
      const o = JSON.parse(t) as unknown;
      if (o && typeof o === "object" && !Array.isArray(o)) {
        // The whole form was written, changed or not: show the values it was saved with, minus the texts.
        const saved = Object.fromEntries(Object.entries(o).filter(([k]) => k !== "label" && FIELDS[k]?.format !== "edited"));
        return `Saved: ${describeChanges(saved)}`;
      }
    } catch {
      // Cut off at 300 characters, or not JSON at all: show it as it is.
    }
    return t;
  }
  const keys = t.split(/,\s*/);
  if (keys.length && keys.every((k) => /^[a-z][A-Za-z]*(\.[a-z][A-Za-z]*)?$/.test(k)) && keys.some((k) => k in FIELDS || /[A-Z.]/.test(k))) {
    return describeFields(keys);
  }
  return note;
}
