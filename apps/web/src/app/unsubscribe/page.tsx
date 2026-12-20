import { Suspense } from "react";
import type { Metadata } from "next";
import { UnsubscribePage } from "@/features/news-emails/unsubscribe-page";

/** The link in the address identifies someone: never indexed, never sent on as a referrer. */
export const metadata: Metadata = { title: "Unsubscribe | myHoodora", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page() {
  return (
    <Suspense>
      <UnsubscribePage />
    </Suspense>
  );
}
