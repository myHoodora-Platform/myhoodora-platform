import type { Conversation, PublicProfile } from "@myhoodora/api-contract/types";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { listNeighbours, NEIGHBOURS_PAGE, searchNeighbours } from "@/features/account/account-api";
import { chatKeys, otherPerson } from "./chat-api";

export interface NeighbourRow {
  uid: string;
  displayName: string;
  photoURL?: string;
  line?: string;
  verified?: boolean;
}
export type Row = { key: string; heading: string } | { key: string; person: NeighbourRow };

function useDebounced(value: string, ms = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Who you can write to, as one list (a new message, a new group): people you've talked to lately, then
 * everyone in your Hood, A to Z, loading as you scroll. Two letters or more search by name instead.
 */
export function useNeighbourRows(text: string, recentMax: number, exclude: string[] = []) {
  const user = useSignedInUser();
  const client = useQueryClient();
  const q = useDebounced(text.trim());
  const searching = q.length >= 2;
  const found = useQuery({ queryKey: ["neighbours", q], queryFn: () => searchNeighbours(user, q), enabled: searching, placeholderData: keepPreviousData });
  const all = useInfiniteQuery({
    queryKey: ["neighbours", "all", user.uid],
    queryFn: ({ pageParam }) => listNeighbours(user, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === NEIGHBOURS_PAGE ? pages.length * NEIGHBOURS_PAGE : undefined),
  });

  const allowed = (p: { uid: string }) => p.uid !== user.uid && !exclude.includes(p.uid);
  // A neighbour who joins while you scroll shifts the pages: never show anyone twice.
  const once = <T extends { uid: string }>(list: T[]) => list.filter((p, i) => list.findIndex((x) => x.uid === p.uid) === i);
  const section = (name: string, heading: string, people: NeighbourRow[]): Row[] => (people.length ? [{ key: name, heading }, ...people.map((person) => ({ key: `${name}:${person.uid}`, person }))] : []);
  const toRow = (p: PublicProfile, line?: string): NeighbourRow => ({ uid: p.uid, displayName: p.displayName, photoURL: p.photoURL, line, verified: p.verified });

  // Recent people come from the inbox already loaded; nothing extra is fetched.
  const recent = once(
    (client.getQueryData<Conversation[]>(chatKeys.list(false)) ?? [])
      .filter((c) => c.kind !== "group")
      .map((c) => otherPerson(c, user.uid))
      .filter((p): p is NonNullable<typeof p> => !!p && allowed(p)),
  )
    .slice(0, recentMax)
    .map((p) => ({ uid: p.uid, displayName: p.displayName, photoURL: p.photoURL, line: "You've talked before" }));
  const everyone = once(all.data?.pages.flat() ?? []).filter(allowed);
  const hood = everyone[0]?.neighborhoodName;

  return {
    q,
    searching,
    rows: searching
      ? section("found", "Neighbours", (found.data ?? []).filter(allowed).map((p) => toRow(p, p.neighborhoodName)))
      : [...section("recent", "Recent", recent), ...section("all", hood ? `Everyone in ${hood}` : "Your neighbours", everyone.map((p) => toRow(p)))],
    fetching: searching ? found.isFetching : all.isFetching,
    /** Asked, and there's nobody: time for the empty message. */
    settled: searching ? !!found.data : !all.isPending,
    failed: !searching && !all.data ? all.error : null,
    retry: () => void all.refetch(),
    more: () => {
      if (!searching && all.hasNextPage && !all.isFetchingNextPage) void all.fetchNextPage();
    },
  };
}
