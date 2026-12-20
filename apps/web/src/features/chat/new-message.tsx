"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search, ShieldCheck, SquarePen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@myhoodora/ui/button";
import { ResponsiveModal } from "@/components/shared/responsive-modal";
import { UserAvatar } from "@/components/shared/user-avatar";
import { useAuth } from "@/context/AuthContext";
import { useNeighbourhood } from "@/hooks/use-neighbourhood";
import { startConversation } from "@/lib/api/chat";
import { errorMessage } from "@/lib/api/client";
import { listNeighbours, NEIGHBOURS_PAGE, searchNeighbours } from "@/lib/api/groups";
import { ROUTES } from "@/lib/routes";

type Neighbour = Awaited<ReturnType<typeof searchNeighbours>>[number];

/** Messages → New message: everyone in your Hood, A to Z, or by name. Opens the chat you have, if there is one. */
export function NewMessageButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <SquarePen className="size-4" aria-hidden /> New message
      </Button>
      <ResponsiveModal open={open} onOpenChange={setOpen} title="New message" description="Verified neighbours in your Hood who accept messages." className="sm:max-w-md">
        {open && <Neighbours onDone={() => setOpen(false)} />}
      </ResponsiveModal>
    </>
  );
}

function Neighbours({ onDone }: { onDone: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const hood = useNeighbourhood()?.name;
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Neighbour[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // An answer for words since changed is dropped, pages included.
  const asked = useRef(0);
  const q = query.trim();
  const searching = q.length >= 2;
  const key = searching ? q : "";

  useEffect(() => {
    if (!user) return;
    const mine = ++asked.current;
    const timer = setTimeout(
      () => {
        (key ? searchNeighbours(user, key) : listNeighbours(user))
          .then((found) => {
            if (asked.current !== mine) return;
            setFailed(false);
            setPeople(found);
            setMore(!key && found.length === NEIGHBOURS_PAGE);
          })
          .catch(() => asked.current === mine && setFailed(true));
      },
      key ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [user, key, attempt]);

  const loadMore = async () => {
    if (!user || !people) return;
    const mine = asked.current;
    setLoadingMore(true);
    try {
      const next = await listNeighbours(user, people.length);
      if (asked.current !== mine) return;
      setPeople((all) => [...(all ?? []), ...next.filter((p) => !all?.some((x) => x.uid === p.uid))]);
      setMore(next.length === NEIGHBOURS_PAGE);
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't load more neighbours."));
    } finally {
      setLoadingMore(false);
    }
  };

  const write = async (p: Neighbour) => {
    if (!user || opening) return;
    setOpening(p.uid);
    try {
      const convo = await startConversation(user, p.uid);
      onDone();
      router.push(ROUTES.conversation(convo._id));
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't open that chat."));
      setOpening(null);
    }
  };

  const shown = people?.filter((p) => p.uid !== user?.uid);
  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name"
          aria-label="Search neighbours by name"
          className="h-11 w-full rounded-xl border border-input bg-card pr-4 pl-10 text-[15px] outline-none focus:border-primary focus:ring-2 focus:ring-ring/20"
        />
      </div>
      <p className="mt-4 mb-1 text-xs font-semibold text-muted-foreground">{searching ? "Neighbours" : hood ? `Everyone in ${hood}` : "Your neighbours"}</p>
      {/* A set height, so the box doesn't jump about as the list changes. */}
      <div className="-mx-2 h-[min(24rem,50dvh)] overflow-y-auto">
        {failed ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
            Couldn&apos;t load your neighbours.
            <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : !shown ? (
          <Loader2 className="mx-auto mt-10 size-5 animate-spin text-muted-foreground" aria-label="Loading" />
        ) : shown.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">{searching ? `No neighbours called “${q}”.` : "Nobody here yet. Neighbours in your Hood appear here once they've verified their address."}</p>
        ) : (
          <ul>
            {shown.map((p) => (
              <li key={p.uid}>
                <button type="button" onClick={() => void write(p)} disabled={!!opening} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-muted disabled:opacity-60">
                  <UserAvatar person={p} />
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="truncate text-[15px] font-semibold">{p.displayName}</span>
                    {p.verified && <ShieldCheck className="size-4 shrink-0 text-success" aria-label="Verified neighbour" />}
                  </span>
                  {opening === p.uid && <Loader2 className="size-4 animate-spin" aria-hidden />}
                </button>
              </li>
            ))}
            {more && !searching && (
              <li className="p-2 text-center">
                <Button size="sm" variant="ghost" onClick={() => void loadMore()} loading={loadingMore}>
                  Show more
                </Button>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
