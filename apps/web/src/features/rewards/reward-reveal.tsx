"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Gift, History } from "lucide-react";
import { FORMAT_NAMES, type RewardClaimView, type RewardFormat, type RewardPlayView, type RewardsView } from "@myhoodora/api-contract/rewards";
import { Button } from "@myhoodora/ui/button";
import { Checkbox } from "@myhoodora/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@myhoodora/ui/dialog";
import { Input } from "@myhoodora/ui/input";
import { cn } from "@myhoodora/ui/utils";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api/client";
import { trackFunnel } from "@/lib/api/funnel";
import { getRewards, playReward, sendClaim } from "@/lib/api/rewards";
import { deviceId } from "@/features/invites/invite-ref";
import { campaignDay } from "@myhoodora/api-contract/campaign-art";
import { ACCOUNT_EMAIL_NOTE, claimConsentExtra, claimLine, entryCopy, newClientId, resultHeadline } from "./reward-copy";
import { GiftBoxes, ScratchCard, Wheel } from "./reveal-formats";

/** The festive surprise on the campaign page (contract §57). Shows nothing until the API answers. */
export function RewardEntry() {
  const { user } = useAuth();
  const [view, setView] = useState<RewardsView | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setView(await getRewards(user));
    } catch {
      setView(null);
    }
  }, [user]);
  useEffect(() => void load(), [load]);

  if (!view) return null;
  const copy = entryCopy(view);
  return (
    <section aria-labelledby="surprise" className="rounded-2xl border border-border bg-card p-5">
      <div className="flex gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#b3202a] text-white" aria-hidden>
          <Gift className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="surprise" className="text-base font-bold">
            {copy.title}
          </h2>
          <p className="text-sm text-muted-foreground">{copy.body}</p>
          {copy.action && (
            <Button className="mt-3" onClick={() => setOpen(true)}>
              {copy.action}
            </Button>
          )}
        </div>
      </div>
      {view.history.length > 0 && <MyRewards plays={view.history} />}
      {view.terms && <Terms terms={view.terms} className="mt-4" />}
      {open && (
        <RevealDialog
          view={view}
          onClose={() => {
            setOpen(false);
            void load();
          }}
        />
      )}
    </section>
  );
}

function MyRewards({ plays }: { plays: RewardPlayView[] }) {
  return (
    <details className="group mt-4 rounded-xl border border-border">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <History className="size-4 text-muted-foreground" aria-hidden /> My surprises ({plays.length})
      </summary>
      <ul className="divide-y divide-border border-t border-border">
        {plays.map((p) => (
          <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="font-medium">{p.outcome.label}</span>
              {p.claim && <span className="block text-xs text-muted-foreground">{claimLine(p.claim)}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{campaignDay(p.playedAt)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Collapsed by default, but always one tap away: the store rules need the statements in the app. */
function Terms({ terms, className }: { terms: NonNullable<RewardsView["terms"]>; className?: string }) {
  return (
    <details className={cn("text-xs text-muted-foreground", className)}>
      <summary className="inline cursor-pointer font-semibold text-foreground underline underline-offset-2">Terms & odds</summary>
      <div className="mt-2 space-y-1.5">
        <p>{terms.noPurchase}</p>
        <p>{terms.sponsorDisclaimer}</p>
        {terms.permitRef && <p>Permit: {terms.permitRef}</p>}
        <div className="flex flex-wrap gap-x-3">
          <Link href={terms.oddsPath} target="_blank" className="font-semibold text-foreground underline underline-offset-2">
            Odds
          </Link>
          {terms.rules && (
            <details className="inline">
              <summary className="inline cursor-pointer font-semibold text-foreground underline underline-offset-2">Official rules</summary>
              <span className="mt-1 block whitespace-pre-line">{terms.rules}</span>
            </details>
          )}
        </div>
      </div>
    </details>
  );
}

const FORMAT_VIEW = { wheel: Wheel, scratch: ScratchCard, box: GiftBoxes } as const;

function RevealDialog({ view, onClose }: { view: RewardsView; onClose: () => void }) {
  const { user } = useAuth();
  // The server picks how today's opens (at random, the same all day); the neighbour doesn't choose.
  const format: RewardFormat = view.format;
  const [result, setResult] = useState<RewardPlayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One id for this attempt, kept across retries so a dropped answer doesn't become a second play.
  const clientId = useRef(newClientId());

  useEffect(() => trackFunnel("reward_view"), []);

  const reveal = useCallback(async () => {
    if (!user) return null;
    setError(null);
    try {
      return await playReward(user, { format, clientId: clientId.current, device: deviceId() });
    } catch (err) {
      setError(errorMessage(err, "Couldn't open it just now. Try again."));
      return null;
    }
  }, [user, format]);

  const Format = FORMAT_VIEW[format];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md gap-5 p-5 sm:p-6">
        <div>
          <DialogTitle>{result ? "Today's surprise" : FORMAT_NAMES[format]}</DialogTitle>
          <DialogDescription className="mt-1">{result ? "Here's what today brought." : "Today's way to open it, picked for you. Whatever you see is decided the moment you open it."}</DialogDescription>
        </div>


        {!result && <Format outcomes={view.outcomes} reveal={reveal} onDone={setResult} />}
        {error && !result && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        {result && <Result play={result} onClose={onClose} />}
        {view.terms && <Terms terms={view.terms} />}
      </DialogContent>
    </Dialog>
  );
}

function Result({ play, onClose }: { play: RewardPlayView; onClose: () => void }) {
  const [claim, setClaim] = useState<RewardClaimView | undefined>(play.claim);
  return (
    <div className="space-y-4" aria-live="polite">
      <div className="rounded-2xl bg-muted/60 p-5 text-center">
        <Gift className="mx-auto size-8 text-[#b3202a] dark:text-[#ff8a8a]" aria-hidden />
        <p className="mt-2 text-lg font-bold text-balance">{resultHeadline(play)}</p>
        <p className="mt-1 text-sm text-muted-foreground">{play.outcome.description}</p>
      </div>
      {claim && !claim.submitted && claim.status === "pending" ? (
        <ClaimForm claim={claim} onSent={setClaim} />
      ) : (
        <>
          {claim && <p className="text-center text-sm font-medium">{claimLine(claim)}</p>}
          <Button className="w-full" onClick={onClose}>
            Done
          </Button>
        </>
      )}
    </div>
  );
}

function ClaimForm({ claim, onSent }: { claim: RewardClaimView; onSent: (c: RewardClaimView) => void }) {
  const { user } = useAuth();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !consent) return;
    setBusy(true);
    setError(null);
    try {
      const c = await sendClaim(user, claim.id, { fullName, ...(claim.needsPhone && { phone }), consent: true });
      onSent(c);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm">
        Claim it by <strong>{campaignDay(claim.expiresAt)}</strong>. Our team checks every claim before anything is sent.
      </p>
      <label className="block text-sm font-medium">
        Full name
        <Input className="mt-1" required minLength={2} maxLength={80} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
      </label>
      {claim.toAccountEmail && <p className="text-sm text-muted-foreground">{ACCOUNT_EMAIL_NOTE}</p>}
      {claim.needsPhone && (
        <label className="block text-sm font-medium">
          Phone number for the top-up
          <Input className="mt-1" required inputMode="tel" placeholder="0803 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        </label>
      )}
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox className="mt-0.5" checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
        <span>
          myHoodora may use my name{claimConsentExtra(claim)} only to check and deliver this. They are deleted on {campaignDay(claim.detailsDeleteAt)}.
        </span>
      </label>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={!consent || busy}>
        {busy ? "Sending…" : "Send claim"}
      </Button>
    </form>
  );
}
