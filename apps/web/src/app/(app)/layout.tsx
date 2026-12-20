import { AppShell } from "@/components/layout/app-shell/app-shell";
import type { Metadata } from "next";
import { FeedProvider } from "@/features/feed/feed-context";
import { UsageTracker } from "@/features/analytics/usage-tracker";

/** Private to signed-in neighbours: never for search results, whatever links to it. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Signed-in pages render per request, not as prebuilt static pages. They're
 * behind login and client-rendered anyway, and as static pages the Next
 * router caches them without their query string, so a page first opened as
 * /for-sale?filter=free could never navigate back to plain /for-sale (the
 * "All" chips, sidebar links and URL clean-ups silently did nothing).
 */
export const dynamic = "force-dynamic";

/** Signed-in app shell. The (app) route group adds no URL segment. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <FeedProvider>
      <UsageTracker />
      <AppShell>{children}</AppShell>
    </FeedProvider>
  );
}
