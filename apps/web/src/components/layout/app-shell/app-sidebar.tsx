"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PartyPopper, Plus, UserPlus } from "lucide-react";
import { cn } from "@myhoodora/ui/utils";
import { useComposer } from "@/features/feed/composer-context";
import { navTourId } from "@/features/tour/placement";
import { ROUTES } from "@/lib/routes";
import { GetTheAppCard } from "@/features/app-prompts/get-the-app-card";
import { useCampaignBanner } from "@/features/campaign/use-campaign";
import { PRIMARY_NAV, isNavActive } from "./navigation";

/** Desktop left nav (≥1024px). Mobile uses MobileTabBar instead. */
export function AppSidebar() {
  const pathname = usePathname();
  const { openComposer } = useComposer();
  const campaign = useCampaignBanner();

  return (
    <aside className="sticky top-[72px] hidden max-h-[calc(100dvh-72px)] w-[232px] shrink-0 flex-col self-start overflow-y-auto py-6 lg:flex">
      <nav aria-label="Main">
        <ul className="space-y-1">
          {PRIMARY_NAV.map((item) => {
            const active = isNavActive(pathname, item);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  data-tour={navTourId(item.href)}
                  className={cn(
                    "flex h-12 items-center gap-4 rounded-xl px-3 text-[17px] transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none",
                    active ? "font-bold text-foreground" : "font-medium text-foreground/80",
                  )}
                >
                  <item.icon
                    className={cn("size-6", active && "fill-primary/15 text-primary")}
                    strokeWidth={active ? 2.4 : 1.8}
                    aria-hidden
                  />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <button
        type="button"
        onClick={() => openComposer()}
        className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-bold text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <Plus className="size-5" aria-hidden />
        Post
      </button>

      <Link
        href={ROUTES.invite}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-primary/40 text-[15px] font-semibold text-primary transition-colors hover:bg-primary/5"
      >
        <UserPlus className="size-5" aria-hidden />
        Invite neighbours
      </Link>

      {campaign && (
        <Link href={ROUTES.festive} aria-current={pathname === ROUTES.festive ? "page" : undefined} className="mt-3 flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-[15px] font-semibold hover:bg-muted">
          <PartyPopper className="size-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 leading-tight">{campaign.title}</span>
        </Link>
      )}

      <div className="mt-6 space-y-1 px-3 text-[15px] font-medium text-foreground/80">
        <Link href={ROUTES.settings} className="block py-1.5 hover:underline">
          Settings
        </Link>
        <Link href={ROUTES.help} className="block py-1.5 hover:underline">
          Help centre
        </Link>
        <Link href={ROUTES.guidelines} className="block py-1.5 hover:underline">
          Community guidelines
        </Link>
      </div>
      <GetTheAppCard />
    </aside>
  );
}
