import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { MAX_BLOCKED_TERM_LENGTH, MAX_BLOCKED_TERMS, setAdminBlockedTerms } from "../moderation/content-filter";
import { setAdminNudgeTerms } from "../moderation/kindness";
import { MAX_BLOCKED_SITES, setBlockedSites } from "../moderation/blocked-sites";
import { normaliseSite } from "../links/domain/find-links";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { DEFAULT_APP_UPDATES_AUTO, type AppUpdatesAuto } from "./app-version-rules";
import { ALERT_CATEGORIES, APP_PLATFORMS, DEFAULT_ALERT_WINDOWS, DEFAULT_ANALYTICS_REASK_DAYS, DEFAULT_APP_PROMPTS, type AppPrompts, DEFAULT_APP_UPDATES, DEFAULT_HOODORA_AI, DEFAULT_REPORT_REASONS, PlatformSettings, PlatformSettingsDocument, type AlertCategory, type AppPlatform, type AppStoreStatus, type AppUpdates, type HoodoraAiLink, type ReportReasonSetting } from "./platform-settings.schema";

export interface SettingsView {
  alertWindows: Record<AlertCategory, number>;
  reportReasons: ReportReasonSetting[];
  analyticsReaskDays: number;
  hoodoraAi: HoodoraAiLink;
  appUpdates: AppUpdates;
  appUpdatesAuto: AppUpdatesAuto;
  /** Read-only: the last store check per platform. */
  appStoreStatus: Record<AppPlatform, AppStoreStatus>;
  /** Admins' extra blocked words (the built-in ones aren't listed here). */
  blockedTerms: string[];
  /** Admins' extra Kindness Reminder words (a nudge, not a refusal). */
  nudgeTerms: string[];
  /** Sites people can't link to (bare names: `scam.ng` also covers `win.scam.ng`). */
  blockedSites: string[];
  /** The neighbourhood digest email is being sent (nudges/digest.service.ts). Off by default. */
  digestOn: boolean;
  appPrompts: AppPrompts;
}

/** Bare site names (`https://www.Scam.ng/x` → `scam.ng`), no duplicates, within the limit. Entries that aren't sites are dropped. */
export function normaliseBlockedSites(entries: readonly string[]): string[] {
  const out = new Set<string>();
  for (const e of entries) {
    const site = normaliseSite(e);
    if (site) out.add(site);
  }
  return [...out].slice(0, MAX_BLOCKED_SITES);
}

/** Trimmed, lower case, single spaces, no duplicates, within the limits. */
export function normaliseBlockedTerms(terms: readonly string[]): string[] {
  const out = new Set<string>();
  for (const t of terms) {
    const term = t.trim().toLowerCase().replace(/\s+/g, " ");
    if (term && term.length <= MAX_BLOCKED_TERM_LENGTH) out.add(term);
  }
  return [...out].slice(0, MAX_BLOCKED_TERMS);
}

const NO_CHECK: AppStoreStatus = { version: null, url: null, checkedAt: null, problem: null };

/** Stored values over the defaults, platform by platform (a document from before this setting has none). */
function withDefaults(stored: Partial<Record<keyof AppUpdates, Partial<AppUpdates[keyof AppUpdates]>>> | undefined): AppUpdates {
  const out = structuredClone(DEFAULT_APP_UPDATES);
  for (const p of APP_PLATFORMS) out[p] = { ...out[p], ...(stored?.[p] ?? {}) };
  return out;
}

/** Admin-tunable platform rules, cached briefly (they change rarely). */
@Injectable()
export class PlatformSettingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlatformSettingsService.name);
  private cache: { at: number; value: SettingsView } | null = null;
  private refresh?: NodeJS.Timeout;

  constructor(@InjectModel(PlatformSettings.name) private readonly settings: Model<PlatformSettingsDocument>) {}

  /** The content filter's admin words: loaded at start and refreshed every minute on every instance. */
  onModuleInit() {
    const load = () => void this.get().catch((err: Error) => this.logger.warn(`Couldn't load platform settings: ${err.message}`));
    load();
    this.refresh = setInterval(load, 60_000);
    this.refresh.unref();
  }

  onModuleDestroy() {
    clearInterval(this.refresh);
  }

  async get(): Promise<SettingsView> {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.value;
    const doc = await this.settings.findOne({ key: "platform" }).lean<PlatformSettings>().exec();
    const value: SettingsView = {
      alertWindows: { ...DEFAULT_ALERT_WINDOWS, ...(doc?.alertWindows ?? {}) },
      reportReasons: DEFAULT_REPORT_REASONS.map((d) => ({ ...d, ...(doc?.reportReasons?.find((r) => r.id === d.id) ?? {}), id: d.id })),
      analyticsReaskDays: doc?.analyticsReaskDays ?? DEFAULT_ANALYTICS_REASK_DAYS,
      hoodoraAi: { ...DEFAULT_HOODORA_AI, ...(doc?.hoodoraAi ?? {}) },
      appUpdates: withDefaults(doc?.appUpdates),
      appUpdatesAuto: { ...DEFAULT_APP_UPDATES_AUTO, ...(doc?.appUpdatesAuto ?? {}) },
      appStoreStatus: { android: { ...NO_CHECK, ...(doc?.appStoreStatus?.android ?? {}) }, ios: { ...NO_CHECK, ...(doc?.appStoreStatus?.ios ?? {}) } },
      blockedTerms: doc?.blockedTerms ?? [],
      nudgeTerms: doc?.nudgeTerms ?? [],
      blockedSites: doc?.blockedSites ?? [],
      digestOn: doc?.digestOn ?? false,
      appPrompts: { ...DEFAULT_APP_PROMPTS, ...(doc?.appPrompts ?? {}) },
    };
    setAdminBlockedTerms(value.blockedTerms);
    setAdminNudgeTerms(value.nudgeTerms);
    setBlockedSites(value.blockedSites);
    this.cache = { at: Date.now(), value };
    return value;
  }

  async update(patch: { alertWindows?: Partial<Record<AlertCategory, number>>; reportReasons?: Pick<ReportReasonSetting, "id" | "severity" | "staffOnly">[]; analyticsReaskDays?: number; hoodoraAi?: HoodoraAiLink; appUpdates?: Record<AppPlatform, { latest: string; minimum: string; storeUrl: string }>; appUpdatesAuto?: AppUpdatesAuto; blockedTerms?: string[]; nudgeTerms?: string[]; blockedSites?: string[]; digestOn?: boolean; appPrompts?: AppPrompts }): Promise<SettingsView> {
    const current = await this.get();
    const alertWindows = { ...current.alertWindows };
    for (const k of ALERT_CATEGORIES) {
      const v = patch.alertWindows?.[k];
      if (typeof v === "number") alertWindows[k] = v;
    }
    const reportReasons = current.reportReasons.map((r) => {
      const p = patch.reportReasons?.find((x) => x.id === r.id);
      return p ? { ...r, severity: p.severity, staffOnly: p.staffOnly } : r;
    });
    const analyticsReaskDays = patch.analyticsReaskDays ?? current.analyticsReaskDays;
    const hoodoraAi = patch.hoodoraAi ? { target: patch.hoodoraAi.target, studioUrl: patch.hoodoraAi.studioUrl } : current.hoodoraAi;
    // A Latest changed by hand restarts the clock for Minimum to follow it.
    const appUpdates = patch.appUpdates
      ? (Object.fromEntries(
          APP_PLATFORMS.map((p) => {
            const { latest, minimum, storeUrl } = patch.appUpdates![p];
            const was = current.appUpdates[p];
            return [p, { latest, minimum, storeUrl, latestSince: latest !== was.latest ? new Date() : (was.latestSince ?? null) }];
          }),
        ) as AppUpdates)
      : current.appUpdates;
    const blockedTerms = patch.blockedTerms ? normaliseBlockedTerms(patch.blockedTerms) : current.blockedTerms;
    const nudgeTerms = patch.nudgeTerms ? normaliseBlockedTerms(patch.nudgeTerms) : current.nudgeTerms;
    const blockedSites = patch.blockedSites ? normaliseBlockedSites(patch.blockedSites) : current.blockedSites;
    const digestOn = patch.digestOn ?? current.digestOn;
    const appUpdatesAuto = patch.appUpdatesAuto ? { fromStores: patch.appUpdatesAuto.fromStores, requireAfterDays: patch.appUpdatesAuto.requireAfterDays } : current.appUpdatesAuto;
    const appPrompts = patch.appPrompts ? { banner: patch.appPrompts.banner, sheet: patch.appPrompts.sheet, sheetEveryDays: patch.appPrompts.sheetEveryDays } : current.appPrompts;
    await this.settings.updateOne({ key: "platform" }, { $set: { alertWindows, reportReasons, analyticsReaskDays, hoodoraAi, appUpdates, appUpdatesAuto, blockedTerms, nudgeTerms, blockedSites, digestOn, appPrompts } }, { upsert: true }).exec();
    this.cache = null;
    return this.get();
  }

  /** The store watcher's write: versions it moved and what each store showed (app-version-watcher.service.ts). */
  async saveStoreCheck(appUpdates: AppUpdates, appStoreStatus: Record<AppPlatform, AppStoreStatus>): Promise<void> {
    await this.settings.updateOne({ key: "platform" }, { $set: { appUpdates, appStoreStatus } }, { upsert: true }).exec();
    this.cache = null;
  }
}
