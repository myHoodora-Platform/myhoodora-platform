"use client";

import { useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Megaphone, Store, X } from "lucide-react";
import { ACCENT, accentOf, announcementBadge, GREETING_PICTURE, ringGradient, type AnnouncementAccent, type Greeting } from "@myhoodora/api-contract/greetings";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@myhoodora/ui/sheet";
import { cn } from "@myhoodora/ui/utils";
import { useIsMobile } from "@/hooks/use-media-query";
import { GreetingDialog } from "./greeting-dialog";

/**
 * An announcement, or the campaign, as people see it (contract §54 and §56): one design in three layouts.
 * A pop-up (greeting-dialog.tsx), a sheet from the bottom on a phone (the same card as the pop-up on a wide
 * screen: no drag handle where nothing is dragged), and a strip at the top of the feed. A ring in its
 * colours, its picture (tall on a phone's pop-up, wide elsewhere, or a coloured band when it has none), who
 * it's from, a line or two, one button and "Not now".
 */
export interface FestiveMessage {
  title: string;
  body: string;
  button: string;
  href: string;
  /** Its main picture, any shape; null for words only. */
  picture: { src: string; alt: string; width: number; height: number } | null;
  /** A wide one (2:1) for sheets, strips and wide screens, when the main one is tall. */
  wide?: { src: string; alt: string } | null;
  accent?: AnnouncementAccent;
  /** "From myHoodora" or "Sponsored · …", with the sponsor's logo. */
  badge?: { label: string; logo?: string | null; sponsored?: boolean } | null;
}

export const greetingMessage = (g: Pick<Greeting, "title" | "body" | "button" | "href" | "image" | "imageText"> & Partial<Pick<Greeting, "wideImage" | "kind" | "sponsor" | "accent">>): FestiveMessage => ({
  title: g.title,
  body: g.body,
  button: g.button,
  href: g.href,
  picture: g.image ? { src: g.image, alt: g.imageText, ...GREETING_PICTURE } : g.wideImage ? { src: g.wideImage, alt: g.imageText || g.title, width: 2, height: 1 } : null,
  wide: g.wideImage ? { src: g.wideImage, alt: g.imageText || g.title } : null,
  accent: accentOf(g.accent),
  badge: { label: announcementBadge(g), logo: g.sponsor?.logo ?? null, sponsored: g.kind === "sponsored" },
});

const isWide = (p: { width: number; height: number }) => p.width > p.height;
/** The picture for a wide place: the wide one, or a main one that's wide. */
export const widePicture = (m: FestiveMessage) => m.wide ?? (m.picture && isWide(m.picture) ? m.picture : null);

/** Who it's from, above the title. */
export function AnnouncementBadge({ badge, accent = "brand", className }: { badge: NonNullable<FestiveMessage["badge"]>; accent?: AnnouncementAccent; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted py-1 pr-2.5 pl-1 text-xs font-semibold text-muted-foreground", className)}>
      {badge.logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- the sponsor's logo
        <img src={badge.logo} alt="" className="size-5 shrink-0 rounded-full object-cover" />
      ) : (
        // Ours: a megaphone in this announcement's colours. Never our mark on someone else's message.
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full text-white" style={{ background: badge.sponsored ? "#6b7280" : ringGradient(accent) }} aria-hidden>
          {badge.sponsored ? <Store className="size-3" strokeWidth={2.4} /> : <Megaphone className="size-3" strokeWidth={2.4} />}
        </span>
      )}
      <span className="truncate">{badge.label}</span>
    </span>
  );
}

/** The close button over the top of a card: dark glass, readable on any picture. */
export function CloseDisc({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" onClick={onClose} aria-label="Close" className="absolute top-3.5 right-3.5 z-10 flex size-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none">
      <X className="size-5" strokeWidth={2.6} aria-hidden />
    </button>
  );
}

/** A band in its colours for one without a picture. */
function WordsBand({ accent, className, small = false }: { accent: AnnouncementAccent; className?: string; small?: boolean }) {
  return (
    <div className={cn("relative flex items-center justify-center overflow-hidden", className)} style={{ background: ringGradient(accent) }} aria-hidden>
      <div className="absolute -top-8 -left-6 size-28 rounded-full bg-white/15" />
      <div className="absolute -right-4 -bottom-10 size-32 rounded-full bg-white/10" />
      <span className={cn("relative flex items-center justify-center rounded-full bg-white shadow-lg", small ? "size-9" : "size-14")}>
        <Megaphone className={small ? "size-5" : "size-7"} style={{ color: ACCENT[accent].button }} strokeWidth={2.2} />
      </span>
    </div>
  );
}

const primaryClass = "flex w-full items-center justify-center gap-2 rounded-full px-4 py-3.5 text-base font-bold text-white shadow-sm transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:outline-none";

/**
 * The card's inside, shared by the pop-up and the sheet. `shape`: which picture goes at the top. `Title` and
 * `Description` are the dialog's or the sheet's, so screen readers announce it properly.
 */
export function AnnouncementBody({
  message,
  shape,
  Title,
  Description,
  onPress,
  onClose,
}: {
  message: FestiveMessage;
  shape: "tall" | "wide";
  Title: ComponentType<{ className?: string; children: ReactNode }>;
  Description: ComponentType<{ className?: string; children: ReactNode }>;
  onPress?: () => void;
  onClose: () => void;
}) {
  const accent = message.accent ?? "brand";
  const wide = widePicture(message);
  const picture = shape === "wide" ? (wide ?? message.picture) : (message.picture ?? wide);
  const pictureWide = !!picture && (picture === wide || (picture === message.picture && !!message.picture && isWide(message.picture)));
  const label = (
    <>
      <span className="min-w-0">{message.button}</span> <ArrowRight className="size-5 shrink-0" strokeWidth={2.4} aria-hidden />
    </>
  );
  return (
    <>
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element -- ours, or a picture staff uploaded
        <img src={picture.src} alt={picture.alt} className={cn("w-full bg-muted object-cover", pictureWide ? "aspect-[2/1]" : "aspect-[4/5]")} />
      ) : (
        <WordsBand accent={accent} className="h-28" />
      )}
      <div className="flex flex-col items-center px-6 pt-5 pb-4 text-center">
        {message.badge && <AnnouncementBadge badge={message.badge} accent={accent} />}
        <Title className="mt-3 text-xl leading-snug font-bold text-balance">{message.title}</Title>
        <Description className="mt-2 text-[0.95rem] leading-relaxed text-pretty text-muted-foreground">{message.body}</Description>
        <div className="mt-5 w-full">
          {onPress ? (
            <Link href={message.href} onClick={onPress} className={primaryClass} style={{ background: ACCENT[accent].button }}>
              {label}
            </Link>
          ) : (
            <button type="button" onClick={onClose} className={primaryClass} style={{ background: ACCENT[accent].button }}>
              {label}
            </button>
          )}
          <button type="button" onClick={onClose} className="mt-1 w-full rounded-full py-2.5 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
            Not now
          </button>
        </div>
      </div>
    </>
  );
}

/** A strip at the top of the feed: the picture small (or a tile in its colours), the words, a link, and a close button. */
export function FestiveStrip({ message, onClose, onPress, className }: { message: FestiveMessage; onClose: () => void; onPress?: () => void; className?: string }) {
  const accent = message.accent ?? "brand";
  const wide = widePicture(message);
  const picture = wide ?? message.picture;
  const tall = message.picture && !isWide(message.picture) ? message.picture : null;
  const link = ACCENT[accent].link;
  return (
    <section aria-label={message.title} className={cn("relative overflow-hidden rounded-2xl p-px shadow-sm", className)} style={{ background: ringGradient(accent) }}>
      <div className="flex items-center gap-3 rounded-[calc(1rem-1px)] bg-card p-2.5 pr-10">
        {wide && tall ? (
          // Both: the tall one on a narrow phone (the wide one would be cropped), the wide one with room.
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- ours, or a picture staff uploaded */}
            <img src={tall.src} alt={tall.alt} className="aspect-[4/5] w-14 shrink-0 rounded-xl bg-muted object-cover min-[420px]:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element -- ours, or a picture staff uploaded */}
            <img src={wide.src} alt={wide.alt} className="hidden aspect-[2/1] w-28 shrink-0 rounded-xl bg-muted object-cover min-[420px]:block sm:w-32" />
          </>
        ) : picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- ours, or a picture staff uploaded
          <img src={picture.src} alt={picture.alt} className={cn("shrink-0 rounded-xl bg-muted object-cover", picture === wide ? "aspect-square w-16 min-[420px]:aspect-[2/1] min-[420px]:w-28 sm:w-32" : "aspect-[4/5] w-14 sm:w-16")} />
        ) : (
          <WordsBand accent={accent} small className="size-14 shrink-0 rounded-xl" />
        )}
        <div className="min-w-0 flex-1">
          {message.badge?.sponsored && <p className="truncate text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{message.badge.label}</p>}
          <p className="line-clamp-2 leading-snug font-bold">{message.title}</p>
          <p className="line-clamp-2 text-sm text-muted-foreground">{message.body}</p>
          <Link
            href={message.href}
            onClick={onPress}
            className="mt-1 inline-block text-sm font-bold text-(--link-light) hover:underline dark:text-(--link-dark)"
            style={{ ["--link-light" as string]: link.light, ["--link-dark" as string]: link.dark }}
          >
            {/* The arrow stays with the last word when the words wrap. */}
            {message.button.split(" ").slice(0, -1).join(" ")}{" "}
            <span className="whitespace-nowrap">
              {message.button.split(" ").at(-1)}
              <ArrowRight className="ml-1 inline size-4 align-[-3px]" aria-hidden />
            </span>
          </Link>
        </div>
        <button type="button" onClick={onClose} aria-label={`Close ${message.title}`} className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </section>
  );
}

/**
 * On a phone, a sheet from the bottom with the wide picture across its top. On a wide screen, the same
 * card as the pop-up, in the middle: a sheet with a drag handle makes no sense with a mouse.
 */
export function FestiveSheet({ message, onClose, onPress }: { message: FestiveMessage; onClose: () => void; onPress?: () => void }) {
  const phone = useIsMobile();
  if (!phone) return <GreetingDialog message={message} onClose={onClose} onPress={onPress} shape="wide" />;
  const accent = message.accent ?? "brand";
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        hideClose
        className="mx-auto w-full max-w-lg gap-0 overflow-hidden rounded-t-[1.75rem] border-0 p-0 pt-1 motion-reduce:animate-none"
        style={{ background: ringGradient(accent) }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <div className="max-h-[88dvh] overflow-y-auto rounded-t-[1.65rem] bg-popover pb-[env(safe-area-inset-bottom)]">
          <AnnouncementBody message={message} shape="wide" Title={SheetTitle} Description={SheetDescription} onPress={onPress} onClose={onClose} />
        </div>
        <CloseDisc onClose={onClose} />
      </SheetContent>
    </Sheet>
  );
}

// ── The strip's place ─────────────────────────────────────────────────────
// The announcement is fetched once for the whole app (greeting-popup.tsx); a strip belongs on the feed, so
// it's handed over here and the feed shows it (campaign-banner.tsx).

type StripGreeting = { greeting: Greeting; onClose: () => void; onPress: () => void } | null;
let strip: StripGreeting = null;
const listeners = new Set<() => void>();

export function showGreetingStrip(next: StripGreeting) {
  strip = next;
  for (const l of listeners) l();
}

export function useGreetingStrip(): StripGreeting {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => strip,
    () => null,
  );
}
