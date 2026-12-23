"use client";

import { useState } from "react";
import { Globe, X } from "lucide-react";
import type { LinkPreview } from "@myhoodora/api-contract/links";
import { cn } from "@myhoodora/ui/utils";

/**
 * A link's preview card, as Facebook and WhatsApp show one: the page's picture, the site it's on (always,
 * so people see where it goes), its title and a line of description. The whole card opens the link in a
 * new tab, the same way the link in the text does. A page without a usable picture gets a compact card.
 * With `onRemove` (the composer, or the author's own post) a ✕ takes the card off.
 */
export function LinkPreviewCard({ preview, onRemove, className }: { preview: LinkPreview; onRemove?: () => void; className?: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  const image = preview.image && !imageFailed ? preview.image : null;
  const words = (
    <div className="min-w-0 flex-1 px-3 py-2.5">
      <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{preview.site}</p>
      <p className="line-clamp-2 text-[15px] font-semibold leading-snug text-foreground">{preview.title}</p>
      {preview.description && <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{preview.description}</p>}
    </div>
  );
  return (
    <div className={cn("relative", className)}>
      <a
        href={preview.url}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        onClick={(e) => e.stopPropagation()}
        aria-label={`${preview.title}, on ${preview.site}`}
        className="block overflow-hidden rounded-xl border border-border bg-muted/40 transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {image ? (
          <>
            <div className="aspect-[1.91/1] w-full overflow-hidden border-b border-border bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- another site's picture, fetched for the card */}
              <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} className="size-full object-cover" />
            </div>
            {words}
          </>
        ) : (
          <div className="flex items-stretch">
            <div className="flex w-16 shrink-0 items-center justify-center border-r border-border bg-primary/10 text-primary">
              <Globe className="size-6" aria-hidden />
            </div>
            {words}
          </div>
        )}
      </a>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove link preview"
          className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-black/60 text-white shadow-sm backdrop-blur-sm transition-colors hover:bg-black/75"
        >
          <X className="size-4" strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}

/** While the composer asks for a card: the same frame, so the form doesn't jump when it arrives. */
export function LinkPreviewLoading({ site }: { site: string }) {
  return (
    <div role="status" className="flex items-center gap-3 rounded-xl border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
      <Globe className="size-4 shrink-0 animate-pulse" aria-hidden />
      <span className="truncate">Getting a preview of {site}…</span>
    </div>
  );
}
