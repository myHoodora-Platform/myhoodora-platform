import { Ticket } from "lucide-react";
import { PRIZE_NOTE, type CampaignPrize } from "@myhoodora/api-contract/campaigns";

/** What can be won, and how winners are chosen. Staff write both (Festive hub). */
export function PrizeCard({ prize }: { prize: CampaignPrize }) {
  return (
    <section aria-labelledby="prize" className="overflow-hidden rounded-2xl bg-[#f9b616] text-[#1c1416]">
      <div className="flex items-start gap-3 p-5">
        <Ticket className="mt-0.5 size-6 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="prize" className="text-sm font-bold">
            Stand a chance to win
          </h2>
          <p className="text-xl leading-snug font-bold text-balance">{prize.what}</p>
        </div>
      </div>
      <details className="border-t-2 border-dashed border-[#1c1416]/30 px-5 py-3.5 text-sm">
        <summary className="cursor-pointer font-bold">How winners are chosen</summary>
        <p className="mt-2 leading-relaxed whitespace-pre-line">{prize.rules}</p>
        <p className="mt-3 text-xs font-medium">{PRIZE_NOTE}</p>
      </details>
    </section>
  );
}
