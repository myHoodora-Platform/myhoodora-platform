import type { Metadata } from "next";
import { FeedbackPage } from "@/features/prompts/feedback-page";

export const metadata: Metadata = { title: "Your feedback | myHoodora" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <FeedbackPage id={(await params).id} />;
}
