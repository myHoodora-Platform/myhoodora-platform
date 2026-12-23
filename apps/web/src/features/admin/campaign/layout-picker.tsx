"use client";

import { GREETING_LAYOUTS, type GreetingLayout } from "@myhoodora/api-contract/greetings";
import { cn } from "@myhoodora/ui/utils";

const CHOICES: Record<GreetingLayout, { name: string; hint: string }> = {
  popup: { name: "Pop-up", hint: "Over the page, picture first" },
  strip: { name: "Strip", hint: "Top of the feed, easy to close" },
  sheet: { name: "Bottom sheet", hint: "Slides up, the page stays in view" },
};

/** The campaign's "popup" is the card it has always had at the top of the feed. */
const BANNER_CARD = { name: "Feed card", hint: "Top of the feed, as now" };

/** A phone's outline with where the message sits: enough to choose by. */
function Sketch({ layout, banner }: { layout: GreetingLayout; banner?: boolean }) {
  return (
    <span aria-hidden className="relative mx-auto block h-[4.5rem] w-11 overflow-hidden rounded-lg border-2 border-current bg-background">
      <span className="absolute inset-x-1.5 top-[1.6rem] h-1 rounded-full bg-muted-foreground/30" />
      <span className="absolute inset-x-1.5 top-[2.2rem] h-1 rounded-full bg-muted-foreground/30" />
      <span className="absolute inset-x-1.5 top-[2.8rem] h-1 rounded-full bg-muted-foreground/30" />
      {layout === "popup" && banner && <span className="absolute inset-x-1 top-1.5 h-6 rounded-md bg-[#c8202a]" />}
      {layout === "popup" && !banner && (
        <>
          <span className="absolute inset-0 bg-foreground/25" />
          <span className="absolute inset-x-1.5 top-2 bottom-2 rounded-md bg-[#c8202a]" />
          <span className="absolute inset-x-1.5 bottom-2 h-4 rounded-b-md bg-white" />
        </>
      )}
      {layout === "strip" && <span className="absolute inset-x-1 top-1.5 h-4 rounded-md bg-[#c8202a]" />}
      {layout === "sheet" && (
        <>
          <span className="absolute inset-0 bg-foreground/25" />
          <span className="absolute inset-x-0 bottom-0 h-7 rounded-t-md bg-white" />
          <span className="absolute bottom-3 left-1.5 h-3 w-2.5 rounded-sm bg-[#c8202a]" />
        </>
      )}
    </span>
  );
}

/** How a greeting or the campaign is shown (contract §54 `layout`). */
export function LayoutPicker({ value, onChange, disabled, label = "How it shows", banner }: { value: GreetingLayout; onChange: (v: GreetingLayout) => void; disabled?: boolean; label?: string; banner?: boolean }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-2">
        {GREETING_LAYOUTS.map((l) => {
          const on = value === l;
          const choice = banner && l === "popup" ? BANNER_CARD : CHOICES[l];
          return (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(l)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center disabled:opacity-60",
                on ? "border-primary bg-primary/5 text-primary ring-1 ring-primary" : "border-border text-muted-foreground hover:bg-muted/50",
              )}
            >
              <Sketch layout={l} banner={banner} />
              <span className={cn("text-sm font-semibold", on ? "text-primary" : "text-foreground")}>{choice.name}</span>
              <span className="text-[11px] leading-tight">{choice.hint}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export const layoutName = (l: GreetingLayout) => CHOICES[l].name;
