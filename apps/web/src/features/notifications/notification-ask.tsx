"use client";

import { afterAsking, ASK_WORDS, shouldAsk, type AskMoment } from "@myhoodora/api-contract/push";
import { BellRing } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@myhoodora/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@myhoodora/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api/client";
import { browserPermission, enableBrowserPush, onAskMoment, readAskState, registerBrowserPush, saveAskState } from "@/lib/push/web-push";

/** Long enough for a composer to close first. */
const SHOW_AFTER_MS = 900;

/**
 * Browser notifications on the website (contract §60): registers this browser on each visit if it
 * already said yes; counts a tap on a notification (`?pushOpened=<id>`, added by public/sw.js); and asks,
 * in that moment's words, right after a post, comment, message, RSVP or group join. "Not now" waits a
 * week for the next good moment, three times at most. Mounted once in the signed-in app.
 */
export function NotificationAskHost() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [moment, setMoment] = useState<AskMoment | null>(null);
  const [busy, setBusy] = useState(false);
  const registered = useRef<string | null>(null);

  useEffect(() => {
    if (!user || registered.current === user.uid) return;
    registered.current = user.uid;
    void registerBrowserPush(user).catch(() => undefined);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const opened = params.get("pushOpened");
    if (!opened) return;
    if (/^[a-f0-9]{24}$/.test(opened)) void apiFetch<void>(user, "/push/opened", { method: "POST", json: { id: opened } }).catch(() => undefined);
    params.delete("pushOpened");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  }, [user, pathname, router]);

  useEffect(
    () =>
      onAskMoment((m) => {
        void (async () => {
          const state = readAskState();
          const now = Date.now();
          if (!shouldAsk(await browserPermission(), state, now)) return;
          saveAskState(afterAsking(state, now));
          await new Promise((r) => setTimeout(r, SHOW_AFTER_MS));
          setMoment(m);
        })();
      }),
    [],
  );

  const close = () => setMoment(null);
  const enable = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await enableBrowserPush(user);
    } catch {
      // The browser refused or the network failed: the bell still has everything.
    } finally {
      setBusy(false);
      close();
    }
  };

  const words = moment ? ASK_WORDS[moment] : null;
  return (
    <Dialog open={!!words} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-sm text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
          <BellRing className="size-7 text-primary" aria-hidden />
        </div>
        <DialogTitle className="text-lg font-semibold">{words?.title}</DialogTitle>
        <DialogDescription className="text-muted-foreground">{words?.body}</DialogDescription>
        <p className="text-xs text-muted-foreground">Your browser will ask next. You choose which ones in Settings → Notifications.</p>
        <div className="mt-2 grid gap-2">
          <Button onClick={() => void enable()} disabled={busy}>
            Turn on notifications
          </Button>
          <Button variant="ghost" onClick={close}>
            Not now
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
