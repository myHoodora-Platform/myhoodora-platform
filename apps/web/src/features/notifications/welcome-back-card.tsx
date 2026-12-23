"use client";

import { isWelcomeBack } from "@myhoodora/api-contract/push";
import Link from "next/link";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useNotifications } from "./use-notifications";

const LAST_VISIT_KEY = "mh-last-visit";
/** Unread ones shown by name; the rest are a count. */
const SHOWN = 3;

/** Read once per page load: the visit before this one, then this one is remembered. */
let previousVisit: number | null | undefined;
function previousVisitAt(): number | null {
  if (previousVisit !== undefined) return previousVisit;
  try {
    const n = Number(localStorage.getItem(LAST_VISIT_KEY));
    previousVisit = n > 0 ? n : null;
    localStorage.setItem(LAST_VISIT_KEY, String(Date.now()));
  } catch {
    previousVisit = null;
  }
  return previousVisit;
}
let closedThisVisit = false;

/**
 * "Welcome back" at the top of the feed (contract §60): after three days or more away, what arrived
 * meanwhile, from the same list as the bell. Only when something is unread.
 */
export function WelcomeBackCard() {
  const { items } = useNotifications();
  const [back, setBack] = useState(false);
  const [closed, setClosed] = useState(closedThisVisit);

  useEffect(() => setBack(isWelcomeBack(previousVisitAt(), Date.now())), []);

  const unread = items.filter((n) => !n.read);
  if (!back || closed || !unread.length) return null;
  const close = () => {
    closedThisVisit = true;
    setClosed(true);
  };
  const more = unread.length - SHOWN;

  return (
    <section aria-labelledby="welcome-back" className="rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="flex items-start gap-3">
        <span className="size-10 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-border">
          {/* eslint-disable-next-line @next/next/no-img-element -- a tiny local icon */}
          <img src="/logo/app-icon.png" alt="" className="size-full object-cover" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="welcome-back" className="font-semibold">
            Welcome back
          </h2>
          <p className="mt-0.5 text-muted-foreground">{unread.length === 1 ? "While you were away, 1 thing happened for you:" : `While you were away, ${unread.length} things happened for you:`}</p>
          <ul className="mt-2 space-y-1">
            {unread.slice(0, SHOWN).map((n) => (
              <li key={n._id} className="line-clamp-2">
                • {n.title}
              </li>
            ))}
          </ul>
          {more > 0 && <p className="mt-1 text-muted-foreground">and {more} more</p>}
          <Link href="/notifications" onClick={close} className="mt-3 inline-block font-semibold text-primary hover:underline">
            See what you missed
          </Link>
        </div>
        <button type="button" onClick={close} aria-label="Close" className="rounded-full p-1 text-muted-foreground hover:bg-muted">
          <X className="size-4" />
        </button>
      </div>
    </section>
  );
}
