"use client";

import { Skeleton } from "@myhoodora/ui/skeleton";
import { ErrorState, PreviewNotice } from "@/components/shared/states";
import { useEffect, useState } from "react";
import { channelPrefs, DIGEST_DESCRIPTION, NOTIFICATION_CATEGORIES } from "@myhoodora/api-contract/settings";
import { getAppConfig } from "@/lib/api/app-config";
import type { NotificationCategory, Preferences } from "@/lib/api/settings";
import { NewsEmailSetting } from "@/features/news-emails/news-email-setting";
import { Segmented, SettingsSection, Switch } from "./ui";
import { usePreferences } from "./use-preferences";

const DIGEST = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "off", label: "Off" },
] as const;

/** Only the categories that really send an email (shared with the mobile app). */
const EMAIL_CATEGORIES = NOTIFICATION_CATEGORIES.filter((c) => c.email);

/** `/settings/notifications`: only switches that change something. Push goes to the phone app; the web has none. */
export function NotificationSettings() {
  const { prefs, error, change } = usePreferences();
  // Offered only while an admin has the digest switched on (app config `emails.digest`).
  const [digestOn, setDigestOn] = useState(false);
  useEffect(() => {
    let live = true;
    void getAppConfig().then((c) => live && setDigestOn(c?.emails?.digest ?? false));
    return () => {
      live = false;
    };
  }, []);

  if (error) return <ErrorState title="Couldn't load your settings" message={error} onRetry={() => window.location.reload()} />;
  if (!prefs) return <Skeleton className="h-96 rounded-2xl" />;

  const setChannel = (id: NotificationCategory, channel: "push" | "email", value: boolean) =>
    void change({
      ...prefs,
      notifications: { ...prefs.notifications, [id]: { ...channelPrefs(prefs, id), [channel]: value } },
    });

  return (
    <div className="space-y-4">
      <PreviewNotice endpoint="settings" />
      <SettingsSection title="Push notifications" description="Sent to the myHoodora app on your phone, and to any browser where you turned them on. Changes save automatically.">
        {NOTIFICATION_CATEGORIES.map((c) => (
          <Row key={c.id} label={c.label} description={c.description}>
            {c.pushLocked ? (
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-muted-foreground">Always on</span>
            ) : (
              <Switch label={`${c.label} push notifications`} checked={channelPrefs(prefs, c.id).push} onChange={(v) => setChannel(c.id, "push", v)} />
            )}
          </Row>
        ))}
      </SettingsSection>

      {EMAIL_CATEGORIES.length > 0 && (
        <SettingsSection title="Email" description="To the email address on your account.">
          {EMAIL_CATEGORIES.map((c) => (
            <Row key={c.id} label={c.label} description={c.emailDescription ?? c.description}>
              <Switch label={`${c.label} emails`} checked={channelPrefs(prefs, c.id).email} onChange={(v) => setChannel(c.id, "email", v)} />
            </Row>
          ))}
        </SettingsSection>
      )}

      <NewsEmailSetting />

      <SettingsSection title="Neighbourhood digest" description={DIGEST_DESCRIPTION}>
        <div className="px-4 py-4 sm:px-5">
          {digestOn ? (
            <Segmented label="Digest frequency" value={prefs.digest} options={DIGEST} onChange={(digest: Preferences["digest"]) => void change({ ...prefs, digest })} />
          ) : (
            <p className="text-sm text-muted-foreground">
              <span className="mr-2 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">Coming soon</span>
              We&apos;ll let you choose daily or weekly here once it&apos;s ready.
            </p>
          )}
        </div>
      </SettingsSection>
    </div>
  );
}

function Row({ label, description, children }: { label: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
      <div className="min-w-0">
        <p className="text-[15px] font-semibold">{label}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}
