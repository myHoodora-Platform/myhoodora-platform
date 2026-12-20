/**
 * Feature flags and A/B tests (contract §60). Who gets a flag is decided the same way every time for the
 * same person (a hash of the flag's key and their uid), so a rollout from 10% to 50% keeps the first 10%
 * and adds more, and a person never switches version. Pure: no database.
 */
export interface FlagVariant {
  key: string;
  /** Share of the people the flag is on for, relative to the other versions' weights. */
  weight: number;
}

export interface FlagRule {
  key: string;
  on: boolean;
  /** 0 to 100: the share of matching people it's on for. */
  rollout: number;
  platforms?: string[];
  hoodIds?: string[];
  cohort?: string;
  /** Two or more for an A/B test; the first is the control. */
  variants?: FlagVariant[];
}

export interface FlagViewer {
  uid: string;
  platform: string;
  hoodId?: string;
  /** Whether they're in the flag's group (worked out by the caller). */
  inCohort?: boolean;
}

/** FNV-1a 32-bit: fast, stable across Node versions and platforms. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 0 to 9999, the same for a flag and person every time. */
export const bucket = (flag: string, uid: string, salt = "") => hash(`${flag}:${salt}:${uid}`) % 10_000;

/** What this person gets: off, on, or a version's key. */
export function decide(flag: FlagRule, viewer: FlagViewer): { on: false } | { on: true; variant?: string } {
  if (!flag.on) return { on: false };
  if (flag.platforms?.length && !flag.platforms.includes(viewer.platform)) return { on: false };
  if (flag.hoodIds?.length && (!viewer.hoodId || !flag.hoodIds.includes(viewer.hoodId))) return { on: false };
  if (flag.cohort && !viewer.inCohort) return { on: false };
  if (bucket(flag.key, viewer.uid) >= Math.round(Math.max(0, Math.min(100, flag.rollout)) * 100)) return { on: false };
  const variants = (flag.variants ?? []).filter((v) => v.weight > 0);
  if (variants.length < 2) return { on: true };
  const total = variants.reduce((n, v) => n + v.weight, 0);
  // A second, independent bucket, so the rollout share and the version split don't line up.
  let at = (bucket(flag.key, viewer.uid, "variant") / 10_000) * total;
  for (const v of variants) {
    if (at < v.weight) return { on: true, variant: v.key };
    at -= v.weight;
  }
  return { on: true, variant: variants.at(-1)!.key };
}

/** The standard normal cumulative distribution (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/**
 * A version against the control: the difference in conversion and how likely it is to be real (a
 * two-sided two-proportion z-test). `confidence` is 1 − p. Below MIN_PER_VERSION people either side it
 * says nothing.
 */
export const MIN_PER_VERSION = 30;
export function compare(control: { people: number; converted: number }, version: { people: number; converted: number }) {
  const r1 = control.people ? control.converted / control.people : 0;
  const r2 = version.people ? version.converted / version.people : 0;
  if (control.people < MIN_PER_VERSION || version.people < MIN_PER_VERSION) return { lift: r2 - r1, confidence: null as number | null, enough: false };
  const pooled = (control.converted + version.converted) / (control.people + version.people);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / control.people + 1 / version.people));
  if (se === 0) return { lift: r2 - r1, confidence: r1 === r2 ? 0 : 1, enough: true };
  const z = (r2 - r1) / se;
  return { lift: r2 - r1, confidence: 1 - 2 * (1 - normalCdf(Math.abs(z))), enough: true };
}
