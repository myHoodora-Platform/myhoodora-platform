"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { MascotWordmark } from "@myhoodora/ui/logo";
import { Button } from "@myhoodora/ui/button";
import { emailListOf, getUnsubscribeLink, setByUnsubscribeLink, type LinkState } from "@/lib/api/news-emails";

/**
 * Where an email's "Unsubscribe" goes. Works signed out. Opening it changes nothing, because mail
 * scanners open links; one press does it, and one press undoes it.
 */
export function UnsubscribePage() {
  const params = useSearchParams();
  const token = params.get("t") ?? "";
  const list = emailListOf(params.get("list"));
  const digest = list === "digest";
  const what = digest ? "the neighbourhood digest" : "news and greetings";
  const noMore = digest ? "neighbourhood digests" : "news and greetings";
  const [state, setState] = useState<LinkState | "bad" | "offline" | null>(null);
  // The digest's frequency before they unsubscribed, so Undo puts back what they had.
  const [frequency, setFrequency] = useState<"daily" | "weekly" | undefined>();
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = () => {
    setState(null);
    if (!token) return setState("bad");
    getUnsubscribeLink(token, list).then(
      (s) => {
        setState(s ?? "bad");
        if (s?.frequency) setFrequency(s.frequency);
      },
      () => setState("offline"),
    );
  };
  useEffect(load, [token, list]);

  const set = async (on: boolean) => {
    setSaving(true);
    try {
      setState(await setByUnsubscribeLink(token, on, list, frequency));
      setChanged(true);
    } catch {
      setState("offline");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center bg-muted/40 px-4 py-10">
      <Link href="/" aria-label="myHoodora home">
        <MascotWordmark className="h-8 w-auto" />
      </Link>
      <main className="mt-8 w-full max-w-md rounded-3xl bg-card p-6 text-center ring-1 ring-border sm:p-8" aria-live="polite">
        {state === null ? (
          <div className="h-32 animate-pulse rounded-xl bg-muted" aria-label="Loading" />
        ) : state === "bad" ? (
          <>
            <h1 className="text-xl font-bold">This link doesn&apos;t work any more</h1>
            <p className="mt-2 text-muted-foreground">You can stop these emails in Settings, under Notifications.</p>
            <Link href="/settings/notifications" className="mt-6 flex h-11 items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
              Open Settings
            </Link>
          </>
        ) : state === "offline" ? (
          <>
            <h1 className="text-xl font-bold">We couldn&apos;t reach myHoodora</h1>
            <p className="mt-2 text-muted-foreground">Nothing has changed. Please try again in a moment.</p>
            <Button className="mt-6 w-full" onClick={load}>
              Try again
            </Button>
          </>
        ) : state.on ? (
          <>
            <h1 className="text-xl font-bold">{changed ? "You're back on the list" : digest ? "Stop the neighbourhood digest?" : "Stop news and greetings?"}</h1>
            <p className="mt-2 text-muted-foreground">
              {changed ? `We'll email ${what} to ` : `We'll stop emailing ${what} to `}
              <span className="inline-block max-w-full font-semibold break-words text-foreground">{state.email}</span>.{!changed && " Emails about your account and your own activity carry on."}
            </p>
            <Button className="mt-6 w-full" variant={changed ? "outline" : "default"} loading={saving} onClick={() => void set(false)}>
              Unsubscribe
            </Button>
          </>
        ) : (
          <>
            <h1 className="text-xl font-bold">You&apos;re unsubscribed</h1>
            <p className="mt-2 text-muted-foreground">
              No more {noMore} to <span className="inline-block max-w-full font-semibold break-words text-foreground">{state.email}</span>.
            </p>
            <Button className="mt-6 w-full" variant="outline" loading={saving} onClick={() => void set(true)}>
              Undo
            </Button>
          </>
        )}
      </main>
    </div>
  );
}
