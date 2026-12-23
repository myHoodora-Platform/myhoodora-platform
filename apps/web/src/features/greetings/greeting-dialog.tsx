"use client";

import { ringGradient } from "@myhoodora/api-contract/greetings";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@myhoodora/ui/dialog";
import { cn } from "@myhoodora/ui/utils";
import { useIsMobile, useMediaQuery } from "@/hooks/use-media-query";
import { AnnouncementBody, CloseDisc, widePicture, type FestiveMessage } from "./greeting-layouts";

/**
 * An announcement as a pop-up, in the middle of the screen. Also the preview in the admin. On a phone the
 * tall picture when the screen is tall enough (ours are never cropped); on a wide or short screen the wide
 * one, so it doesn't fill the window. `shape` forces one (a sheet on a wide screen asks for "wide").
 */
export function GreetingDialog({ message, onClose, onPress, shape }: { message: FestiveMessage; onClose: () => void; onPress?: () => void; shape?: "tall" | "wide" }) {
  const phone = useIsMobile();
  // A tall picture needs a tall screen: on a short phone the wide one keeps the button in sight.
  const roomy = useMediaQuery("(min-height: 700px)");
  const wide = (shape ?? (phone && roomy ? "tall" : "wide")) === "wide" && !!(widePicture(message) || !message.picture);
  const tallPicture = !wide && !!message.picture;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        hideClose
        className={cn(
          "min-w-64 gap-0 rounded-[1.75rem] border-0 p-[3px] shadow-2xl",
          tallPicture ? "w-[min(calc(100vw-2rem),23rem,calc((100dvh-18rem)*0.8))]" : "w-[min(calc(100vw-2rem),30rem)]",
        )}
        style={{ background: ringGradient(message.accent ?? "brand") }}
        // Focus the card itself, not its first button: a ring on "Not now" reads as a second button.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.6rem] bg-popover">
          <AnnouncementBody message={message} shape={wide ? "wide" : "tall"} Title={DialogTitle} Description={DialogDescription} onPress={onPress} onClose={onClose} />
        </div>
        <CloseDisc onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
