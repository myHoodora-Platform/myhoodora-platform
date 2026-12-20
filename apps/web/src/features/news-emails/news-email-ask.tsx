"use client";

import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@myhoodora/ui/button";
import { NEWS_EMAILS_DETAIL, type NewsEmails } from "@myhoodora/api-contract/news-emails";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api/client";
import { getNewsEmails, setNewsEmails } from "@/lib/api/news-emails";

/** Asked once, plainly, with "No thanks" as easy as yes. Either answer ends it everywhere; Settings can change it. */
export function NewsEmailAsk() {
  const { user } = useAuth();
  const [state, setState] = useState<NewsEmails | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!user) return;
    let live = true;
    getNewsEmails(user).then(
      (s) => live && setState(s),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [user]);
  if (!state || state.on || state.answered || !state.canTurnOn) return null;

  const answer = async (on: boolean) => {
    if (!user) return;
    setSaving(true);
    try {
      setState(await setNewsEmails(user, on, "ask_card"));
      if (on) toast.success("You're on the list. Every email has an unsubscribe link.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section aria-labelledby="news-ask" className="rounded-2xl border border-border bg-card p-4">
      <div className="flex gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Mail className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="news-ask" className="font-semibold">
            Would you like news and greetings by email?
          </h2>
          <p className="text-sm text-muted-foreground">{NEWS_EMAILS_DETAIL}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={saving} onClick={() => void answer(true)}>
              Yes, email me
            </Button>
            <Button size="sm" variant="outline" disabled={saving} onClick={() => void answer(false)}>
              No thanks
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
