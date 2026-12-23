"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@myhoodora/ui/dialog";
import { cn } from "@myhoodora/ui/utils";

/** The name in a `Content-Disposition` header (the UTF-8 one when there is one). */
export function nameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf) {
    try {
      return decodeURIComponent(utf[1]!.trim());
    } catch {
      /* fall back to the plain one */
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? null;
}

/**
 * Save one of our generated pictures, from `/i/<code>/save` (contract: the Invite page), which names the file
 * itself ("myHoodora invite - Igando - QAQQC.jpg"): Chrome ignored the `download` attribute and saved a random
 * id with no extension. On a computer the browser downloads it straight from that address. On a phone the
 * share sheet opens, with "Save image" and WhatsApp Status; where a browser can't share files (or the page
 * isn't on https) the picture opens full size, to press and hold, since a downloaded file lands out of sight.
 */
export async function savePicture(saveUrl: string): Promise<"shared" | "saved" | "cancelled" | "show"> {
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  if (!coarse) {
    const a = Object.assign(document.createElement("a"), { href: saveUrl });
    document.body.appendChild(a);
    a.click();
    a.remove();
    return "saved";
  }
  if (typeof navigator.canShare !== "function") return "show";
  const res = await fetch(saveUrl, { cache: "no-store" });
  if (!res.ok) throw new Error("Couldn't get the picture. Try again.");
  const blob = await res.blob();
  const file = new File([blob], nameFromDisposition(res.headers.get("content-disposition")) ?? "myHoodora picture.jpg", { type: blob.type });
  if (!navigator.canShare({ files: [file] })) return "show";
  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
    return "show";
  }
}

export function SavePictureButton({ saveUrl, preview, label, className }: { saveUrl: string; preview: string; label: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [showing, setShowing] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const how = await savePicture(saveUrl);
            if (how === "saved") toast.success("Saving the picture to your downloads.");
            if (how === "show") setShowing(true);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Couldn't save the picture.");
          } finally {
            setBusy(false);
          }
        }}
        className={cn("disabled:opacity-60", className)}
      >
        <Download className={cn("size-4", busy && "animate-pulse")} aria-hidden /> {busy ? "Getting picture…" : label}
      </button>
      <Dialog open={showing} onOpenChange={setShowing}>
        <DialogContent className="max-w-2xl gap-3 p-4">
          <DialogTitle className="pr-8">Save the picture</DialogTitle>
          <DialogDescription>Press and hold the picture, then choose “Save image” or “Add to Photos”.</DialogDescription>
          {/* eslint-disable-next-line @next/next/no-img-element -- our own generated picture, shown full size to save */}
          <img src={preview} alt="Your picture to save" width={1200} height={630} className="h-auto w-full rounded-lg [-webkit-touch-callout:default]" />
        </DialogContent>
      </Dialog>
    </>
  );
}
