import type { ClientPlatform } from "./activity.schema";

/**
 * Which app a request came from, read from the User-Agent so app versions already on phones count too:
 * Android's requests go through OkHttp, iPhone's through CFNetwork, everything else is a browser.
 */
export function platformOf(userAgent: string | undefined): ClientPlatform {
  const ua = userAgent ?? "";
  // A browser first: in-app browsers on iPhone can mention CFNetwork or Darwin as well.
  if (/^Mozilla\//i.test(ua)) return "web";
  if (/okhttp/i.test(ua)) return "android";
  if (/CFNetwork|Darwin/i.test(ua)) return "ios";
  return "web";
}

/**
 * Requests that say nothing about someone being there: an open tab asks for these by itself whenever
 * something happens in the Hood, and staff pages are work, not a visit.
 */
const BACKGROUND = /^\/api(\/v\d+)?\/(admin|realtime|app-config|notifications\/?$|notifications\/unread|conversations\/unread-count|push\/devices|auth\/)/;

export function countsAsVisit(path: string): boolean {
  return !BACKGROUND.test(path.split("?")[0]!);
}

export interface RetentionCohort {
  /** Monday of the week they joined (Lagos). */
  week: string;
  joined: number;
  /** For each week after the joining week: how many of them came back in it. Null: not over yet, or before counting began. */
  returned: (number | null)[];
}

/**
 * "Of the people who joined that week, how many came back in week 1, 2, 3…?" Week n is days 7n to
 * 7n+6 after each person's own joining day, so someone who joined on Sunday gets a full week too.
 * A week counts only once it's over for everyone in the cohort, and only if counting had begun.
 */
export function retention(
  joined: { uid: string; day: string }[],
  activeDays: ReadonlyMap<string, readonly string[]>,
  { today, trackedSince, weeks }: { today: string; trackedSince: string | null; weeks: number },
): RetentionCohort[] {
  const num = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const monday = (day: string) => {
    const n = num(day);
    // 1 January 1970 was a Thursday.
    return new Date((n - ((n + 3) % 7)) * 86_400_000).toISOString().slice(0, 10);
  };
  const cohorts = new Map<string, { uid: string; day: number }[]>();
  for (const p of joined) {
    const w = monday(p.day);
    cohorts.set(w, [...(cohorts.get(w) ?? []), { uid: p.uid, day: num(p.day) }]);
  }
  const since = trackedSince === null ? Infinity : num(trackedSince);
  return [...cohorts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, people]) => {
      const first = Math.min(...people.map((p) => p.day));
      const last = Math.max(...people.map((p) => p.day));
      return {
        week,
        joined: people.length,
        returned: Array.from({ length: weeks }, (_, i) => {
          const from = 7 * (i + 1);
          if (last + from + 6 >= num(today) || first + from < since) return null;
          return people.filter((p) => (activeDays.get(p.uid) ?? []).some((d) => num(d) >= p.day + from && num(d) <= p.day + from + 6)).length;
        }),
      };
    });
}
