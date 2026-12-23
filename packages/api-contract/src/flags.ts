/**
 * Feature flags and A/B tests (contract §60). `GET /flags` gives every flag for the signed-in person:
 * `true`/`false`, or the key of the version they got in an A/B test. The same person always gets the
 * same answer. Admin → Analytics → Flags turns them on, rolls them out and shows A/B results.
 */
export type FlagValue = boolean | string;
export interface FlagsResponse {
  flags: Record<string, FlagValue>;
}

export interface AdminFlag {
  key: string;
  description: string;
  on: boolean;
  /** 0 to 100. */
  rollout: number;
  platforms: ("web" | "android" | "ios")[];
  hoodIds: string[];
  cohort: string | null;
  /** Two or more: an A/B test, the first is the control. */
  variants: { key: string; weight: number }[];
  /** The goal versions are compared on: did this within `windowDays` of first getting the flag. */
  metric: string | null;
  windowDays: number;
  updatedAt: string | null;
  updatedByName: string | null;
}

export interface FlagResults {
  key: string;
  metric: string | null;
  windowDays: number;
  startedAt: string | null;
  versions: {
    key: string;
    people: number;
    converted: number;
    rate: number;
    /** Against the control: the difference in rate and how sure (0 to 1; null below 30 people each side). */
    vsControl?: { lift: number; confidence: number | null; enough: boolean };
  }[];
}
