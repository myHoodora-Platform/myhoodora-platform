import type { ComponentType, SVGProps } from "react";
import {
  Activity,
  BadgeDollarSign,
  BarChart3,
  Building2,
  CalendarDays,
  FileText,
  Flag,
  Gauge,
  History,
  Inbox,
  LayoutDashboard,
  MapPin,
  MapPinned,
  Megaphone,
  MessageCircleReply,
  MessageSquareHeart,
  PartyPopper,
  Scale,
  ShoppingBag,
  Siren,
  SlidersHorizontal,
  Sparkles,
  TreePine,
  Trophy,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  UsersRound,
} from "lucide-react";
import type { AdminOverview, Capability } from "@/lib/api/admin/types";

export interface AdminNavItem {
  title: string;
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Hidden unless the viewer's role has this capability. */
  capability?: Capability;
  /** Count of open work shown as a badge. */
  badge?: keyof AdminOverview["attention"];
}

export interface AdminNavSection {
  label: string;
  items: AdminNavItem[];
}

/** Information architecture — docs/archive/2026-09-29-admin-target-architecture.md §3. */
export const ADMIN_NAV: AdminNavSection[] = [
  {
    label: "",
    items: [{ title: "Overview", href: "/admin", icon: LayoutDashboard }],
  },
  {
    label: "Moderation",
    items: [
      {
        title: "Queue",
        href: "/admin/moderation",
        icon: Flag,
        badge: "openReports",
      },
      { title: "Needs a reply", href: "/admin/console", icon: MessageCircleReply },
      {
        title: "Appeals",
        href: "/admin/moderation/appeals",
        icon: Scale,
        badge: "openAppeals",
        capability: "moderation.act",
      },
      { title: "History", href: "/admin/moderation/history", icon: History },
    ],
  },
  {
    label: "Community",
    items: [
      { title: "Hoods", href: "/admin/hoods", icon: MapPin },
      { title: "Neighbours", href: "/admin/neighbours", icon: Users },
      {
        title: "Verification",
        href: "/admin/verification",
        icon: UserCheck,
        badge: "pendingVerifications",
      },
      {
        title: "Neighbourhood requests",
        href: "/admin/hood-requests",
        icon: MapPinned,
        badge: "pendingHoodRequests",
        capability: "verification.review",
      },
    ],
  },
  {
    label: "Content",
    items: [
      { title: "Posts", href: "/admin/posts", icon: FileText },
      {
        title: "Safety alerts",
        href: "/admin/alerts",
        icon: Siren,
        badge: "liveUrgentAlerts",
      },
      { title: "Groups", href: "/admin/groups", icon: UsersRound },
      { title: "Marketplace", href: "/admin/marketplace", icon: ShoppingBag },
      { title: "Events", href: "/admin/events", icon: CalendarDays },
      { title: "Hood content", href: "/admin/hood-content", icon: Sparkles },
      { title: "Invites", href: "/admin/invites", icon: UserPlus },
      { title: "Launch challenge", href: "/admin/engagement", icon: Trophy },
      { title: "Festive hub", href: "/admin/festive", icon: TreePine },
      { title: "Announcements", href: "/admin/announcements", icon: Megaphone, capability: "engagement.manage" },
      { title: "Activation", href: "/admin/dashboards", icon: Gauge },
    ],
  },
  {
    label: "Businesses",
    items: [
      {
        title: "Businesses",
        href: "/admin/businesses",
        icon: Building2,
        badge: "businessApplications",
        capability: "businesses.review",
      },
    ],
  },
  {
    label: "Support",
    items: [
      {
        title: "Inbox",
        href: "/admin/inbox",
        icon: Inbox,
        badge: "unansweredInbox",
      },
      {
        title: "Broadcasts",
        href: "/admin/broadcasts",
        icon: Megaphone,
        capability: "broadcasts.send",
      },
      {
        title: "Feedback",
        href: "/admin/feedback",
        icon: MessageSquareHeart,
        capability: "feedback.manage",
      },
    ],
  },
  {
    label: "Sponsored",
    items: [
      {
        title: "Ads",
        href: "/admin/ads",
        icon: BadgeDollarSign,
        capability: "ads.manage",
      },
    ],
  },
  {
    label: "Insights",
    items: [
      { title: "Insights", href: "/admin/insights", icon: BarChart3 },
      { title: "Analytics", href: "/admin/analytics", icon: Activity },
    ],
  },
  {
    label: "Settings",
    items: [
      {
        title: "Team & roles",
        href: "/admin/settings/team",
        icon: UserCog,
        capability: "team.manage",
      },
      {
        title: "Platform",
        href: "/admin/settings/platform",
        icon: SlidersHorizontal,
        capability: "settings.manage",
      },
      {
        title: "Seasons",
        href: "/admin/settings/seasons",
        icon: PartyPopper,
        capability: "settings.manage",
      },
    ],
  },
];

/**
 * "/admin" is a prefix of every admin route, so it only matches exactly.
 * "/admin/moderation" must not stay active on "/admin/moderation/history".
 */
export function isNavItemActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === "/admin") return false;
  if (href === "/admin/moderation")
    return pathname.startsWith("/admin/moderation/reports");
  return pathname.startsWith(`${href}/`);
}
