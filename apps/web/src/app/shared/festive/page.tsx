import type { Metadata } from "next";
import { FestiveLanding } from "@/features/campaign/festive-landing";

const title = "Celebrate your Hood on myHoodora";
const description = "Small things, done by neighbours, from Christmas into the New Year.";
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/festive" },
  openGraph: { title, description, url: "/festive", siteName: "myHoodora" },
  twitter: { card: "summary_large_image", title, description },
};

export default function Page() {
  return <FestiveLanding />;
}
