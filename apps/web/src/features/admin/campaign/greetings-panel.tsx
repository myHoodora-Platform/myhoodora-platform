"use client";

import { useState } from "react";
import { Bell, Check, Download, Eye, ImagePlus, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@myhoodora/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@myhoodora/ui/dialog";
import { cn } from "@myhoodora/ui/utils";
import {
  ACCENT,
  accentOf,
  ANNOUNCEMENT_ACCENTS,
  ANNOUNCEMENT_CAPS,
  announcementBadge,
  GREETING_ART,
  GREETING_ARTS,
  GREETING_PUSH_GRACE_HOURS,
  greetingPicture,
  layoutOf,
  ringGradient,
  type AdminGreeting,
  type AdminGreetingInput,
  type AnnouncementAudience,
  type AnnouncementPlatform,
  type GreetingArt,
} from "@myhoodora/api-contract/greetings";
import { ActionDialog } from "@/components/admin/action-dialog";
import { AdminProblem } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { Field, fieldInputClass } from "@/components/shared/field";
import { useAuth } from "@/context/AuthContext";
import { GreetingDialog } from "@/features/greetings/greeting-dialog";
import { FestiveSheet, FestiveStrip, type FestiveMessage } from "@/features/greetings/greeting-layouts";
import { listHoods } from "@/lib/api/admin/community";
import { errorMessage } from "@/lib/api/client";
import { createGreeting, deleteGreeting, listGreetings, updateGreeting } from "@/lib/api/greetings";
import { PHOTO_ACCEPT, uploadMedia } from "@/lib/api/media";
import { fromLagosInput, lagosLabel, toLagosInput } from "../seasons/lagos-time";
import { PLACES } from "../support/broadcasts-page";
import { useAdminQuery } from "../use-admin-query";
import { LayoutPicker, layoutName } from "./layout-picker";

type Form = AdminGreetingInput & { sponsor?: { name: string; logoUrl?: string } | null };

const BLANK: Form = {
  label: "",
  art: "none",
  imageUrl: null,
  wideImageUrl: null,
  title: "",
  body: "",
  button: "",
  href: "/news-feed",
  push: true,
  enabled: false,
  layout: "popup",
  kind: "official",
  sponsor: null,
  audience: { type: "all" },
  platforms: ["web", "app"],
  repeat: { times: 1, gapDays: 3 },
  accent: "brand",
};

const ours = (art: GreetingArt | undefined): art is Exclude<GreetingArt, "none"> => !!art && art !== "none";
const tallOf = (g: Pick<Form, "art" | "imageUrl">) => g.imageUrl ?? (ours(g.art) ? greetingPicture(g.art, "popup") : null);
const wideOf = (g: Pick<Form, "art" | "imageUrl" | "wideImageUrl">) => g.wideImageUrl ?? (g.imageUrl ? null : ours(g.art) ? greetingPicture(g.art, "wide") : null);

/** The form as neighbours will see it. */
function asMessage(g: Form): FestiveMessage {
  const tall = tallOf(g);
  const wide = wideOf(g);
  const alt = g.imageUrl || g.wideImageUrl ? g.title || "Your picture" : ours(g.art) ? GREETING_ART[g.art].text : "";
  return {
    title: g.title || "Your title",
    body: g.body || "A line or two for your neighbours.",
    button: g.button || "Open",
    href: g.href ?? "/news-feed",
    picture: tall ? { src: tall, alt, width: 4, height: 5 } : wide ? { src: wide, alt, width: 2, height: 1 } : null,
    wide: wide ? { src: wide, alt } : null,
    accent: accentOf(g.accent),
    badge: { label: announcementBadge({ kind: g.kind, sponsor: g.sponsor }), logo: g.sponsor?.logoUrl ?? null, sponsored: g.kind === "sponsored" },
  };
}

function statusOf(g: AdminGreeting): [string, string] {
  const quiet = "bg-muted text-muted-foreground";
  if (Date.parse(g.endsAt) <= Date.now()) return ["Over", quiet];
  if (!g.enabled) return ["Off", quiet];
  return g.live ? ["On now", "bg-primary/15 text-primary"] : ["Scheduled", "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"];
}

const audienceName = (a: AnnouncementAudience, hoods = 0) => (a.type === "all" ? "Every verified neighbour" : a.type === "unverified" ? "People not in a Hood yet" : `${hoods || a.hoodIds.length} chosen Hood${(hoods || a.hoodIds.length) === 1 ? "" : "s"}`);
const platformName = (p: AnnouncementPlatform[]) => (p.length === 2 ? "web and app" : p[0] === "web" ? "website only" : "app only");
const repeatName = (r: { times: number; gapDays: number }) => (r.times === 1 ? "Once each" : `Up to ${r.times} times each, ${r.gapDays} day${r.gapDays === 1 ? "" : "s"} apart`);

/** Whether switching it on sends a push, and when. */
function pushPlan(g: AdminGreeting): string {
  if (g.kind === "sponsored") return "Sponsored ones never send a push.";
  if (!g.push) return "No push goes out: people only see it when they open myHoodora.";
  if (!g.platforms.includes("app")) return "It's for the website only, so no push goes out.";
  if (g.pushedAt) return "Its push has already gone out and won't be sent again.";
  const late = Date.now() - Date.parse(g.startsAt);
  const who = audienceName(g.audience).toLowerCase();
  if (late < 0) return `The push goes to ${who} on ${lagosLabel(g.startsAt)}, Lagos time, unless it's night then or another push already went that day.`;
  return late < GREETING_PUSH_GRACE_HOURS * 3_600_000 ? `Its time has come, so the push goes to ${who} within a minute (never between 9 pm and 8 am, and one a day at most).` : "It's too long after its time for a push, so people only see it when they open myHoodora.";
}

/**
 * Admin → Announcements (contract §54), also in the Festive hub: pop-ups, sheets and strips for festive
 * greetings, news, reminders or a sponsor, each on its own switch, for whoever and as often as chosen.
 */
export function GreetingsPanel({ title = "Announcements" }: { title?: string }) {
  const { user } = useAuth();
  const list = useAdminQuery((u) => listGreetings(u), "greetings");
  const [editing, setEditing] = useState<AdminGreeting | "new" | null>(null);
  const [showing, setShowing] = useState<Form | null>(null);
  const [switching, setSwitching] = useState<AdminGreeting | null>(null);

  return (
    <Panel title={title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1 text-sm text-muted-foreground">
          <p>A pop-up, a sheet or a strip on the feed, with a push if you like: festive greetings, news, reminders, or a sponsor&apos;s message. Each stays off until you switch it on.</p>
          <p className="text-xs">
            Whatever is switched on, nobody sees more than {ANNOUNCEMENT_CAPS.perDay} pop-up or sheet a day or {ANNOUNCEMENT_CAPS.perWeek} a week, nor {ANNOUNCEMENT_CAPS.sponsoredPerWeek} sponsored one a week, nor any on their first day. Pushes never go between {ANNOUNCEMENT_CAPS.quietFrom}:00 and 0{ANNOUNCEMENT_CAPS.quietUntil}:00, and at most one a day. A strip on the feed doesn&apos;t count toward the daily limit.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
          <Plus className="size-4" aria-hidden /> New announcement
        </Button>
      </div>
      {list.error && !list.data ? (
        <AdminProblem error={list.error} onRetry={list.refetch} />
      ) : !list.data ? (
        <div className="mt-4 h-64 animate-pulse rounded-2xl bg-muted" aria-label="Loading" />
      ) : (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.data.map((g) => {
            const [status, tone] = statusOf(g);
            const ran = g.stats.seen > 0 || g.pushedAt;
            const picture = wideOf(g) ?? tallOf(g);
            return (
              <li key={g.key} className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
                <button type="button" onClick={() => setShowing(formOf(g))} className="group relative block" aria-label={`See ${g.label} as neighbours will`}>
                  {picture ? (
                    // eslint-disable-next-line @next/next/no-img-element -- ours, or a picture staff uploaded
                    <img src={picture} alt="" className="aspect-[2/1] w-full bg-muted object-cover" loading="lazy" />
                  ) : (
                    <div className="aspect-[2/1] w-full" style={{ background: ringGradient(accentOf(g.accent)) }} />
                  )}
                  <span className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-[#17302c] shadow-sm group-hover:bg-white">
                    <Eye className="size-3.5" aria-hidden /> Preview
                  </span>
                  {g.kind === "sponsored" && <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white">Sponsored · {g.sponsor?.name}</span>}
                </button>
                <div className="flex flex-1 flex-col p-4">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {g.label} <span className={cn("rounded-full px-2 py-0.5 text-xs", tone)}>{status}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {lagosLabel(g.startsAt)} to {lagosLabel(g.endsAt)}
                  </p>
                  <p className="mt-3 text-sm font-semibold">{g.title}</p>
                  <p className="line-clamp-3 text-sm text-muted-foreground">{g.body}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {audienceName(g.audience)} · {platformName(g.platforms)} · {repeatName(g.repeat)}
                  </p>
                  {ran ? (
                    <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-muted/50 p-3 text-center">
                      {(
                        [
                          ["Saw it", g.stats.seen],
                          ["Pressed the button", g.stats.tapped],
                          ["Opened the push", g.stats.pushed.opened],
                        ] as const
                      ).map(([label, n]) => (
                        <div key={label} className="flex flex-col-reverse justify-end">
                          <dt className="text-[11px] leading-tight text-muted-foreground">{label}</dt>
                          <dd className="text-lg font-bold tabular-nums">{n.toLocaleString()}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Bell className="size-3.5 shrink-0" aria-hidden /> {layoutName(layoutOf(g.layout))}, {g.kind !== "sponsored" && g.push && g.platforms.includes("app") ? "with a push as it begins" : "no push"}
                    </p>
                  )}
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                    {status !== "Over" && (
                      <Button size="sm" variant={g.enabled ? "outline" : "default"} onClick={() => setSwitching(g)}>
                        {g.enabled ? "Switch off" : "Switch on"}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setEditing(g)}>
                      Edit
                    </Button>
                    {!g.imageUrl && ours(g.art) && (
                      <a href={greetingPicture(g.art, "poster")} download={`myhoodora-${g.art}.jpg`} className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline" title="A tall poster for WhatsApp Status and Instagram">
                        <Download className="size-3.5" aria-hidden /> Poster
                      </a>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {showing && <Preview form={showing} onClose={() => setShowing(null)} />}
      {editing && (
        <Editor
          greeting={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(rows) => {
            list.setData(rows);
            setEditing(null);
          }}
        />
      )}
      {switching && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setSwitching(null)}
          title={`Switch ${switching.enabled ? "off" : "on"} “${switching.label}”?`}
          consequence={
            switching.enabled
              ? `It stops showing within a minute.${switching.push && !switching.pushedAt && switching.kind !== "sponsored" ? " Its push won't go out." : ""}`
              : `${switching.live || Date.parse(switching.startsAt) <= Date.now() ? "It starts showing within a minute" : `It starts showing on ${lagosLabel(switching.startsAt)}`}, to ${audienceName(switching.audience).toLowerCase()} on the ${platformName(switching.platforms)}. ${pushPlan(switching)}`
          }
          requireReason={false}
          destructive={switching.enabled}
          confirmLabel={switching.enabled ? "Switch off" : "Switch on"}
          onConfirm={async () => {
            if (!user) return;
            list.setData(await updateGreeting(user, switching.key, { enabled: !switching.enabled }));
            toast.success(switching.enabled ? "It's off." : "It's on.");
          }}
        />
      )}
    </Panel>
  );
}

const formOf = (g: AdminGreeting): Form => ({
  label: g.label,
  art: g.art,
  imageUrl: g.imageUrl,
  wideImageUrl: g.wideImageUrl,
  title: g.title,
  body: g.body,
  button: g.button,
  href: g.href,
  push: g.push,
  startsAt: g.startsAt,
  endsAt: g.endsAt,
  layout: layoutOf(g.layout),
  kind: g.kind,
  sponsor: g.sponsor ? { name: g.sponsor.name, ...(g.sponsor.logoUrl && { logoUrl: g.sponsor.logoUrl }) } : null,
  audience: g.audience,
  platforms: g.platforms,
  repeat: g.repeat,
  accent: accentOf(g.accent),
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-2xl border border-border p-4">
      <legend className="px-1 text-sm font-bold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold", on ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted")}>
      {on && <Check className="size-3.5" aria-hidden />} {children}
    </button>
  );
}

function Editor({ greeting, onClose, onSaved }: { greeting: AdminGreeting | null; onClose: () => void; onSaved: (rows: AdminGreeting[]) => void }) {
  const { user } = useAuth();
  const [form, setForm] = useState<Form>(() => (greeting ? formOf(greeting) : BLANK));
  const [busy, setBusy] = useState<"save" | "upload" | "delete" | null>(null);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const [previewing, setPreviewing] = useState(false);
  const hoods = useAdminQuery((u) => listHoods(u, { pageSize: 100, sort: "name:asc" }), "ann-hoods");
  const sponsored = form.kind === "sponsored";
  const audience = form.audience ?? { type: "all" };
  const platforms = form.platforms ?? ["web", "app"];
  const repeat = form.repeat ?? { times: 1, gapDays: 3 };
  const ready =
    (form.label ?? "").trim().length > 1 &&
    (form.title ?? "").trim().length > 2 &&
    (form.body ?? "").trim().length > 9 &&
    (form.button ?? "").trim().length > 1 &&
    !!form.startsAt &&
    !!form.endsAt &&
    (!sponsored || (form.sponsor?.name ?? "").trim().length > 1) &&
    (audience.type !== "hood" || audience.hoodIds.length > 0);

  const run = async (kind: "save" | "upload" | "delete", job: () => Promise<void>) => {
    setBusy(kind);
    try {
      await job();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const upload = (pick: (url: string) => Partial<Form>) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f && user) void run("upload", async () => set(pick((await uploadMedia(user, f, "ad")).url)));
  };
  const togglePlatform = (p: AnnouncementPlatform) => {
    const next = platforms.includes(p) ? platforms.filter((x) => x !== p) : [...platforms, p];
    if (next.length) set({ platforms: next });
  };
  const toggleHood = (id: string) => {
    const ids = audience.type === "hood" ? audience.hoodIds : [];
    set({ audience: { type: "hood", hoodIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] } });
  };
  const save = () => {
    // Only what this kind uses: a sponsor only on a sponsored one.
    const body: Form = { ...form, sponsor: sponsored ? { name: form.sponsor!.name.trim(), ...(form.sponsor?.logoUrl && { logoUrl: form.sponsor.logoUrl }) } : null, ...(sponsored && { push: false }) };
    if (!greeting) delete (body as Partial<Form>).enabled;
    return greeting ? updateGreeting(user!, greeting.key, body) : createGreeting(user!, body);
  };
  if (!user) return null;
  const picture = tallOf(form);
  const wide = wideOf(form);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{greeting ? `Edit “${greeting.label}”` : "New announcement"}</DialogTitle>
          <DialogDescription>{greeting ? "Changes reach everyone within a minute." : "For a festive greeting, news, a reminder or a sponsor. It stays off until you switch it on."}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
          <div className="space-y-4">
            <Section title="Words">
              <Field label="Name (staff only)" htmlFor="gr-label">
                <input id="gr-label" maxLength={60} value={form.label} onChange={(e) => set({ label: e.target.value })} placeholder="Water supply update" className={fieldInputClass} />
              </Field>
              <Field label="Title" htmlFor="gr-title">
                <input id="gr-title" maxLength={60} value={form.title} onChange={(e) => set({ title: e.target.value })} className={fieldInputClass} />
              </Field>
              <Field label="Message" htmlFor="gr-body" hint={`${(form.body ?? "").length} of 240`}>
                <textarea id="gr-body" rows={3} maxLength={240} value={form.body} onChange={(e) => set({ body: e.target.value })} className={fieldInputClass} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Button" htmlFor="gr-button">
                  <input id="gr-button" maxLength={24} value={form.button} onChange={(e) => set({ button: e.target.value })} placeholder="See the update" className={fieldInputClass} />
                </Field>
                <Field label="It opens" htmlFor="gr-href">
                  <select id="gr-href" value={form.href} onChange={(e) => set({ href: e.target.value })} className={fieldInputClass}>
                    {PLACES.map(([path, label]) => (
                      <option key={path} value={path}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </Section>

            <Section title="From">
              <div className="flex flex-wrap gap-2">
                <Choice on={!sponsored} onClick={() => set({ kind: "official" })}>
                  myHoodora
                </Choice>
                <Choice on={sponsored} onClick={() => set({ kind: "sponsored", push: false, sponsor: form.sponsor ?? { name: "" } })}>
                  A sponsor
                </Choice>
              </div>
              {sponsored && (
                <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
                  <Field label="Sponsor's name" htmlFor="gr-sponsor" hint="Shown on it as “Sponsored · name”.">
                    <input id="gr-sponsor" maxLength={60} value={form.sponsor?.name ?? ""} onChange={(e) => set({ sponsor: { ...form.sponsor, name: e.target.value } })} placeholder="Mama Put Kitchen" className={fieldInputClass} />
                  </Field>
                  <label className="mb-6 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2 text-sm font-semibold hover:bg-muted">
                    {form.sponsor?.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- the sponsor's logo
                      <img src={form.sponsor.logoUrl} alt="" className="size-5 rounded object-cover" />
                    ) : (
                      <ImagePlus className="size-4" aria-hidden />
                    )}
                    {form.sponsor?.logoUrl ? "Change logo" : "Logo"}
                    <input type="file" accept={PHOTO_ACCEPT} className="sr-only" disabled={!!busy} onChange={upload((url) => ({ sponsor: { name: form.sponsor?.name ?? "", logoUrl: url } }))} />
                  </label>
                </div>
              )}
              {sponsored && <p className="text-xs text-muted-foreground">A sponsored one never sends a push, reaches each person at most once a week, and is always labelled as sponsored.</p>}
            </Section>

            <Section title="Who and where">
              <div className="flex flex-wrap gap-2">
                <Choice on={audience.type === "all"} onClick={() => set({ audience: { type: "all" } })}>
                  Every verified neighbour
                </Choice>
                <Choice on={audience.type === "hood"} onClick={() => set({ audience: { type: "hood", hoodIds: audience.type === "hood" ? audience.hoodIds : [] } })}>
                  Chosen Hoods
                </Choice>
                <Choice on={audience.type === "unverified"} onClick={() => set({ audience: { type: "unverified" } })}>
                  Not in a Hood yet
                </Choice>
              </div>
              {audience.type === "hood" && (
                <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-xl border border-border p-3">
                  {!hoods.data ? (
                    <span className="text-sm text-muted-foreground">Loading Hoods…</span>
                  ) : (
                    hoods.data.items.map((h) => (
                      <Choice key={h.id} on={audience.hoodIds.includes(h.id)} onClick={() => toggleHood(h.id)}>
                        {h.name}
                      </Choice>
                    ))
                  )}
                </div>
              )}
              <div>
                <p className="mb-2 text-sm font-semibold">On</p>
                <div className="flex flex-wrap gap-2">
                  <Choice on={platforms.includes("app")} onClick={() => togglePlatform("app")}>
                    The app
                  </Choice>
                  <Choice on={platforms.includes("web")} onClick={() => togglePlatform("web")}>
                    The website
                  </Choice>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Starts (Lagos time)" htmlFor="gr-start">
                  <input id="gr-start" type="datetime-local" value={toLagosInput(form.startsAt)} onChange={(e) => set({ startsAt: fromLagosInput(e.target.value) ?? undefined })} className={fieldInputClass} />
                </Field>
                <Field label="Ends (Lagos time)" htmlFor="gr-end">
                  <input id="gr-end" type="datetime-local" value={toLagosInput(form.endsAt)} onChange={(e) => set({ endsAt: fromLagosInput(e.target.value) ?? undefined })} className={fieldInputClass} />
                </Field>
              </div>
            </Section>

            <Section title="How often">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Times each person sees it" htmlFor="gr-times">
                  <select id="gr-times" value={repeat.times} onChange={(e) => set({ repeat: { ...repeat, times: Number(e.target.value) } })} className={fieldInputClass}>
                    {Array.from({ length: ANNOUNCEMENT_CAPS.maxTimes }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? "Once" : `Up to ${n} times`}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Days between" htmlFor="gr-gap" hint={repeat.times === 1 ? "Only matters if it comes back." : undefined}>
                  <select id="gr-gap" value={repeat.gapDays} disabled={repeat.times === 1} onChange={(e) => set({ repeat: { ...repeat, gapDays: Number(e.target.value) } })} className={fieldInputClass}>
                    {[1, 2, 3, 5, 7, 14, 30].map((n) => (
                      <option key={n} value={n}>
                        {n} day{n === 1 ? "" : "s"}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4" checked={!sponsored && (form.push ?? true)} disabled={sponsored || !!greeting?.pushedAt || !platforms.includes("app")} onChange={(e) => set({ push: e.target.checked })} />
                <span>
                  Send a push as it begins
                  <span className="block text-xs text-muted-foreground">
                    {sponsored ? "Never for a sponsored one." : !platforms.includes("app") ? "Only when it's on the app." : greeting?.pushedAt ? `Sent ${lagosLabel(greeting.pushedAt)}. It only ever goes once.` : "Once, to the same people. Never at night, and at most one a day."}
                  </span>
                </span>
              </label>
              <LayoutPicker value={layoutOf(form.layout)} onChange={(layout) => set({ layout })} />
            </Section>
          </div>

          <div className="space-y-4">
            <Section title="Picture">
              {picture || wide ? (
                // eslint-disable-next-line @next/next/no-img-element -- ours, or a picture staff uploaded
                <img src={(wide ?? picture)!} alt="" className={cn("w-full rounded-xl object-cover ring-1 ring-border", wide ? "aspect-[2/1]" : "aspect-[4/5]")} />
              ) : (
                <div className="flex aspect-[2/1] w-full items-center justify-center rounded-xl text-sm font-semibold text-white" style={{ background: ringGradient(accentOf(form.accent)) }}>
                  Words only
                </div>
              )}
              <div className="grid grid-cols-4 gap-1.5">
                {GREETING_ARTS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-label={GREETING_ART[a].name}
                    title={GREETING_ART[a].name}
                    aria-pressed={!form.imageUrl && !form.wideImageUrl && form.art === a}
                    onClick={() => set({ art: a, imageUrl: null, wideImageUrl: null })}
                    className={cn("overflow-hidden rounded-lg ring-1 ring-border", !form.imageUrl && !form.wideImageUrl && form.art === a && "ring-2 ring-primary")}
                  >
                    {ours(a) ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a small choice of picture
                      <img src={greetingPicture(a, "popup")} alt="" className="aspect-[4/5] w-full object-cover" />
                    ) : (
                      <span className="flex aspect-[4/5] w-full items-center justify-center bg-muted text-muted-foreground">
                        <X className="size-4" aria-hidden />
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-2 py-2 text-xs font-semibold hover:bg-muted">
                  <ImagePlus className="size-4" aria-hidden /> {form.wideImageUrl ? "Wide ✓" : "Wide (2:1)"}
                  <input type="file" accept={PHOTO_ACCEPT} className="sr-only" disabled={!!busy} onChange={upload((url) => ({ wideImageUrl: url }))} />
                </label>
                <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-2 py-2 text-xs font-semibold hover:bg-muted">
                  <ImagePlus className="size-4" aria-hidden /> {form.imageUrl ? "Tall ✓" : "Tall (4:5)"}
                  <input type="file" accept={PHOTO_ACCEPT} className="sr-only" disabled={!!busy} onChange={upload((url) => ({ imageUrl: url }))} />
                </label>
              </div>
              <p className="text-xs text-muted-foreground">{busy === "upload" ? "Uploading…" : "Wide (1200 by 600) for sheets, strips and computers; tall (1080 by 1350) for pop-ups on phones. One is enough; none is fine too."}</p>
            </Section>
            <Section title="Colours">
              <div className="grid grid-cols-2 gap-2">
                {ANNOUNCEMENT_ACCENTS.map((a) => (
                  <button key={a} type="button" aria-pressed={accentOf(form.accent) === a} onClick={() => set({ accent: a })} className={cn("flex items-center gap-2 rounded-xl border p-2 text-sm font-semibold", accentOf(form.accent) === a ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted")}>
                    <span className="size-5 shrink-0 rounded-full" style={{ background: ringGradient(a) }} aria-hidden />
                    {ACCENT[a].name}
                  </button>
                ))}
              </div>
            </Section>
            <Button type="button" variant="outline" className="w-full" onClick={() => setPreviewing(true)}>
              <Eye className="size-4" aria-hidden /> Preview as {layoutName(layoutOf(form.layout)).toLowerCase()}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {greeting?.custom && (
            <Button variant="outline" className="mr-auto" loading={busy === "delete"} onClick={() => void run("delete", async () => onSaved(await deleteGreeting(user, greeting.key)))}>
              Delete
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {previewing && <Preview form={form} onClose={() => setPreviewing(false)} />}
          <Button
            disabled={!ready || !!busy}
            loading={busy === "save"}
            onClick={() =>
              void run("save", async () => {
                onSaved(await save());
                toast.success(greeting ? "Saved." : "Added. Switch it on when you're ready.");
              })
            }
          >
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** As neighbours will see it, in the layout chosen. A strip is shown as it sits on the feed. */
function Preview({ form, onClose }: { form: Form; onClose: () => void }) {
  const message = asMessage(form);
  const layout = layoutOf(form.layout);
  if (layout === "sheet") return <FestiveSheet message={message} onClose={onClose} />;
  if (layout === "strip")
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>At the top of the feed</DialogTitle>
            <DialogDescription>It stays there until they close it or press its link.</DialogDescription>
          </DialogHeader>
          <FestiveStrip message={message} onClose={onClose} />
        </DialogContent>
      </Dialog>
    );
  return <GreetingDialog message={message} onClose={onClose} />;
}
