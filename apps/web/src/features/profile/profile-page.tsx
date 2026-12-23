"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, BadgeCheck, Flag, MessageCircle, MoreHorizontal, Pencil, UserX } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@myhoodora/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ReportDialog } from "@/components/shared/report-dialog";
import { useBlocked } from "@/hooks/use-blocked";
import { blockUser, unblockUser } from "@/lib/api/settings";
import { Button } from "@myhoodora/ui/button";
import { Skeleton } from "@myhoodora/ui/skeleton";
import { EmptyState } from "@/components/shared/states";
import { UserAvatar } from "@/components/shared/user-avatar";
import { useAuth } from "@/context/AuthContext";
import { useFeed } from "@/features/feed/feed-context";
import { PostCard } from "@/features/feed/components/post-card";
import { useViewer } from "@/hooks/use-neighbourhood";
import { startConversation } from "@/lib/api/chat";
import { ApiError, errorMessage } from "@/lib/api/client";
import { getPublicProfile } from "@/lib/api/users";
import { formatMonthYear } from "@/lib/format";
import { ROUTES } from "@/lib/routes";
import { AchievementsRow } from "./achievement-badge";
import type { PublicProfile } from "@/lib/api/types";

export function ProfilePage({ uid }: { uid: string }) {
  const router = useRouter();
  const { user, runGatedAction } = useAuth();
  const viewer = useViewer();
  const { posts, react, deletePost } = useFeed();
  const [person, setPerson] = useState<PublicProfile | null | undefined>(undefined);
  /** Why the profile couldn't be loaded: the API's status and its message. */
  const [unavailable, setUnavailable] = useState<{ status: number; message: string } | null>(null);
  const [messaging, setMessaging] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [reporting, setReporting] = useState(false);
  const blocked = useBlocked();
  const isMe = uid === user?.uid;

  useEffect(() => {
    if (user) {
      void getPublicProfile(user, uid, viewer)
        .then(setPerson)
        .catch((err: unknown) => {
          setUnavailable(err instanceof ApiError ? { status: err.status, message: err.message } : null);
          setPerson(null);
        });
    }
    // viewer changes identity only when the profile loads; name edits re-render via isMe below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, uid]);

  if (person === undefined) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-32 rounded-2xl" />
      </div>
    );
  }
  if (person === null) {
    // 410: deactivated. 403: the owner restricted it. 404: not available to you (outside coverage, blocked or gone).
    if (unavailable?.status === 410) {
      return <EmptyState icon={UserX} title="Account deactivated" description="This neighbour has deactivated their account, so their profile isn't available." />;
    }
    if (unavailable?.status === 403) {
      return <EmptyState icon={UserX} title="Profile is restricted" description={unavailable.message} />;
    }
    return <EmptyState icon={UserX} title="Profile not available" description={unavailable?.status === 404 ? unavailable.message : "This neighbour's profile isn't available to you."} />;
  }

  const shown: PublicProfile = isMe ? { ...person, displayName: viewer.profile?.displayName ?? person.displayName } : person;
  const theirPosts = posts.filter((p) => p.authorUid === uid);
  const isBlocked = blocked.has(uid);

  const toggleBlock = async () => {
    if (!user) return;
    try {
      if (isBlocked) {
        await unblockUser(user, uid);
        toast.success(`${shown.displayName} is unblocked.`);
      } else {
        await blockUser(user, uid);
        toast.success(`You blocked ${shown.displayName}.`);
      }
      setConfirmBlock(false);
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't update block."));
    }
  };

  const message = () =>
    runGatedAction(async () => {
      if (!user) return;
      setMessaging(true);
      try {
        const convo = await startConversation(user, uid);
        router.push(ROUTES.conversation(convo._id));
      } catch (err) {
        toast.error(errorMessage(err, "Couldn't start the conversation."));
        setMessaging(false);
      }
    });

  return (
    <div className="space-y-4">
      <header className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="h-24 bg-gradient-to-r from-primary/80 to-primary sm:h-32" />
        <div className="space-y-3 px-5 pb-5">
          <div className="-mt-12 flex items-end justify-between gap-3">
            <UserAvatar person={shown} size="xl" className="ring-4 ring-card" />
            {isMe ? (
              <Button variant="outline" size="sm" onClick={() => router.push(ROUTES.settingsAccount)}>
                <Pencil className="size-4" /> Edit profile
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                {!isBlocked && (
                  <Button size="sm" onClick={message} loading={messaging}>
                    <MessageCircle className="size-4" /> Message
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label="More options" className="flex size-10 items-center justify-center rounded-full border border-border hover:bg-muted">
                      <MoreHorizontal className="size-5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-52">
                    {isBlocked ? (
                      <DropdownMenuItem onSelect={() => void toggleBlock()}>
                        <Ban className="size-4" /> Unblock
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onSelect={() => setConfirmBlock(true)} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
                        <Ban className="size-4" /> Block {shown.displayName.split(" ")[0]}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => setReporting(true)}>
                      <Flag className="size-4" /> Report
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>
          <div>
            <h1 className="flex items-center gap-1.5 text-2xl font-bold tracking-tight">
              {shown.displayName}
              {shown.verified && <BadgeCheck className="size-5 text-primary" aria-label="Verified neighbour" />}
            </h1>
            <p className="text-sm text-muted-foreground">
              {[shown.neighborhoodName, shown.neighbourSince && `Neighbour since ${formatMonthYear(shown.neighbourSince)}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {shown.bio && <p className="text-[15px] text-foreground/85">{shown.bio}</p>}
        </div>
      </header>

      {!isBlocked && <AchievementsRow achievements={shown.achievements} />}

      <section aria-labelledby="profile-posts" className="space-y-3">
        <h2 id="profile-posts" className="text-base font-bold">
          {isMe ? "Your posts" : `Posts by ${shown.displayName.split(" ")[0]}`}
        </h2>
        {isBlocked ? (
          <p className="rounded-2xl border border-dashed border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
            You blocked {shown.displayName}. Their posts are hidden from you.
          </p>
        ) : theirPosts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
            No recent posts.
          </p>
        ) : (
          theirPosts.map((p) => <PostCard key={p._id} post={p} onReact={react} onDelete={deletePost} />)
        )}
      </section>

      <ConfirmDialog
        open={confirmBlock}
        onOpenChange={setConfirmBlock}
        title={`Block ${shown.displayName}?`}
        description="They won't be able to message you or see your posts, and you won't see theirs. They won't be told. You can unblock any time in Settings → Privacy."
        confirmLabel="Block"
        destructive
        onConfirm={() => void toggleBlock()}
      />
      <ReportDialog open={reporting} onOpenChange={setReporting} target={{ targetType: "user", targetId: uid }} />
    </div>
  );
}
