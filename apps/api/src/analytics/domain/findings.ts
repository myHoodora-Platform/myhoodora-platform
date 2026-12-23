import type { ScreenFlow, SessionFlow } from "./flows";

/**
 * Plain-words findings for Admin → Analytics (contract §59), worked out from the figures by fixed rules,
 * never guessed. Each needs enough data behind it (MIN_*), says what it's based on, and is a prompt to
 * look closer, not a verdict.
 */
export const MIN_VIEWS = 30;
export const MIN_SESSIONS = 30;
export const MIN_FUNNEL = 10;

export type FindingTone = "good" | "watch" | "info";
export interface Finding {
  id: string;
  tone: FindingTone;
  title: string;
  detail: string;
  /** Where to look closer in Admin → Analytics. */
  tab: "screens" | "flows" | "funnels" | "retention" | "overview";
  screen?: string;
}

export interface FindingInput {
  screens: ScreenFlow[];
  sessions: SessionFlow;
  byPlatform: (SessionFlow & { platform: string })[];
  paths: { from: string; to: string; count: number }[];
  /** Signed up → verified → posted, each within 7 days. */
  funnel: { label: string; people: number }[];
  /** Of last complete week's sign-ups' cohort before it, the share that came back the week after (0 to 1), and the one before. */
  weekOneReturn?: { latest: number; previous: number; joined: number } | null;
}

const PLATFORM = { web: "the web", android: "Android", ios: "iPhone" } as Record<string, string>;
const pct = (x: number) => `${Math.round(x * 100)}%`;
export const duration = (ms: number) =>
  ms < 1500 ? "1 second" : ms < 60_000 ? `${Math.round(ms / 1000)} seconds` : ms < 2 * 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000).toLocaleString("en-GB")} hours`;

export function findings(input: FindingInput): Finding[] {
  const out: Finding[] = [];
  const busy = input.screens.filter((s) => s.views >= MIN_VIEWS && s.screen !== "/");

  // Where visits end most.
  const leaving = busy.filter((s) => s.leaves / s.views >= 0.35).sort((a, b) => b.leaves / b.views - a.leaves / a.views)[0];
  if (leaving)
    out.push({
      id: "leaves",
      tone: "watch",
      title: `${pct(leaving.leaves / leaving.views)} of visits to ${leaving.screen} end there`,
      detail: `${leaving.leaves.toLocaleString()} of ${leaving.views.toLocaleString()} views were the last screen before people left. Worth checking it gives them a next step.`,
      tab: "flows",
      screen: leaving.screen,
    });

  // Screens people pass through in seconds.
  const quick = busy.filter((s) => s.timed >= MIN_VIEWS && s.medianMs > 0 && s.medianMs < 4000 && s.leaves / s.views >= 0.2).sort((a, b) => b.views - a.views)[0];
  if (quick)
    out.push({
      id: "quick",
      tone: "watch",
      title: `People leave ${quick.screen} within seconds`,
      detail: `The middle visit lasts ${duration(quick.medianMs)}, and ${pct(quick.leaves / quick.views)} of visits end the session there. They may not be finding what they came for.`,
      tab: "flows",
      screen: quick.screen,
    });

  // What holds attention.
  const held = busy.filter((s) => s.timed >= MIN_VIEWS).sort((a, b) => b.totalMs - a.totalMs)[0];
  if (held && held.totalMs > 0)
    out.push({
      id: "held",
      tone: "good",
      title: `${held.screen} holds the most attention`,
      detail: `${duration(held.totalMs)} in all over ${held.timed.toLocaleString()} timed views (the middle one ${duration(held.medianMs)}).`,
      tab: "screens",
      screen: held.screen,
    });

  // The most common step.
  const step = input.paths.find((p) => p.to !== "(left)" && p.count >= MIN_VIEWS);
  if (step)
    out.push({
      id: "path",
      tone: "info",
      title: `The most common step: ${step.from} → ${step.to}`,
      detail: `${step.count.toLocaleString()} times. Making that step quicker helps the most people.`,
      tab: "flows",
      screen: step.from,
    });

  // One-screen sessions.
  if (input.sessions.count >= MIN_SESSIONS && input.sessions.singleScreenShare >= 0.3)
    out.push({
      id: "single",
      tone: "watch",
      title: `${pct(input.sessions.singleScreenShare)} of sessions see one screen only`,
      detail: `Of ${input.sessions.count.toLocaleString()} sessions. Often a quick check of the feed or a notification, but a high share can mean the first screen doesn't invite a next step.`,
      tab: "screens",
    });

  // Platforms that differ.
  const platforms = input.byPlatform.filter((p) => p.count >= MIN_SESSIONS && p.medianEngagedMs > 0);
  if (platforms.length >= 2) {
    const sorted = [...platforms].sort((a, b) => b.medianEngagedMs - a.medianEngagedMs);
    const top = sorted[0]!;
    const low = sorted.at(-1)!;
    if (low.medianEngagedMs < top.medianEngagedMs * 0.6)
      out.push({
        id: "platform",
        tone: "watch",
        title: `Sessions on ${PLATFORM[low.platform] ?? low.platform} are shorter`,
        detail: `The middle session there is ${duration(low.medianEngagedMs)}, against ${duration(top.medianEngagedMs)} on ${PLATFORM[top.platform] ?? top.platform}. Worth checking that version for problems.`,
        tab: "screens",
      });
  }

  // The funnel's biggest drop.
  const [start, ...rest] = input.funnel;
  if (start && start.people >= MIN_FUNNEL && rest.length) {
    const steps = input.funnel.slice(1).map((to, i) => {
      const from = input.funnel[i]!;
      return { from, to, kept: from.people ? to.people / from.people : 0 };
    });
    const worst = steps.reduce((w, s) => (s.kept < w.kept ? s : w));
    out.push({
      id: "funnel",
      tone: worst.kept < 0.5 ? "watch" : "info",
      title: `Biggest drop: ${worst.from.label.toLowerCase()} → ${worst.to.label.toLowerCase()}`,
      detail: `Of ${start.people.toLocaleString()} who signed up, ${input.funnel.map((s) => `${s.people.toLocaleString()} ${s.label.toLowerCase()}`).slice(1).join(", ")} within 7 days. Only ${pct(worst.kept)} make that step.`,
      tab: "funnels",
    });
  }

  // Coming back.
  const r = input.weekOneReturn;
  if (r && r.joined >= MIN_FUNNEL) {
    const diff = r.latest - r.previous;
    out.push({
      id: "return",
      tone: diff >= 0.05 ? "good" : diff <= -0.05 ? "watch" : "info",
      title: `${pct(r.latest)} of last week's new neighbours came back the week after`,
      detail: Math.abs(diff) >= 0.05 ? `${diff > 0 ? "Up" : "Down"} from ${pct(r.previous)} the week before.` : `About the same as the week before (${pct(r.previous)}).`,
      tab: "retention",
    });
  }
  return out;
}
