"use client";

import { DEFAULT_APP_PROMPTS, type AppPrompts } from "@myhoodora/api-contract/app-config";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@myhoodora/ui/button";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminProblem, Unauthorized } from "@/components/admin/admin-states";
import { StatusTabs } from "@/components/admin/admin-toolbar";
import { Panel } from "@/components/admin/detail";
import { timeAgo } from "@/components/admin/format";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api/client";
import { checkAppStores, checkWords, getPlatformSettings, listSignups, updatePlatformSettings } from "@/lib/api/admin/platform";
import type { PlatformSettings, ReportSeverity, SignupEntry, WordsCheck } from "@/lib/api/admin/types";
import { ALERT_ACTIVE_HOURS, URGENT_WINDOW_HOURS } from "@/features/alerts/lifecycle";
import { DEFAULT_HOODORA_AI, safeStudioUrl } from "@/lib/hoodora-ai";
import { appVersionRuleProblem, DEFAULT_APP_UPDATES, DEFAULT_APP_UPDATES_AUTO, MAX_REQUIRE_AFTER_DAYS, minimumFollowsOn, NO_STORE_CHECK, type AppUpdatesAuto, type AppUpdatesDraft, type AppVersionRuleDraft } from "@/lib/app-updates";
import { useAdminSession } from "../session";
import { useAdminQuery } from "../use-admin-query";

export function PlatformPage() {
  const { user } = useAuth();
  const { role, can } = useAdminSession();
  const settings = useAdminQuery(getPlatformSettings, "settings");
  const [draft, setDraft] = useState<PlatformSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [signupType, setSignupType] = useState<SignupEntry["type"]>("ai_pilot");
  const signups = useAdminQuery((u) => listSignups(u, signupType), signupType);

  useEffect(() => {
    if (settings.data) setDraft(settings.data);
  }, [settings.data]);

  if (!can("settings.manage")) return <Unauthorized message="Only admins can change platform settings." />;

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings.data);
  const studioUrlProblem = draft?.hoodoraAi && !safeStudioUrl(draft.hoodoraAi.studioUrl) ? "The AI Studio address must start with https://" : null;
  const appUpdates = draft?.appUpdates ?? DEFAULT_APP_UPDATES;
  const appUpdatesProblem = draft ? (["android", "ios"] as const).map((p) => appVersionRuleProblem(appUpdates[p]) && `${PLATFORM_NAMES[p]}: ${appVersionRuleProblem(appUpdates[p])}`).find(Boolean) : null;
  const save = async () => {
    if (!user || !draft) return;
    const problem = studioUrlProblem ?? appUpdatesProblem;
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      settings.setData(await updatePlatformSettings(user, draft, role));
      toast.success("Settings saved");
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't save settings."));
    } finally {
      setSaving(false);
    }
  };

  const checkStores = async () => {
    if (!user) return;
    setChecking(true);
    try {
      settings.setData(await checkAppStores(user, role));
      toast.success("Stores checked");
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't check the stores."));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        crumbs={[{ label: "Settings" }, { label: "Platform" }]}
        title="Platform settings"
        description="How reports are routed, how long alerts stay live, where myHoodora AI links go, when the app asks people to update, and where we're open."
        actions={
          dirty && (
            <Button size="sm" onClick={() => void save()} loading={saving}>
              Save changes
            </Button>
          )
        }
      />

      {settings.error && !settings.data ? (
        <AdminProblem error={settings.error} onRetry={settings.refetch} />
      ) : (
        draft && (
          <>
            <Panel title="Report reasons" padded={false}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                      <th className="px-5 py-3">Reason neighbours pick</th>
                      <th className="px-5 py-3">Severity</th>
                      <th className="px-5 py-3">Staff only</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.reportReasons.map((r, i) => (
                      <tr key={r.id} className="border-b border-border last:border-0">
                        <td className="px-5 py-3 font-medium">{r.label}</td>
                        <td className="px-5 py-3">
                          <select
                            aria-label={`Severity for ${r.label}`}
                            value={r.severity}
                            onChange={(e) =>
                              setDraft({ ...draft, reportReasons: draft.reportReasons.map((x, j) => (j === i ? { ...x, severity: e.target.value as ReportSeverity } : x)) })
                            }
                            className="h-9 rounded-lg border border-border bg-card px-2"
                          >
                            <option value="high">High</option>
                            <option value="medium">Medium</option>
                            <option value="low">Low</option>
                          </select>
                        </td>
                        <td className="px-5 py-3">
                          <input
                            type="checkbox"
                            aria-label={`${r.label} is staff only`}
                            checked={r.staffOnly}
                            onChange={(e) => setDraft({ ...draft, reportReasons: draft.reportReasons.map((x, j) => (j === i ? { ...x, staffOnly: e.target.checked } : x)) })}
                            className="size-4 accent-[var(--primary)]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                Staff-only reasons skip volunteer review (Nextdoor sends discrimination, misinformation and account reports straight to staff). Severity sets queue order.
              </p>
            </Panel>

            <div className="grid gap-6 lg:grid-cols-2">
              <Panel title="Alert windows">
                <p className="mb-3 text-sm text-muted-foreground">
                  How long an alert stays live before it becomes a normal post. Urgent alerts show a red banner for {URGENT_WINDOW_HOURS} hours.
                </p>
                <ul className="grid grid-cols-2 gap-2 text-sm">
                  {Object.entries(ALERT_ACTIVE_HOURS).map(([k, h]) => (
                    <li key={k} className="flex justify-between rounded-lg bg-muted/60 px-3 py-2">
                      <span className="capitalize">{k}</span>
                      <span className="font-semibold">{h >= 48 ? `${h / 24} days` : `${h}h`}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-muted-foreground">Editing these is planned (API returns activeUntil per alert).</p>
              </Panel>
              <Panel title="Coverage">
                <ul className="space-y-2 text-sm">
                  {draft.coverageCities.map((c) => (
                    <li key={`${c.state ?? ""}|${c.city}`} className="flex justify-between rounded-lg bg-muted/60 px-3 py-2">
                      <span>
                        <span className="font-semibold">{c.city}</span>
                        {c.state && <span className="text-muted-foreground">, {c.state}</span>}
                      </span>
                      <span>{c.hoods} Hoods</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-muted-foreground">Add a city by creating its first Hood.</p>
              </Panel>
            </div>

            <HoodoraAiPanel value={draft.hoodoraAi ?? DEFAULT_HOODORA_AI} onChange={(hoodoraAi) => setDraft({ ...draft, hoodoraAi })} />

            <AppUpdatesPanel
              value={appUpdates}
              auto={draft.appUpdatesAuto ?? DEFAULT_APP_UPDATES_AUTO}
              status={draft.appStoreStatus ?? { android: NO_STORE_CHECK, ios: NO_STORE_CHECK }}
              onChange={(next) => setDraft({ ...draft, appUpdates: next })}
              onAutoChange={(next) => setDraft({ ...draft, appUpdatesAuto: next })}
              onCheck={() => void checkStores()}
              checking={checking}
              dirty={dirty}
            />

            <WordListsPanels
              blocked={draft.blockedTerms ?? []}
              nudge={draft.nudgeTerms ?? []}
              onBlocked={(blockedTerms) => setDraft({ ...draft, blockedTerms })}
              onNudge={(nudgeTerms) => setDraft({ ...draft, nudgeTerms })}
            />

            <BlockedSitesPanel value={draft.blockedSites ?? []} onChange={(blockedSites) => setDraft({ ...draft, blockedSites })} />

            <DigestPanel on={draft.digestOn ?? false} onChange={(digestOn) => setDraft({ ...draft, digestOn })} />

            <AppPromptsPanel value={draft.appPrompts ?? DEFAULT_APP_PROMPTS} onChange={(appPrompts) => setDraft({ ...draft, appPrompts })} />

            <Panel title="App analytics question">
              <p className="mb-3 text-sm text-muted-foreground">
                The app asks once whether it may share which features someone uses. If they say no, it asks again after this many days. A yes is never asked again.
              </p>
              <label className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">Ask again after a no, in days</span>
                <input
                  type="number"
                  min={0}
                  max={730}
                  step={1}
                  value={draft.analyticsReaskDays}
                  onChange={(e) => setDraft({ ...draft, analyticsReaskDays: Math.max(0, Math.min(730, Math.round(Number(e.target.value) || 0))) })}
                  className="h-9 w-24 rounded-lg border border-border bg-card px-2"
                />
              </label>
              <p className="mt-3 text-xs text-muted-foreground">
                Default 180 (six months, the benchmark European regulators use). 0 never asks again. Asking more often than every few months can count as pressure, which weakens the consent. Everyone is also asked again when the privacy policy changes what analytics collects.
              </p>
            </Panel>
          </>
        )
      )}

      <Panel title="Sign-ups from the website" padded={false}>
        <div className="px-5 pt-3">
          <StatusTabs<SignupEntry["type"]>
            active={signupType}
            onChange={setSignupType}
            tabs={[
              { value: "ai_pilot", label: "myHoodora AI pilot" },
              { value: "talent", label: "Talent network" },
            ]}
          />
        </div>
        {!signups.data ? (
          <p className="p-5 text-sm text-muted-foreground">Loading…</p>
        ) : signups.data.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No sign-ups yet. They appear here when people submit the form on {signupType === "ai_pilot" ? "/ai" : "/careers"}.</p>
        ) : (
          <ul className="divide-y divide-border">
            {signups.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                <span>
                  <span className="font-semibold">{s.name}</span> <span className="text-muted-foreground">· {s.email}</span>
                  <span className="block text-xs text-muted-foreground capitalize">{s.detail.replace(/_/g, " ")}</span>
                </span>
                <span className="text-xs text-muted-foreground">{timeAgo(s.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

type HoodoraAiLink = PlatformSettings["hoodoraAi"];

/** Where every "myHoodora AI" link goes: the website's footer, the /ai address and the app's menu. */
function HoodoraAiPanel({ value, onChange }: { value: HoodoraAiLink; onChange: (next: HoodoraAiLink) => void }) {
  const options: { target: HoodoraAiLink["target"]; label: string; hint: string }[] = [
    { target: "studio", label: "AI Studio", hint: value.studioUrl.replace(/^https:\/\//, "").replace(/\/$/, "") },
    { target: "page", label: "myHoodora AI page", hint: "myhoodora.com/ai, our own page" },
  ];
  const invalid = !safeStudioUrl(value.studioUrl);
  return (
    <Panel title="myHoodora AI link">
      <p className="mb-3 text-sm text-muted-foreground">
        Where &ldquo;myHoodora AI&rdquo; takes people from the website&apos;s footer, the myhoodora.com/ai address and the app&apos;s menu.
      </p>
      <div role="radiogroup" aria-label="myHoodora AI link goes to" className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => {
          const on = value.target === o.target;
          return (
            <button
              key={o.target}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange({ ...value, target: o.target })}
              className={`rounded-xl border px-4 py-3 text-left text-sm transition-colors ${on ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border bg-card hover:bg-muted/60"}`}
            >
              <span className="block font-semibold">{o.label}</span>
              <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>
            </button>
          );
        })}
      </div>
      <label className="mt-4 block text-sm">
        <span className="font-medium">AI Studio address</span>
        <input
          type="url"
          inputMode="url"
          value={value.studioUrl}
          onChange={(e) => onChange({ ...value, studioUrl: e.target.value.trim() })}
          aria-invalid={invalid}
          className={`mt-1 h-9 w-full rounded-lg border bg-card px-2 ${invalid ? "border-destructive" : "border-border"}`}
        />
      </label>
      <p className={`mt-2 text-xs ${invalid ? "text-destructive" : "text-muted-foreground"}`}>
        {invalid ? "Must start with https://" : "Kept when you switch to the page, so switching back is one click. Changes reach everyone within about a minute."}
      </p>
    </Panel>
  );
}

const PLATFORM_NAMES = { android: "Android", ios: "iPhone" } as const;
const STORE_NAMES = { android: "Google Play", ios: "the App Store" } as const;

/**
 * Which store versions the app compares itself with. Below the latest: a "New version available" sheet
 * people can skip. Below the minimum: an "Update required" screen they can't get past. Latest can follow
 * the stores by itself, and Minimum can follow Latest after some days, so nobody has to remember.
 */
function AppUpdatesPanel({
  value,
  auto,
  status,
  onChange,
  onAutoChange,
  onCheck,
  checking,
  dirty,
}: {
  value: AppUpdatesDraft;
  auto: AppUpdatesAuto;
  status: PlatformSettings["appStoreStatus"];
  onChange: (next: AppUpdatesDraft) => void;
  onAutoChange: (next: AppUpdatesAuto) => void;
  onCheck: () => void;
  checking: boolean;
  dirty: boolean;
}) {
  const set = (p: keyof AppUpdatesDraft, patch: Partial<AppVersionRuleDraft>) => onChange({ ...value, [p]: { ...value[p], ...patch } });
  return (
    <Panel title="App updates">
      <p className="mb-4 text-sm text-muted-foreground">
        Below <span className="font-medium text-foreground">Latest</span>, the app offers the update and people can skip it. Below{" "}
        <span className="font-medium text-foreground">Minimum</span>, it shows a screen that only opens the store.
      </p>

      <div className="mb-4 space-y-3 rounded-xl bg-muted/60 p-4 text-sm">
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={auto.fromStores} onChange={(e) => onAutoChange({ ...auto, fromStores: e.target.checked })} className="mt-0.5 size-4 accent-[var(--primary)]" />
          <span>
            <span className="block font-medium">Follow the stores</span>
            <span className="block text-xs text-muted-foreground">Every 6 hours, Latest rises to the version live in Google Play and the App Store. Google Play counts a release only once it reaches everyone.</span>
          </span>
        </label>
        <label className="flex flex-wrap items-center gap-3">
          <span className="font-medium">Require the update after</span>
          <input
            type="number"
            min={0}
            max={MAX_REQUIRE_AFTER_DAYS}
            step={1}
            value={auto.requireAfterDays}
            onChange={(e) => onAutoChange({ ...auto, requireAfterDays: Math.max(0, Math.min(MAX_REQUIRE_AFTER_DAYS, Math.round(Number(e.target.value) || 0))) })}
            className="h-9 w-20 rounded-lg border border-border bg-card px-2"
          />
          <span>days</span>
          <span className="basis-full text-xs text-muted-foreground">
            Minimum follows Latest this many days after Latest rises, never above what the store has. 0 leaves Minimum to you. Over-the-air updates never need this: phones get them by themselves.
          </span>
        </label>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {(["android", "ios"] as const).map((p) => {
          const rule = value[p];
          const problem = appVersionRuleProblem(rule);
          const field = "mt-1 h-9 w-full rounded-lg border bg-card px-2";
          const store = status[p];
          const follows = minimumFollowsOn(rule, auto);
          return (
            <fieldset key={p} className="rounded-xl border border-border p-4">
              <legend className="px-1 text-sm font-semibold">{PLATFORM_NAMES[p]}</legend>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <label>
                  <span className="font-medium">Latest</span>
                  <input value={rule.latest} placeholder="1.0.0" inputMode="decimal" onChange={(e) => set(p, { latest: e.target.value.trim() })} className={`${field} border-border`} />
                </label>
                <label>
                  <span className="font-medium">Minimum</span>
                  <input value={rule.minimum} placeholder="1.0.0" inputMode="decimal" onChange={(e) => set(p, { minimum: e.target.value.trim() })} className={`${field} border-border`} />
                </label>
              </div>
              <label className="mt-3 block text-sm">
                <span className="font-medium">Store page</span>
                <input
                  type="url"
                  inputMode="url"
                  value={rule.storeUrl}
                  placeholder={p === "ios" ? "https://apps.apple.com/app/id…" : "https://play.google.com/store/apps/details?id=…"}
                  onChange={(e) => set(p, { storeUrl: e.target.value.trim() })}
                  aria-invalid={Boolean(problem)}
                  className={`${field} ${problem ? "border-destructive" : "border-border"}`}
                />
              </label>
              <p className={`mt-2 text-xs ${problem ? "text-destructive" : "text-muted-foreground"}`}>
                {problem ?? (rule.storeUrl ? `Opens ${STORE_NAMES[p]}.` : `Empty until the app is in ${STORE_NAMES[p]}: nobody on ${PLATFORM_NAMES[p]} is asked to update. Filled in by itself once the store lists the app.`)}
              </p>
              <dl className="mt-3 space-y-1 border-t border-border pt-3 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">In {STORE_NAMES[p]}</dt>
                  <dd className="font-medium">{store.version ?? (store.checkedAt && !store.problem ? "Not listed yet" : "Unknown")}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Last checked</dt>
                  <dd>{store.checkedAt ? timeAgo(store.checkedAt) : "Never"}</dd>
                </div>
                {follows && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Minimum becomes {rule.latest}</dt>
                    <dd>{follows.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</dd>
                  </div>
                )}
                {store.problem && <p className="text-destructive">{store.problem}</p>}
              </dl>
            </fieldset>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={onCheck} loading={checking} disabled={dirty}>
          Check the stores now
        </Button>
        <span className="text-xs text-muted-foreground">{dirty ? "Save your changes first." : "Changes reach phones the next time the app opens."}</span>
      </div>
    </Panel>
  );
}

/** Most words and phrases admins can add, and the longest (the API's limits). */
const MAX_BLOCKED_TERMS = 500;
const MAX_BLOCKED_TERM_LENGTH = 60;

/** New lines or commas, trimmed, no empties, within the limit. */
export const parseWordList = (raw: string) => raw.split(/[\n,]/).map((t) => t.trim()).filter(Boolean).slice(0, MAX_BLOCKED_TERMS);

/** One list of words or phrases in a textarea: new lines or commas between them, as Instagram's Hidden Words takes them. */
function WordListField({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string[]; onChange: (next: string[]) => void }) {
  const [text, setText] = useState(value.join("\n"));
  // Follow the saved list (after Save or a reload) without fighting the cursor while typing.
  useEffect(() => setText((current) => (parseWordList(current).join("\n") === value.join("\n") ? current : value.join("\n"))), [value]);
  const terms = parseWordList(text);
  const tooLong = terms.find((t) => t.length > MAX_BLOCKED_TERM_LENGTH);
  return (
    <>
      <textarea
        value={text}
        rows={6}
        spellCheck={false}
        aria-label={label}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseWordList(e.target.value));
        }}
        className={`w-full rounded-lg border bg-card px-3 py-2 font-mono text-sm ${tooLong ? "border-destructive" : "border-border"}`}
      />
      <p className={`mt-2 text-xs ${tooLong ? "text-destructive" : "text-muted-foreground"}`}>
        {tooLong
          ? `"${tooLong.slice(0, 20)}…" is longer than ${MAX_BLOCKED_TERM_LENGTH} characters.`
          : `${terms.length} of ${MAX_BLOCKED_TERMS}. One per line, or separated by commas. Whole words only, so "ode" won't catch "code". End with * to cover longer words too (olosho* also catches oloshos), but check it with a sentence below first. Spelling tricks such as p0rn or f.u.c.k are caught. An emoji on its own line is matched wherever it appears, in any skin tone. Changes apply within a minute.`}
      </p>
    </>
  );
}

/**
 * Two tiers, as Nextdoor, Facebook and Instagram run them: words that are refused (on top of the built-in
 * list: sexual content, slurs, the worst swear words, threats to kill), and words that only bring up the
 * Kindness Reminder, which asks the writer to think again and still lets them post.
 */
function WordListsPanels({ blocked, nudge, onBlocked, onNudge }: { blocked: string[]; nudge: string[]; onBlocked: (next: string[]) => void; onNudge: (next: string[]) => void }) {
  return (
    <>
      <Panel title="Blocked words">
        <p className="mb-3 text-sm text-muted-foreground">
          Posts, comments, listings, messages, group names and profiles containing these are refused with &ldquo;Please rephrase&rdquo;. A built-in list already covers sexual content, slurs, the worst swear words and threats to kill; add local insults and anything else here. For words that are rude but not always meant badly, use Nudge words instead.
        </p>
        <WordListField label="Blocked words, one per line or separated by commas" placeholder={"one word or phrase per line\nolosho*"} value={blocked} onChange={onBlocked} />
      </Panel>
      <Panel title="Nudge words">
        <p className="mb-3 text-sm text-muted-foreground">
          Not refused: before the post or comment goes up, the Kindness Reminder asks the writer to think again, and they can edit it or post anyway. Nextdoor found this changes about one in five flagged comments. Name-calling in English, Pidgin, Yoruba and Igbo (mumu, werey, olodo, ewu…) and threats are built in; add your own here.
        </p>
        <WordListField label="Nudge words, one per line or separated by commas" placeholder={"one word or phrase per line\nofe mmanu\n😡"} value={nudge} onChange={onNudge} />
      </Panel>
      <TryASentence blocked={blocked} nudge={nudge} />
    </>
  );
}

/** The site part of whatever an admin pastes (`https://www.Scam.ng/win` → `scam.ng`), as the API keeps it; null if it isn't one. */
export function siteFromEntry(entry: string): string | null {
  const raw = entry.trim().toLowerCase().replace(/^\*\./, "");
  if (!raw) return null;
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, "").replace(/\.$/, "");
    return /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/**
 * Sites nobody may link to (scams, fake giveaways), the way Facebook blocks spam domains: a post, comment
 * or message linking there is refused, and no preview card is ever made for it, even on older posts.
 */
function BlockedSitesPanel({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const [text, setText] = useState(value.join("\n"));
  useEffect(() => setText((current) => (parseWordList(current).join("\n") === value.join("\n") ? current : value.join("\n"))), [value]);
  const entries = parseWordList(text);
  const notSites = entries.filter((e) => !siteFromEntry(e));
  return (
    <Panel title="Blocked sites">
      <p className="mb-3 text-sm text-muted-foreground">
        Posts, comments and messages that link to these sites are refused with &ldquo;Links to … aren&rsquo;t allowed on myHoodora&rdquo;, and they never get a preview card, even on posts made before you added them. Paste a link or type the site; a site also covers everything under it, so scam.ng blocks win.scam.ng too.
      </p>
      <textarea
        value={text}
        rows={4}
        spellCheck={false}
        aria-label="Blocked sites, one per line or separated by commas"
        placeholder={"one site per line\nscam-giveaway.ng"}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseWordList(e.target.value));
        }}
        className={`w-full rounded-lg border bg-card px-3 py-2 font-mono text-sm ${notSites.length ? "border-destructive" : "border-border"}`}
      />
      <p className={`mt-2 text-xs ${notSites.length ? "text-destructive" : "text-muted-foreground"}`}>
        {notSites.length
          ? `"${notSites[0]!.slice(0, 30)}" isn't a site name, so it won't be saved.`
          : `${entries.length} of ${MAX_BLOCKED_TERMS}. Saved as the bare site name. Changes apply within a minute.`}
      </p>
    </Panel>
  );
}

/** "Would this be refused?", with the lists as they are on screen, saved or not. Nothing is stored. */
function TryASentence({ blocked, nudge }: { blocked: string[]; nudge: string[] }) {
  const { user } = useAuth();
  const { role } = useAdminSession();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; check: WordsCheck } | null>(null);
  const run = async () => {
    if (!user || !text.trim()) return;
    setBusy(true);
    try {
      setResult({ text, check: await checkWords(user, { text, blockedTerms: blocked, nudgeTerms: nudge }, role) });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const stale = result && result.text !== text;
  return (
    <Panel title="Try a sentence">
      <p className="mb-3 text-sm text-muted-foreground">Check what a post would meet with the words above, before or after saving them. Nothing you type here is kept.</p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <input aria-label="A sentence to try" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="Na olosho dey that corner" className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-sm" />
        <Button type="submit" variant="outline" disabled={busy || !text.trim()}>
          {busy ? "Checking…" : "Check"}
        </Button>
      </form>
      {result && !stale && <WordsVerdict check={result.check} />}
    </Panel>
  );
}

const NUDGE_REASON_WORDS: Record<string, string> = { insult: "name-calling", threat: "a threat", shouting: "shouting (mostly capitals)" };

export function wordsVerdictLine(c: WordsCheck): { tone: "bad" | "warn" | "ok"; line: string } {
  if (c.verdict === "blocked") {
    if (c.source === "threat") return { tone: "bad", line: "Refused: a threat to kill or hurt someone." };
    if (c.source === "admin") return { tone: "bad", line: `Refused: matches your blocked word “${c.term}”.` };
    return { tone: "bad", line: "Refused by the built-in list." };
  }
  if (c.verdict === "nudge" && c.nudge) {
    const why = c.nudge.reasons.map((r) => NUDGE_REASON_WORDS[r] ?? r).join(", ");
    return { tone: "warn", line: `Allowed, with the Kindness Reminder first (${why}${c.nudge.term ? `: your nudge word “${c.nudge.term}”` : ""}).` };
  }
  return { tone: "ok", line: "Allowed, no reminder." };
}

function WordsVerdict({ check }: { check: WordsCheck }) {
  const { tone, line } = wordsVerdictLine(check);
  return (
    <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-sm font-medium ${tone === "bad" ? "bg-destructive/10 text-destructive" : tone === "warn" ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "bg-primary/10 text-primary"}`}>
      {line}
    </p>
  );
}

/** "Get the app" on the mobile website (plan WP-H): a slim banner, and a sheet at good moments only. */
/** The neighbourhood digest email, for everyone at once. Off until switched on. */
function DigestPanel({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Panel title="Neighbourhood digest emails">
      <p className="mb-3 text-sm text-muted-foreground">
        One email a day (or a week, as each person chooses) from 7 am, with their Hood&apos;s top posts, events, free things and comments they haven&apos;t seen. Never sent when there&apos;s nothing new. While this is off, nobody gets one and settings show the digest as coming soon. Check your email plan can take one email per verified neighbour a day before switching it on.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span className="font-medium">Send the digest</span>
      </label>
    </Panel>
  );
}

function AppPromptsPanel({ value, onChange }: { value: AppPrompts; onChange: (next: AppPrompts) => void }) {
  return (
    <Panel title="App prompts">
      <p className="mb-3 text-sm text-muted-foreground">
        People using myHoodora in a phone&apos;s browser are invited to the app. Opens the same page in the app when it&apos;s installed, the store when it isn&apos;t. Never a full-screen block when they arrive.
      </p>
      <div className="space-y-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4" checked={value.banner} onChange={(e) => onChange({ ...value, banner: e.target.checked })} />
          <span>
            <span className="font-medium">Banner</span> <span className="text-muted-foreground">: a slim “Open in the app” bar, dismissible (it stays away for two weeks)</span>
          </span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4" checked={value.sheet} onChange={(e) => onChange({ ...value, sheet: e.target.checked })} />
          <span>
            <span className="font-medium">“Better in the app” sheet</span> <span className="text-muted-foreground">: after signing in, or on a second visit; never on the first page they land on</span>
          </span>
        </label>
        <label className="flex flex-wrap items-center gap-3">
          <span className="font-medium">After it&apos;s closed, show the sheet again after</span>
          <input
            type="number"
            min={1}
            max={90}
            value={value.sheetEveryDays}
            onChange={(e) => onChange({ ...value, sheetEveryDays: Math.max(1, Math.min(90, Math.round(Number(e.target.value) || 7))) })}
            className="h-9 w-20 rounded-lg border border-border bg-card px-2"
          />
          <span>days</span>
        </label>
      </div>
    </Panel>
  );
}
