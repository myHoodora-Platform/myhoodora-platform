import type { Metadata } from "next";
import { FestivePage } from "@/features/campaign/festive-page";

export const metadata: Metadata = { title: "Celebrate your Hood | myHoodora" };

export default function Page() {
  return <FestivePage />;
}
