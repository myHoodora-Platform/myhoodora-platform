"use client";

import { AdminPageHeader } from "@/components/admin/page-header";
import { GreetingsPanel } from "./greetings-panel";

/** Admin → Announcements: the same list as the Festive hub's, all year round. */
export function AnnouncementsPage() {
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Announcements" description="Pop-ups, sheets and strips in the app and on the website, with a push if you like. For news, reminders, festive greetings and sponsors. Use sparingly: every one interrupts someone." />
      <GreetingsPanel title="All announcements" />
    </div>
  );
}
