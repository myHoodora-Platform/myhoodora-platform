import type { Metadata } from "next";
import { OddsPage } from "@/features/rewards/odds-page";

export const metadata: Metadata = {
  title: "Festive surprise odds | myHoodora",
  description: "The published chances for each outcome of the daily festive surprise.",
  robots: { index: false },
};

export default function Page() {
  return <OddsPage />;
}
