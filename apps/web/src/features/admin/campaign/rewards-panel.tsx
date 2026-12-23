"use client";

import { useEffect, useState } from "react";
import { Lock, ShieldAlert, Unlock } from "lucide-react";
import { toast } from "sonner";
import { ACTIVE_WINDOW_DAYS, FORMAT_NAMES, PRIZE_TYPE_NAMES, REWARD_FORMATS, type FlaggedPlay, type RewardOutcomeAdmin, type RewardsAdminView, type RewardSettingsView } from "@myhoodora/api-contract/rewards";
import { Button } from "@myhoodora/ui/button";
import { cn } from "@myhoodora/ui/utils";
import { ActionDialog } from "@/components/admin/action-dialog";
import { AdminProblem } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { Field, fieldInputClass } from "@/components/shared/field";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api/client";
import { getFlaggedPlays, getRewardsAdmin, lockPrizes, requestUnlock, reviewPlay, updateRewardOutcome, updateRewardSettings } from "@/lib/api/rewards";
import { Bars } from "../insights/bars";
import { fromLagosInput, lagosLabel, toLagosInput } from "../seasons/lagos-time";
import { useAdminSession } from "../session";
import { useAdminQuery } from "../use-admin-query";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/** Admin → Festive hub → Rewards (contract §57): the catalogue, formats, the live day, and the prize lock. */
export function RewardsPanel() {
  const view = useAdminQuery((u) => getRewardsAdmin(u), "festive-rewards");
  if (view.error && !view.data) return <AdminProblem error={view.error} onRetry={view.refetch} />;
  if (!view.data) return <div className="h-64 animate-pulse rounded-2xl bg-muted" aria-label="Loading" />;
  return <Rewards v={view.data} onChange={view.setData} />;
}

function Rewards({ v, onChange }: { v: RewardsAdminView; onChange: (v: RewardsAdminView) => void }) {
  const open = v.unlock.open;
  const noPrize = v.outcomes.filter((o) => o.kind === "no_prize");
  const prizes = v.outcomes.filter((o) => o.kind === "prize");
  return (
    <div className="space-y-6">
      <UnlockPanel v={v} onChange={onChange} />
      <LivePanel v={v} />
      <SettingsPanel v={v} onChange={onChange} />
      <Panel title="No prize" padded={false}>
        <OutcomeTable rows={noPrize} fallbackKey={v.settings.fallbackKey} onChange={onChange} />
      </Panel>
      <Panel
        title={
          <span className="flex items-center gap-2">
            Prize {!open && <Lock className="size-3.5 text-muted-foreground" aria-label="Locked" />}
          </span>
        }
        padded={false}
      >
        {!open && <p className="border-b border-border bg-muted/40 px-5 py-2.5 text-xs text-muted-foreground">Locked. You can prepare these rows, but none can be given out until the unlock above is complete.</p>}
        <OutcomeTable rows={prizes} locked={!open} fallbackKey={v.settings.fallbackKey} onChange={onChange} />
      </Panel>
      <Panel title="Published odds (from the weights)">
        <p className="mb-4 text-sm text-muted-foreground">
          {open ? "Live at /shared/festive/odds and linked on every screen." : "A preview: this page is published only once prizes are unlocked."} {v.odds.note}
        </p>
        <Bars rows={v.odds.outcomes.map((o) => ({ label: o.label, value: Math.round(o.percent * 100) / 100 }))} unit="%" />
      </Panel>
      <FlaggedPanel />
    </div>
  );
}

// ── Unlock ─────────────────────────────────────────────────────────────────

function UnlockPanel({ v, onChange }: { v: RewardsAdminView; onChange: (v: RewardsAdminView) => void }) {
  const { user } = useAuth();
  const { can } = useAdminSession();
  const u = v.unlock;
  const [asking, setAsking] = useState(false);
  const [locking, setLocking] = useState(false);
  const [ref, setRef] = useState("");
  const [expires, setExpires] = useState("");
  const [note, setNote] = useState("");

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          {u.open ? <Unlock className="size-4 text-primary" aria-hidden /> : <Lock className="size-4" aria-hidden />} Prize tier: {u.open ? "unlocked" : "locked"}
        </span>
      }
      action={
        (u.prizesUnlocked || u.open) && (
          <Button size="sm" className="bg-destructive text-white hover:bg-destructive/90" onClick={() => setLocking(true)}>
            Lock prizes now
          </Button>
        )
      }
    >
      <p className="flex gap-2 rounded-xl bg-danger-soft/60 p-3 text-sm">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
        <span>
          <strong>Needs counsel&apos;s clearance first.</strong> Prize draws are regulated in Nigeria. Do not unlock until legal counsel has cleared this campaign in writing and you have its reference.
        </span>
      </p>
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Clearance reference</dt>
          <dd className="font-medium">{u.clearanceRef ?? "None"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Expires</dt>
          <dd className="font-medium">{u.expiresAt ? lagosLabel(u.expiresAt) : "Not set"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Unlocked by</dt>
          <dd className="font-medium">{u.requestedBy?.name ?? "Nobody"}</dd>
        </div>
        {u.note && (
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">Note</dt>
            <dd className="whitespace-pre-line">{u.note}</dd>
          </div>
        )}
      </dl>
      {!u.open && u.missing.length > 0 && (
        <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
          {u.missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {can("rewards.unlock") && (
          <Button variant="outline" onClick={() => setAsking(true)}>
            {u.prizesUnlocked ? "Change the unlock" : "Unlock prizes"}
          </Button>
        )}
      </div>
      {!can("rewards.unlock") && <p className="mt-2 text-xs text-muted-foreground">Only the owner can unlock prizes. Any admin can lock them.</p>}

      <ActionDialog
        open={asking}
        onOpenChange={setAsking}
        title="Unlock prizes"
        consequence="Prizes can be given out as soon as you confirm, while the campaign is live and until the expiry. Neighbours see the prize tier, the rules and the odds. Everything here is written to the audit log."
        confirmLabel="Unlock prizes"
        ready={ref.trim().length >= 3 && !!fromLagosInput(expires) && note.trim().length >= 5}
        onConfirm={async ({ note: extra }) => {
          if (!user) return;
          onChange(await requestUnlock(user, { clearanceRef: ref.trim(), expiresAt: fromLagosInput(expires)!, note: [note.trim(), extra].filter(Boolean).join("\n") }));
          toast.success("Prizes are unlocked.");
        }}
      >
        <Field label="Clearance or permit reference" htmlFor="rw-ref">
          <input id="rw-ref" className={fieldInputClass} value={ref} maxLength={120} onChange={(e) => setRef(e.target.value)} />
        </Field>
        <Field label="Unlock expires (Lagos time)" htmlFor="rw-exp">
          <input id="rw-exp" type="datetime-local" className={fieldInputClass} value={expires} min={toLagosInput(new Date().toISOString())} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <Field label="Note" htmlFor="rw-note" hint="Who cleared it, and what the clearance covers.">
          <textarea id="rw-note" rows={3} className={fieldInputClass} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={locking}
        onOpenChange={setLocking}
        destructive
        title="Lock prizes now"
        consequence="From the next play, nobody can get a prize and prize words disappear from every screen. Claims already made stay in Winners. Unlocking again needs the full process."
        confirmLabel="Lock prizes"
        reasons={["Counsel asked us to stop", "Suspected abuse", "Budget reached", "Clearance expired or withdrawn"]}
        onConfirm={async ({ reason, note: extra }) => {
          if (!user) return;
          onChange(await lockPrizes(user, [reason, extra].filter(Boolean).join(": ")));
          toast.success("Prizes are locked.");
        }}
      />
    </Panel>
  );
}

// ── Live ───────────────────────────────────────────────────────────────────

function LivePanel({ v }: { v: RewardsAdminView }) {
  const l = v.live;
  const stats = [
    ["Plays today", l.playsToday],
    ["No-prize outcomes", l.noPrizeToday],
    ["Prizes", l.prizesToday],
    ["Budget used", v.settings.dailyBudgetNaira ? `${naira(l.budgetUsedNaira)} of ${naira(v.settings.dailyBudgetNaira)}` : naira(l.budgetUsedNaira)],
    ["Flagged, to review", l.flaggedPending],
  ] as const;
  return (
    <Panel title={`Today (${l.day}, Lagos)`}>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted/50 p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-lg font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-3 text-sm font-semibold">Outcomes today</h3>
          <Bars rows={v.outcomes.filter((o) => o.today > 0 || o.enabled).map((o) => ({ label: o.label, value: o.today }))} />
        </div>
        <div>
          <h3 className="mb-3 text-sm font-semibold">By format</h3>
          <Bars rows={REWARD_FORMATS.map((f) => ({ label: FORMAT_NAMES[f], value: l.byFormat[f] ?? 0 }))} />
          {v.outcomes.some((o) => o.stock !== null) && (
            <>
              <h3 className="mt-5 mb-2 text-sm font-semibold">Stock left</h3>
              <ul className="space-y-1 text-sm">
                {v.outcomes
                  .filter((o) => o.stock !== null)
                  .map((o) => (
                    <li key={o.key} className="flex justify-between gap-3">
                      <span className="truncate">{o.label}</span>
                      <span className="tabular-nums">{o.stock}</span>
                    </li>
                  ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}

// ── Settings and content ───────────────────────────────────────────────────

type Draft = Pick<RewardSettingsView, "formats" | "fallbackKey" | "lifetimeCapNaira" | "dailyBudgetNaira" | "claimDays" | "retentionDays" | "content">;
const pickDraft = (s: RewardSettingsView): Draft => ({
  formats: { ...s.formats },
  fallbackKey: s.fallbackKey,
  lifetimeCapNaira: s.lifetimeCapNaira,
  dailyBudgetNaira: s.dailyBudgetNaira,
  claimDays: s.claimDays,
  retentionDays: s.retentionDays,
  content: { ...s.content },
});

function SettingsPanel({ v, onChange }: { v: RewardsAdminView; onChange: (v: RewardsAdminView) => void }) {
  const { user } = useAuth();
  const [d, setD] = useState<Draft>(() => pickDraft(v.settings));
  const [saving, setSaving] = useState(false);
  useEffect(() => setD(pickDraft(v.settings)), [v.settings]);
  const dirty = JSON.stringify(d) !== JSON.stringify(pickDraft(v.settings));
  const num = (k: "lifetimeCapNaira" | "dailyBudgetNaira" | "claimDays" | "retentionDays", label: string, hint?: string) => (
    <Field label={label} htmlFor={`rw-${k}`} hint={hint}>
      <input id={`rw-${k}`} type="number" min={0} inputMode="numeric" className={fieldInputClass} value={d[k]} onChange={(e) => setD({ ...d, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
    </Field>
  );
  const text = (k: keyof Draft["content"], label: string, rows: number, max: number) => (
    <Field label={label} htmlFor={`rw-c-${k}`}>
      <textarea id={`rw-c-${k}`} rows={rows} maxLength={max} className={fieldInputClass} value={d.content[k]} onChange={(e) => setD({ ...d, content: { ...d.content, [k]: e.target.value } })} />
    </Field>
  );

  const save = async () => {
    if (!user) return;
    setSaving(true);
    try {
      onChange(await updateRewardSettings(user, d));
      toast.success("Saved. Neighbours see it the next time they open the festive page.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="Formats, limits and wording">
      <fieldset>
        <legend className="text-sm font-semibold">Ways to open it</legend>
        <p className="text-xs text-muted-foreground">Each neighbour gets one of the switched-on ways at random each day, the same all day; they don&apos;t choose. Presentation only: the way never changes the odds.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {REWARD_FORMATS.map((f) => (
            <div key={f} className={cn("rounded-xl border p-3", d.formats[f] ? "border-primary/40" : "border-border")}>
              <label className="flex min-h-6 items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={d.formats[f]} onChange={(e) => setD({ ...d, formats: { ...d.formats, [f]: e.target.checked } })} className="accent-[var(--primary)]" />
                {FORMAT_NAMES[f]}
              </label>
            </div>
          ))}
        </div>
      </fieldset>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Fallback when a prize runs out" htmlFor="rw-fallback">
          <select id="rw-fallback" className={fieldInputClass} value={d.fallbackKey} onChange={(e) => setD({ ...d, fallbackKey: e.target.value })}>
            {v.outcomes
              .filter((o) => o.kind === "no_prize")
              .map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
          </select>
        </Field>
        {num("lifetimeCapNaira", "Lifetime prize cap per account (₦)")}
        {num("dailyBudgetNaira", "Daily prize budget (₦)", "0 means no prize can be given.")}
        {num("claimDays", "Days to send the claim form")}
        {num("retentionDays", "Days claim details are kept after closing")}
      </div>

      <h3 className="mt-6 text-sm font-semibold">Shown to neighbours only once prizes are unlocked</h3>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        {text("rules", "Official rules", 6, 6000)}
        <div className="space-y-4">
          {text("noPurchase", "“No purchase necessary” statement", 2, 400)}
          {text("sponsorDisclaimer", "Sponsor disclaimer", 2, 400)}
          <Field label="Clearance or permit reference shown" htmlFor="rw-c-permitRef" hint="Left empty, the unlock's clearance reference is shown.">
            <input id="rw-c-permitRef" className={fieldInputClass} maxLength={120} value={d.content.permitRef} onChange={(e) => setD({ ...d, content: { ...d.content, permitRef: e.target.value } })} />
          </Field>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        {dirty && (
          <Button variant="outline" onClick={() => setD(pickDraft(v.settings))}>
            Undo changes
          </Button>
        )}
        <Button disabled={!dirty} loading={saving} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </Panel>
  );
}

// ── Catalogue ──────────────────────────────────────────────────────────────

function OutcomeTable({ rows, locked, fallbackKey, onChange }: { rows: RewardOutcomeAdmin[]; locked?: boolean; fallbackKey: string; onChange: (v: RewardsAdminView) => void }) {
  const [editing, setEditing] = useState<RewardOutcomeAdmin | null>(null);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <th className="px-4 py-2.5">Outcome</th>
              <th className="px-3 py-2.5">On</th>
              <th className="px-3 py-2.5 text-right">Weight</th>
              <th className="px-3 py-2.5 text-right">Stock</th>
              <th className="px-3 py-2.5 text-right">Daily cap</th>
              <th className="px-3 py-2.5 text-right">Value</th>
              <th className="px-3 py-2.5 text-right">Today</th>
              <th className="w-16 px-3 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.key} className={cn("border-b border-border last:border-0", locked && "text-muted-foreground")}>
                <td className="px-4 py-2.5">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    {locked && <Lock className="size-3.5 shrink-0" aria-label="Locked" />}
                    {o.label}
                    {o.key === fallbackKey && <span className="rounded-full bg-primary/10 px-1.5 text-[11px] font-semibold text-primary">fallback</span>}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {o.prizeType ? PRIZE_TYPE_NAMES[o.prizeType] : o.description}
                    {o.minActiveDays ? ` · active ${o.minActiveDays}+ of ${ACTIVE_WINDOW_DAYS} days` : ""}
                  </span>
                </td>
                <td className="px-3 py-2.5">{o.enabled ? "Yes" : "No"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{o.weight}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{o.stock ?? "∞"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{o.dailyCap ?? "∞"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{o.kind === "prize" ? naira(o.valueNaira ?? 0) : "–"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{o.today}</td>
                <td className="px-3 py-2.5 text-right">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(o)}>
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <OutcomeDialog o={editing} onClose={() => setEditing(null)} onChange={onChange} />}
    </>
  );
}

function OutcomeDialog({ o, onClose, onChange }: { o: RewardOutcomeAdmin; onClose: () => void; onChange: (v: RewardsAdminView) => void }) {
  const { user } = useAuth();
  const [f, setF] = useState({ label: o.label, description: o.description, weight: String(o.weight), stock: o.stock === null ? "" : String(o.stock), dailyCap: o.dailyCap === null ? "" : String(o.dailyCap), enabled: o.enabled, value: String(o.valueNaira ?? 0), minActive: o.minActiveDays === null ? "" : String(o.minActiveDays) });
  const int = (s: string) => Math.max(0, Math.floor(Number(s) || 0));
  return (
    <ActionDialog
      open
      onOpenChange={(x) => !x && onClose()}
      title={`Edit “${o.label}”`}
      consequence={o.kind === "prize" ? "Prize rows can be prepared now; they can only be given out once the prize tier is unlocked. Saved to the audit log." : "Changes the chance of this outcome from the next play. Saved to the audit log."}
      confirmLabel="Save"
      requireReason={false}
      ready={f.label.trim().length >= 2}
      onConfirm={async () => {
        if (!user) return;
        onChange(
          await updateRewardOutcome(user, o.key, {
            label: f.label.trim(),
            description: f.description.trim(),
            weight: int(f.weight),
            stock: f.stock.trim() === "" ? null : int(f.stock),
            dailyCap: f.dailyCap.trim() === "" ? null : int(f.dailyCap),
            enabled: f.enabled,
            ...(o.kind === "prize" && { valueNaira: int(f.value), minActiveDays: f.minActive.trim() === "" ? null : Math.min(ACTIVE_WINDOW_DAYS, Math.max(1, int(f.minActive))) }),
          }),
        );
        toast.success("Saved.");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Label" htmlFor="oc-label" className="sm:col-span-2">
          <input id="oc-label" className={fieldInputClass} maxLength={60} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
        </Field>
        <Field label="Description" htmlFor="oc-desc" className="sm:col-span-2">
          <input id="oc-desc" className={fieldInputClass} maxLength={200} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <Field label="Weight" htmlFor="oc-weight">
          <input id="oc-weight" type="number" min={0} className={fieldInputClass} value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} />
        </Field>
        {o.kind === "prize" && (
          <Field label="Value (₦)" htmlFor="oc-value">
            <input id="oc-value" type="number" min={0} className={fieldInputClass} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
          </Field>
        )}
        {o.kind === "prize" && (
          <Field label={`Only for neighbours active on at least … of the last ${ACTIVE_WINDOW_DAYS} days`} htmlFor="oc-active" hint="Posting, replying, voting or saying they're going counts; reactions don't. Empty means anyone. For a big, rare prize like the AI trial, keep it high (20) with a small weight and stock." className="sm:col-span-2">
            <input id="oc-active" type="number" min={1} max={ACTIVE_WINDOW_DAYS} className={fieldInputClass} value={f.minActive} onChange={(e) => setF({ ...f, minActive: e.target.value })} />
          </Field>
        )}
        <Field label="Stock" htmlFor="oc-stock" hint="Empty means unlimited.">
          <input id="oc-stock" type="number" min={0} className={fieldInputClass} value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} />
        </Field>
        <Field label="Daily cap" htmlFor="oc-cap" hint="Empty means unlimited.">
          <input id="oc-cap" type="number" min={0} className={fieldInputClass} value={f.dailyCap} onChange={(e) => setF({ ...f, dailyCap: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
          <input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} className="accent-[var(--primary)]" />
          Enabled
        </label>
      </div>
    </ActionDialog>
  );
}

// ── Flagged plays ──────────────────────────────────────────────────────────

const FLAG_WORDS: Record<string, string> = {
  shared_device: "Same device as another player",
  network_cluster: "Many players on one network",
  invite_same_device_as_inviter: "Invite: same device as inviter",
  invite_shared_device: "Invite: shared device",
  invite_shared_network: "Invite: shared network",
};

function FlaggedPanel() {
  const { user } = useAuth();
  const [rows, setRows] = useState<FlaggedPlay[] | null>(null);
  const [acting, setActing] = useState<{ play: FlaggedPlay; decision: "cleared" | "confirmed" } | null>(null);
  useEffect(() => {
    if (user) getFlaggedPlays(user).then(setRows, () => setRows([]));
  }, [user]);
  return (
    <Panel title="Flagged plays to review" padded={false}>
      <p className="border-b border-border px-5 py-2.5 text-xs text-muted-foreground">A flagged account never gets a prize. Clear it if it looks genuine, or confirm it to keep the flag on record.</p>
      {rows === null ? (
        <div className="m-5 h-16 animate-pulse rounded-xl bg-muted" />
      ) : rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">Nothing to review.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium">
                  {p.displayName} <span className="font-normal text-muted-foreground">· {p.day} · {FORMAT_NAMES[p.format]} · {p.outcome}</span>
                </p>
                <p className="text-xs text-muted-foreground">{p.reasons.map((r) => FLAG_WORDS[r] ?? r).join(", ")}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setActing({ play: p, decision: "cleared" })}>
                  Clear
                </Button>
                <Button size="sm" variant="outline" onClick={() => setActing({ play: p, decision: "confirmed" })}>
                  Confirm
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {acting && (
        <ActionDialog
          open
          onOpenChange={(x) => !x && setActing(null)}
          title={acting.decision === "cleared" ? "Clear this flag" : "Confirm this flag"}
          consequence={acting.decision === "cleared" ? "The play is marked as genuine. Its outcome doesn't change." : "The play stays flagged on record. Their outcome doesn't change."}
          confirmLabel={acting.decision === "cleared" ? "Clear" : "Confirm"}
          reasons={acting.decision === "cleared" ? ["Household sharing a phone", "Office or estate Wi-Fi", "Checked with the neighbour"] : ["Duplicate accounts", "Coordinated farming", "Other abuse"]}
          onConfirm={async ({ reason, note }) => {
            if (!user) return;
            await reviewPlay(user, acting.play.id, acting.decision, [reason, note].filter(Boolean).join(": "));
            setRows((r) => r?.filter((x) => x.id !== acting.play.id) ?? null);
            toast.success("Recorded.");
          }}
        />
      )}
    </Panel>
  );
}
