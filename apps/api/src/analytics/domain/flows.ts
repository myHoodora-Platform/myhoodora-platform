import { median } from "./events";

/**
 * What a session's screens say (contract §59): how long each screen held people, where visits start and
 * end, and which screen leads to which. A screen's time runs until the next event of its session (another
 * screen, or `session_pause` when the tab was hidden or the app went to the background), capped at
 * DWELL_CAP_MS: longer means the phone was left on, so it isn't counted. The last screen of a session with
 * no pause after it has no time (we don't know when they left).
 */
export const DWELL_CAP_MS = 30 * 60_000;

export interface FlowEvent {
  name: string;
  screen?: string;
  at: number;
}
export interface FlowSession {
  platform?: string;
  events: FlowEvent[];
}

export interface ScreenFlow {
  screen: string;
  views: number;
  /** Views with a known time. */
  timed: number;
  medianMs: number;
  totalMs: number;
  /** Sessions that started here. */
  entries: number;
  /** Views after which the person left (hid the tab, closed or backgrounded the app, or nothing followed). */
  leaves: number;
}

export interface SessionFlow {
  count: number;
  medianScreens: number;
  /** Time on screens per session, the middle one. */
  medianEngagedMs: number;
  /** Share of sessions with one screen only, 0 to 1. */
  singleScreenShare: number;
}

export const LEFT = "(left)";

/** Same-time events in their natural order: a session starts, a screen shows, then it's left. */
const RANK: Record<string, number> = { app_open: 0, screen_view: 1, tap: 2, session_pause: 3 };
const inOrder = <T extends FlowEvent>(x: T, y: T) => x.at - y.at || (RANK[x.name] ?? 1) - (RANK[y.name] ?? 1);
/** What ends a screen's time: the next screen, or leaving. Taps happen on the screen; a session start never ends one. */
const ends = (e: FlowEvent) => e.name === "screen_view" || e.name === "session_pause";

export function analyseSessions(sessions: FlowSession[]) {
  const screens = new Map<string, ScreenFlow & { times: number[] }>();
  const paths = new Map<string, number>();
  const perSession: { screens: number; engaged: number; platform?: string }[] = [];
  const get = (s: string) => {
    let row = screens.get(s);
    if (!row) screens.set(s, (row = { screen: s, views: 0, timed: 0, medianMs: 0, totalMs: 0, entries: 0, leaves: 0, times: [] }));
    return row;
  };
  for (const session of sessions) {
    const events = [...session.events].sort(inOrder);
    let count = 0;
    let engaged = 0;
    let first = true;
    for (let i = 0; i < events.length; i++) {
      const e = events[i]!;
      if (e.name !== "screen_view" || !e.screen) continue;
      const row = get(e.screen);
      row.views++;
      count++;
      if (first) row.entries++;
      first = false;
      const next = events.slice(i + 1).find(ends);
      if (next) {
        const ms = next.at - e.at;
        if (ms >= 0 && ms <= DWELL_CAP_MS) {
          row.timed++;
          row.totalMs += ms;
          row.times.push(ms);
          engaged += ms;
        }
      }
      const nextScreen = events.slice(i + 1).find((x) => x.name === "screen_view" || x.name === "session_pause");
      if (!nextScreen || nextScreen.name === "session_pause") {
        row.leaves++;
        paths.set(`${e.screen}\u0000${LEFT}`, (paths.get(`${e.screen}\u0000${LEFT}`) ?? 0) + 1);
      } else if (nextScreen.screen && nextScreen.screen !== e.screen) {
        const k = `${e.screen}\u0000${nextScreen.screen}`;
        paths.set(k, (paths.get(k) ?? 0) + 1);
      }
    }
    if (count) perSession.push({ screens: count, engaged, platform: session.platform });
  }
  const screenRows: ScreenFlow[] = [...screens.values()].map(({ times, ...r }) => ({ ...r, medianMs: median(times) })).sort((x, y) => y.views - x.views);
  const pathRows = [...paths.entries()].map(([k, count]) => {
    const [from, to] = k.split("\u0000") as [string, string];
    return { from, to, count };
  });
  const summary = (rows: typeof perSession): SessionFlow => ({
    count: rows.length,
    medianScreens: median(rows.map((r) => r.screens)),
    medianEngagedMs: median(rows.map((r) => r.engaged)),
    singleScreenShare: rows.length ? rows.filter((r) => r.screens === 1).length / rows.length : 0,
  });
  const platforms = new Map<string, typeof perSession>();
  for (const r of perSession) if (r.platform) platforms.set(r.platform, [...(platforms.get(r.platform) ?? []), r]);
  return {
    screens: screenRows,
    paths: pathRows.sort((x, y) => y.count - x.count),
    sessions: summary(perSession),
    byPlatform: [...platforms.entries()].map(([platform, rows]) => ({ platform, ...summary(rows) })),
  };
}

/** Each screen view's time, for one person's timeline (same rule as above). Keyed by the view's index. */
export function dwellTimes(events: (FlowEvent & { sessionId?: string })[]): Map<number, number> {
  const out = new Map<number, number>();
  const order = events.map((e, i) => ({ e, i })).sort((x, y) => inOrder(x.e, y.e));
  for (let k = 0; k < order.length; k++) {
    const { e, i } = order[k]!;
    if (e.name !== "screen_view" || !e.sessionId) continue;
    const next = order.slice(k + 1).find((x) => x.e.sessionId === e.sessionId && ends(x.e));
    if (next && next.e.at - e.at <= DWELL_CAP_MS) out.set(i, next.e.at - e.at);
  }
  return out;
}
