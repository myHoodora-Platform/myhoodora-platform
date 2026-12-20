"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { layoutOf, type Greeting } from "@myhoodora/api-contract/greetings";
import { useAuth } from "@/context/AuthContext";
import { getGreeting, greetingSeen } from "@/lib/api/greetings";
import { GreetingDialog } from "./greeting-dialog";
import { FestiveSheet, greetingMessage, showGreetingStrip } from "./greeting-layouts";

const SHOW_AFTER_MS = 1200;
/** Pages people open just to look around. Never over a chat or something being written. */
const CALM = /^\/(news-feed|for-sale|events|festive|groups|alerts|invite|notifications|search)\/?$/;
/** A strip lives at the top of the feed, so it waits for the feed. */
const FEED = /^\/news-feed\/?$/;

/** Each showing is remembered on its own: an announcement can come back (the API decides when). */
const seenKey = (g: Pick<Greeting, "key" | "showing">) => `mh-greeting-seen:${g.key}${(g.showing ?? 1) > 1 ? `:${g.showing}` : ""}`;
const seenHere = (g: Pick<Greeting, "key" | "showing">) => {
  try {
    return localStorage.getItem(seenKey(g)) === "1";
  } catch {
    return false;
  }
};

/**
 * An announcement (contract §54): festive greetings and anything else staff send, as often as they chose
 * within the API's caps, with its picture already loaded. Waits its turn behind any other dialog: the tour,
 * "better in the app", someone's draft. As staff chose (`layout`): a pop-up, a sheet, or a strip on the feed.
 */
export function GreetingPopup() {
  const { user } = useAuth();
  const pathname = usePathname();
  const [waiting, setWaiting] = useState<Greeting | null>(null);
  const [open, setOpen] = useState<Greeting | null>(null);

  useEffect(() => {
    if (!user) return;
    let live = true;
    getGreeting(user).then(
      (g) => {
        if (!g || seenHere(g)) return;
        // Its picture loaded first, so it doesn't appear empty. One with words only is ready now.
        const src = window.matchMedia("(min-width: 640px)").matches || layoutOf(g.layout) !== "popup" ? (g.wideImage ?? g.image) : (g.image ?? g.wideImage);
        if (!src) return setWaiting(g);
        const picture = new Image();
        picture.onload = () => live && setWaiting(g);
        picture.src = src;
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [user]);

  const strip = waiting ? layoutOf(waiting.layout) === "strip" : false;
  const calm = strip ? FEED.test(pathname) : CALM.test(pathname);
  useEffect(() => {
    if (!user || !waiting || !calm) return;
    const id = setInterval(() => {
      if (document.visibilityState !== "visible" || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      setWaiting(null);
      if (Date.parse(waiting.endsAt) <= Date.now()) return;
      if (layoutOf(waiting.layout) === "strip") {
        const g = waiting;
        showGreetingStrip({
          greeting: g,
          onClose: () => showGreetingStrip(null),
          onPress: () => {
            void greetingSeen(user, g.key, true).catch(() => undefined);
            showGreetingStrip(null);
          },
        });
      } else setOpen(waiting);
      try {
        localStorage.setItem(seenKey(waiting), "1");
      } catch {
        // Blocked storage: the API remembers.
      }
      void greetingSeen(user, waiting.key).catch(() => undefined);
    }, SHOW_AFTER_MS);
    return () => clearInterval(id);
  }, [user, waiting, calm]);

  if (!user || !open) return null;
  const press = () => {
    void greetingSeen(user, open.key, true).catch(() => undefined);
    setOpen(null);
  };
  if (layoutOf(open.layout) === "sheet") return <FestiveSheet message={greetingMessage(open)} onClose={() => setOpen(null)} onPress={press} />;
  return <GreetingDialog message={greetingMessage(open)} onClose={() => setOpen(null)} onPress={press} />;
}
