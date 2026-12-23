"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { NEWS_EMAILS_DETAIL, NEWS_EMAILS_LABEL, type NewsEmails } from "@myhoodora/api-contract/news-emails";
import { useAuth } from "@/context/AuthContext";
import { SettingsRow, SettingsSection, Switch } from "@/features/settings/ui";
import { errorMessage } from "@/lib/api/client";
import { getNewsEmails, setNewsEmails } from "@/lib/api/news-emails";

/** Settings → Notifications: emails from myHoodora itself, apart from the ones about your own activity. */
export function NewsEmailSetting() {
  const { user } = useAuth();
  const [state, setState] = useState<NewsEmails | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (user) getNewsEmails(user).then(setState, () => undefined);
  }, [user]);
  if (!state) return null;
  const change = async (on: boolean) => {
    if (!user) return;
    setSaving(true);
    try {
      setState(await setNewsEmails(user, on, "settings"));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <SettingsSection title="From myHoodora">
      <SettingsRow label={NEWS_EMAILS_LABEL} description={state.canTurnOn || state.on ? NEWS_EMAILS_DETAIL : "Confirm your email address first, then you can turn this on."}>
        <Switch label={NEWS_EMAILS_LABEL} checked={state.on} disabled={saving || (!state.on && !state.canTurnOn)} onChange={(on) => void change(on)} />
      </SettingsRow>
    </SettingsSection>
  );
}
