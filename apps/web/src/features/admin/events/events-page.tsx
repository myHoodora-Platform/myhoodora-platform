"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CalendarClock, CalendarDays, MapPin } from "lucide-react";
import type { ScheduledStatus, TeamEvent } from "@myhoodora/api-contract/hood-content";
import { Button } from "@myhoodora/ui/button";
import { cn } from "@myhoodora/ui/utils";
import { ActionDialog } from "@/components/admin/action-dialog";
import { AdminProblem, EmptyBody } from "@/components/admin/admin-states";
import { Panel } from "@/components/admin/detail";
import { AdminPageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { Field, fieldInputClass } from "@/components/shared/field";
import { PhotoPicker } from "@/components/shared/image-picker";
import { useAuth } from "@/context/AuthContext";
import { composeTeamPost, listAllOpenHoods, listTeamEvents, takeDownTeamEvent } from "@/lib/api/admin/hood-content";
import type { AdminHood } from "@/lib/api/admin/types";
import { isVideoUrl } from "@/lib/media/media-url";
import { EMPTY_CHOICE, HoodPicker, hoodsFor, toTarget, type HoodChoice } from "../hood-content/hood-picker";
import { fromLagosInput, lagosLabel } from "../seasons/lagos-time";
import { useAdminSession } from "../session";
import { useAdminQuery } from "../use-admin-query";
import { EMPTY_EVENT, eventProblem, toComposeInput, type EventDraft } from "./event-draft";

type When = "upcoming" | "past";

/** Nothing chosen to start with: posting to every Hood is a deliberate choice. */
const NO_HOODS: HoodChoice = { ...EMPTY_CHOICE, mode: "hoods" };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** `/admin/events`: post an event as the Hood Team to all, some or one Hood, and see or take down the ones posted. */
export function EventsPage() {
  const { can } = useAdminSession();
  const editable = can("content.manage");
  const [when, setWhen] = useState<When>("upcoming");
  const hoods = useAdminQuery(listAllOpenHoods, "events:hoods");
  const events = useAdminQuery((u) => listTeamEvents(u, when), `events:${when}`);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        crumbs={[{ label: "Content" }, { label: "Events" }]}
        title="Events"
        description="Post an event to every Hood, the Hoods in a city, or the ones you choose. It goes out from the official Hood Team account, and neighbours can answer Going or Interested."
      />
      {editable ? (
        <EventForm hoods={hoods.data} hoodsError={hoods.error} onRetryHoods={() => void hoods.refetch()} onPosted={() => void events.refetch()} />
      ) : (
        <p className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">You can look around. Admins post and take down events.</p>
      )}

      <Panel
        title="Posted events"
        padded={false}
        action={
          <div role="group" aria-label="Show" className="flex gap-1 rounded-xl bg-muted p-1">
            {(["upcoming", "past"] as const).map((w) => (
              <button key={w} type="button" aria-pressed={when === w} onClick={() => setWhen(w)} className={cn("rounded-lg px-3 py-1 text-sm font-semibold", when === w ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {w === "upcoming" ? "Upcoming" : "Past"}
              </button>
            ))}
          </div>
        }
      >
        {events.error ? (
          <AdminProblem error={events.error} onRetry={() => void events.refetch()} />
        ) : !events.data ? (
          <p className="p-5 text-sm text-muted-foreground">Loading…</p>
        ) : events.data.length === 0 ? (
          <EmptyBody icon={CalendarDays} title={when === "upcoming" ? "No upcoming events" : "No past events"} description="Events posted by the Hood Team show here." />
        ) : (
          <ul className="divide-y divide-border">
            {events.data.map((e) => (
              <EventRow key={e.batchId} event={e} editable={editable} onChanged={() => void events.refetch()} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

// ── Post an event ─────────────────────────────────────────────────────────

function EventForm({ hoods, hoodsError, onRetryHoods, onPosted }: { hoods: AdminHood[] | null; hoodsError: unknown; onRetryHoods: () => void; onPosted: () => void }) {
  const { user } = useAuth();
  const [draft, setDraft] = useState<EventDraft>(EMPTY_EVENT);
  const [choice, setChoice] = useState<HoodChoice>(NO_HOODS);
  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<EventDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const chosen = hoodsFor(choice, hoods ?? []);
  const target = toTarget(choice);
  const starts = fromLagosInput(draft.starts);
  const fill = (text: string) => text.replace(/\{hood\}/g, chosen[0]?.name ?? "Lekki Phase 1").replace(/\{city\}/g, chosen[0]?.city ?? "Lagos");

  const review = () => {
    const problem = eventProblem(draft) ?? (chosen.length ? null : "Choose at least one Hood.");
    setError(problem);
    if (!problem) setConfirming(true);
  };

  const post = async () => {
    if (!user || !target) return;
    const res = await composeTeamPost(user, toComposeInput(draft, target));
    if (res.scheduled) {
      toast.success(`${draft.postAt ? "Scheduled" : "Posting"} in ${plural(res.scheduled, "Hood")}.`);
      setDraft(EMPTY_EVENT);
      setChoice(NO_HOODS);
      onPosted();
    }
    if (res.needsLocalDetails.length) toast.warning("The text still has a [FILL: …] gap, so it wasn't posted in some Hoods.");
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Panel title="Post an event">
        <div className="space-y-5">
          <Field label="Event name" htmlFor="ev-name">
            <input id="ev-name" value={draft.name} maxLength={100} placeholder="Estate clean-up day" onChange={(e) => set({ name: e.target.value })} className={fieldInputClass} />
          </Field>
          <Field label="Details" htmlFor="ev-details" optional hint="{hood} and {city} are filled in for each Hood, here and in the place.">
            <textarea id="ev-details" rows={5} value={draft.details} maxLength={8000} onChange={(e) => set({ details: e.target.value })} className={fieldInputClass} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts" htmlFor="ev-starts" hint="Lagos time.">
              <input id="ev-starts" type="datetime-local" value={draft.starts} onChange={(e) => set({ starts: e.target.value })} className={fieldInputClass} />
            </Field>
            <Field label="Place" htmlFor="ev-place">
              <input id="ev-place" value={draft.place} maxLength={200} placeholder="Community hall, {hood}" onChange={(e) => set({ place: e.target.value })} className={fieldInputClass} />
            </Field>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">
              Photos or a video <span className="font-normal text-muted-foreground">(optional)</span>
            </p>
            <PhotoPicker value={draft.mediaUrls} onChange={(mediaUrls) => set({ mediaUrls })} onUploadingChange={setUploading} purpose="post" allowVideo />
          </div>
          {hoodsError ? <AdminProblem error={hoodsError} onRetry={onRetryHoods} /> : <HoodPicker hoods={hoods} value={choice} onChange={(c) => { setError(null); setChoice(c); }} idPrefix="ev" />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Post it" htmlFor="ev-post-at" hint="Lagos time. Empty: now.">
              <input id="ev-post-at" type="datetime-local" value={draft.postAt} onChange={(e) => set({ postAt: e.target.value })} className={fieldInputClass} />
            </Field>
            <Field label="Pin on top for (days)" htmlFor="ev-pin" hint="0 = not pinned. At most 2 pinned per Hood.">
              <input id="ev-pin" type="number" min={0} max={30} value={draft.pinDays} onChange={(e) => set({ pinDays: Math.min(30, Math.max(0, Math.trunc(Number(e.target.value)) || 0)) })} className={fieldInputClass} />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
          <Button onClick={review} disabled={!hoods || uploading}>
            {draft.postAt ? <CalendarClock className="size-4" aria-hidden /> : null}
            {uploading ? "Uploading…" : `${draft.postAt ? "Schedule" : "Post"} in ${plural(chosen.length, "Hood")}`}
          </Button>
        </div>
      </Panel>

      <Panel title="Preview">
        <div className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-bold">
            myHoodora Hood Team <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Official · Hood Team</span>
          </p>
          <EventMedia url={draft.mediaUrls[0]} className="aspect-video w-full" />
          <p className="text-base font-bold break-words">{fill(draft.name) || "Event name"}</p>
          <p className="flex items-center gap-2 text-muted-foreground">
            <CalendarDays className="size-4 shrink-0" aria-hidden /> {starts ? lagosLabel(starts) : "Date and time"}
          </p>
          <p className="flex items-center gap-2 text-muted-foreground">
            <MapPin className="size-4 shrink-0" aria-hidden /> <span className="min-w-0 break-words">{fill(draft.place) || "Place"}</span>
          </p>
          {draft.details && <p className="break-words whitespace-pre-wrap">{fill(draft.details)}</p>}
        </div>
      </Panel>

      <ActionDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${draft.postAt ? "Schedule" : "Post"} “${chosen.length === 1 ? fill(draft.name) : draft.name}”?`}
        consequence={
          <>
            It goes to <strong>{choice.mode === "all" ? `every open Hood (${chosen.length})` : plural(chosen.length, "Hood")}</strong>
            {chosen.length > 0 && chosen.length <= 5 ? `: ${chosen.map((h) => h.name).join(", ")}` : ""}
            {starts ? `, for ${lagosLabel(starts)}` : ""}. You can take it down afterwards.
          </>
        }
        requireReason={false}
        showNote={false}
        confirmLabel={draft.postAt ? "Schedule event" : "Post event"}
        onConfirm={post}
      />
    </div>
  );
}

function EventMedia({ url, className }: { url?: string; className?: string }) {
  if (!url) return null;
  const cls = cn("rounded-xl bg-muted object-cover", className);
  // eslint-disable-next-line @next/next/no-img-element -- stored uploads
  return isVideoUrl(url) ? <video src={url} muted playsInline preload="metadata" className={cls} /> : <img src={url} alt="" className={cls} />;
}

// ── Posted events ─────────────────────────────────────────────────────────

const HOOD_STATUS: Record<ScheduledStatus, string> = { scheduled: "Waiting", published: "Posted", cancelled: "Taken down", skipped: "Skipped", failed: "Failed" };

function EventRow({ event: e, editable, onChanged }: { event: TeamEvent; editable: boolean; onChanged: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const count = (s: ScheduledStatus) => e.hoods.filter((h) => h.status === s).length;
  const posted = count("published");
  const waiting = count("scheduled");
  const problems = count("failed") + count("skipped");
  const active = posted + waiting > 0;
  const [name = "", ...rest] = e.message.split("\n");

  return (
    <li className="flex flex-wrap items-start gap-4 px-5 py-4 text-sm">
      <EventMedia url={e.mediaUrls[0]} className="size-16 shrink-0" />
      <div className="min-w-0 flex-1 basis-60 space-y-1">
        <p className="font-semibold break-words">{name}</p>
        <p className="text-muted-foreground">
          {lagosLabel(e.eventDate)}
          {e.eventLocation ? ` · ${e.eventLocation}` : ""}
        </p>
        {rest.join(" ").trim() && <p className="line-clamp-2 text-muted-foreground">{rest.join(" ").trim()}</p>}
        <p>
          <strong>{e.going}</strong> going · <strong>{e.interested}</strong> interested
        </p>
        <details>
          <summary className="cursor-pointer font-semibold text-primary">{plural(e.hoods.length, "Hood")}</summary>
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
            {e.hoods.map((h) => (
              <li key={h.hoodId} className="flex flex-wrap gap-x-2">
                {h.postId ? (
                  <Link href={`/admin/posts/${h.postId}`} className="font-medium hover:underline">
                    {h.hoodName}
                  </Link>
                ) : (
                  <span className="font-medium">{h.hoodName}</span>
                )}
                <span className="text-muted-foreground">{HOOD_STATUS[h.status]}</span>
                {h.problem && <span className="text-destructive">{h.problem}</span>}
              </li>
            ))}
          </ul>
        </details>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {posted > 0 && <StatusBadge status="active" label={`Posted in ${posted}`} />}
        {waiting > 0 && <StatusBadge status="under_review" label={Date.parse(e.runAt) > Date.now() ? `Goes out ${lagosLabel(e.runAt)}` : `Posting in ${waiting}`} />}
        {problems > 0 && <StatusBadge status="high" label={`Not posted in ${problems}`} />}
        {!active && !problems && <StatusBadge status="resolved" label="Taken down" />}
        {editable && active && (
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
            Take down
          </Button>
        )}
      </div>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={`Take down “${name}”?`}
        consequence={`It disappears from ${plural(posted + waiting, "Hood")} and reminders stop.${e.going ? ` The ${e.going === 1 ? "person" : `${e.going} people`} going will be alerted.` : ""}`}
        reasons={["Cancelled", "Wrong details", "Posted by mistake", "Other"]}
        confirmLabel="Take down everywhere"
        destructive
        onConfirm={async (input) => {
          if (!user) return;
          await takeDownTeamEvent(user, e.batchId, input);
          toast.success("Taken down.");
          onChanged();
        }}
      />
    </li>
  );
}
