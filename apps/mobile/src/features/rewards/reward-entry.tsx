import { campaignDay } from "@myhoodora/api-contract/campaign-art";
import { errorMessage } from "@myhoodora/api-contract/errors";
import { ACCOUNT_EMAIL_NOTE, activeGateLine, claimConsentExtra, claimLine, entryCopy, FORMAT_NAMES, resultHeadline, type RewardClaimView, type RewardFormat, type RewardOdds, type RewardPlayView, type RewardsView, type RewardTerms } from "@myhoodora/api-contract/rewards";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp, Gift, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { randomId } from "@/core/crypto/optional-crypto";
import { deviceId } from "@/core/invites/device-id";
import { MIN_TOUCH, useTheme } from "@/shared/theme/theme";
import { Button } from "@/shared/ui/button";
import { FormScrollView } from "@/shared/ui/form-scroll-view";
import { Text } from "@/shared/ui/text";
import { TextField } from "@/shared/ui/text-field";
import { getOdds, playReward, rewardKeys, sendClaim, trackRewardView, useRewards } from "./rewards-api";
import { GiftBoxes, ScratchCard, Wheel } from "./reveal-formats";

const RED = "#b3202a";

/** The festive surprise on the campaign screen (contract §57; the web's RewardEntry). Nothing until the API answers. */
export function RewardEntry() {
  const t = useTheme();
  const user = useSignedInUser();
  const client = useQueryClient();
  const q = useRewards();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const view = q.data;
  if (!view) return null;
  const copy = entryCopy(view);
  const Chevron = historyOpen ? ChevronUp : ChevronDown;
  return (
    <View style={[styles.card, { backgroundColor: t.colors.card, borderColor: t.colors.border }]}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: RED }]}>
          <Gift size={20} color="#fff" />
        </View>
        <View style={styles.flex}>
          <Text variant="heading">{copy.title}</Text>
          <Text variant="caption" tone="muted">
            {copy.body}
          </Text>
        </View>
      </View>
      {copy.action ? <Button label={copy.action} onPress={() => setOpen(true)} /> : null}
      {view.history.length > 0 ? (
        <View style={[styles.history, { borderColor: t.colors.border }]}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: historyOpen }} onPress={() => setHistoryOpen(!historyOpen)} style={styles.historyHead}>
            <Text variant="label" style={styles.flex}>
              My surprises ({view.history.length})
            </Text>
            <Chevron size={18} color={t.colors.mutedForeground} />
          </Pressable>
          {historyOpen
            ? view.history.map((p) => (
                <View key={p.id} style={[styles.historyRow, { borderTopColor: t.colors.border }]}>
                  <View style={styles.flex}>
                    <Text variant="label">{p.outcome.label}</Text>
                    {p.claim ? (
                      <Text variant="caption" tone="muted">
                        {claimLine(p.claim)}
                      </Text>
                    ) : null}
                  </View>
                  <Text variant="caption" tone="muted">
                    {campaignDay(p.playedAt)}
                  </Text>
                </View>
              ))
            : null}
        </View>
      ) : null}
      {view.terms ? <Terms terms={view.terms} /> : null}
      {open ? (
        <RevealModal
          view={view}
          onClose={() => {
            setOpen(false);
            void client.invalidateQueries({ queryKey: rewardKeys.mine(user.uid) });
          }}
        />
      ) : null}
    </View>
  );
}

/** Only once prizes are unlocked: the statements, and the odds and rules in the app itself. Collapsed until tapped. */
function Terms({ terms }: { terms: RewardTerms }) {
  const t = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [showing, setShowing] = useState<"odds" | "rules" | null>(null);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={styles.terms}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={[styles.link, styles.termsToggle]}>
        <Text variant="label" style={{ color: t.colors.primary }}>
          Terms & odds
        </Text>
        <Chevron size={16} color={t.colors.primary} />
      </Pressable>
      {expanded ? <TermsBody terms={terms} onShow={setShowing} /> : null}
      {showing ? <TermsModal kind={showing} rules={terms.rules} onClose={() => setShowing(null)} /> : null}
    </View>
  );
}

function TermsBody({ terms, onShow }: { terms: RewardTerms; onShow: (kind: "odds" | "rules") => void }) {
  const t = useTheme();
  return (
    <View style={styles.terms}>
      <Text variant="caption" tone="muted">
        {terms.noPurchase}
      </Text>
      <Text variant="caption" tone="muted">
        {terms.sponsorDisclaimer}
      </Text>
      {terms.permitRef ? (
        <Text variant="caption" tone="muted">
          Permit: {terms.permitRef}
        </Text>
      ) : null}
      <View style={styles.links}>
        <Pressable accessibilityRole="button" onPress={() => onShow("odds")} style={styles.link}>
          <Text variant="label" style={{ color: t.colors.primary }}>
            Odds
          </Text>
        </Pressable>
        {terms.rules ? (
          <Pressable accessibilityRole="button" onPress={() => onShow("rules")} style={styles.link}>
            <Text variant="label" style={{ color: t.colors.primary }}>
              Official rules
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function TermsModal({ kind, rules, onClose }: { kind: "odds" | "rules"; rules: string; onClose: () => void }) {
  const [odds, setOdds] = useState<RewardOdds | null | undefined>(undefined);
  useEffect(() => {
    if (kind === "odds") getOdds().then(setOdds, () => setOdds(null));
  }, [kind]);
  return (
    <FullModal title={kind === "odds" ? "The odds" : "Official rules"} onClose={onClose}>
      {kind === "rules" ? (
        <Text>{rules}</Text>
      ) : odds === undefined ? (
        <ActivityIndicator />
      ) : odds === null ? (
        <Text tone="muted">There is nothing published here right now.</Text>
      ) : (
        <View style={styles.gap}>
          <Text variant="caption" tone="muted">
            {odds.note}
          </Text>
          {odds.outcomes.map((o) => (
            <View key={o.label} style={styles.oddsRow}>
              <View style={styles.flex}>
                <Text>{o.label}</Text>
                {o.minActiveDays ? (
                  <Text variant="caption" tone="muted">
                    {activeGateLine(o.minActiveDays)}
                  </Text>
                ) : null}
              </View>
              <Text variant="label">{o.percent.toFixed(2)}%</Text>
            </View>
          ))}
        </View>
      )}
    </FullModal>
  );
}

function FullModal({ title, onClose, children, scroll = true }: { title: string; onClose: () => void; children: React.ReactNode; scroll?: boolean }) {
  const t = useTheme();
  const safe = useSafeAreaInsets();
  const Body = scroll ? FormScrollView : ScrollView;
  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.colors.background, paddingTop: safe.top }]}>
        <View style={styles.modalHead}>
          <Text variant="heading" style={styles.flex} numberOfLines={2}>
            {title}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={styles.close}>
            <X size={22} color={t.colors.foreground} />
          </Pressable>
        </View>
        <Body contentContainerStyle={[styles.modalBody, { paddingBottom: safe.bottom + 24 }]}>{children}</Body>
      </View>
    </Modal>
  );
}

const FORMAT_VIEW = { wheel: Wheel, scratch: ScratchCard, box: GiftBoxes } as const;

function RevealModal({ view, onClose }: { view: RewardsView; onClose: () => void }) {
  const user = useSignedInUser();
  // The server picks how today's opens (at random, the same all day); the neighbour doesn't choose.
  const format: RewardFormat = view.format;
  const [result, setResult] = useState<RewardPlayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One id for this attempt, kept across retries so a dropped answer never becomes a second play.
  const clientId = useRef(randomId());

  useEffect(() => trackRewardView(), []);

  const reveal = useCallback(async () => {
    setError(null);
    try {
      return await playReward(user, { format, clientId: clientId.current, device: await deviceId() });
    } catch (err) {
      setError(errorMessage(err, "Couldn't open it just now. Try again."));
      return null;
    }
  }, [user, format]);

  const Format = FORMAT_VIEW[format];
  return (
    <FullModal title={result ? "Today's surprise" : FORMAT_NAMES[format]} onClose={onClose}>
      <Text tone="muted">{result ? "Here's what today brought." : "Today's way to open it, picked for you. Whatever you see is decided the moment you open it."}</Text>
      {!result ? <Format outcomes={view.outcomes} reveal={reveal} onDone={setResult} /> : null}
      {error && !result ? (
        <Text tone="destructive" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {result ? <Result play={result} onClose={onClose} /> : null}
      {view.terms ? <Terms terms={view.terms} /> : null}
    </FullModal>
  );
}

function Result({ play, onClose }: { play: RewardPlayView; onClose: () => void }) {
  const t = useTheme();
  const [claim, setClaim] = useState<RewardClaimView | undefined>(play.claim);
  return (
    <View style={styles.gap} accessibilityLiveRegion="polite">
      <View style={[styles.result, { backgroundColor: t.colors.muted }]}>
        <Gift size={32} color={t.scheme === "dark" ? "#ff8a8a" : RED} />
        <Text variant="heading" style={styles.centerText}>
          {resultHeadline(play)}
        </Text>
        <Text variant="caption" tone="muted" style={styles.centerText}>
          {play.outcome.description}
        </Text>
      </View>
      {claim && !claim.submitted && claim.status === "pending" ? (
        <ClaimForm claim={claim} onSent={setClaim} />
      ) : (
        <>
          {claim ? (
            <Text variant="label" style={styles.centerText}>
              {claimLine(claim)}
            </Text>
          ) : null}
          <Button label="Done" onPress={onClose} />
        </>
      )}
    </View>
  );
}

function ClaimForm({ claim, onSent }: { claim: RewardClaimView; onSent: (c: RewardClaimView) => void }) {
  const t = useTheme();
  const user = useSignedInUser();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = consent && fullName.trim().length >= 2 && (!claim.needsPhone || phone.trim().length >= 7);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      onSent(await sendClaim(user, claim.id, { fullName: fullName.trim(), ...(claim.needsPhone && { phone: phone.trim() }), consent: true }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.gap}>
      <Text>Claim it by {campaignDay(claim.expiresAt)}. Our team checks every claim before anything is sent.</Text>
      <TextField label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" maxLength={80} />
      {claim.toAccountEmail ? (
        <Text variant="caption" tone="muted">
          {ACCOUNT_EMAIL_NOTE}
        </Text>
      ) : null}
      {claim.needsPhone ? <TextField label="Phone number for the top-up" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="0803 123 4567" /> : null}
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent(!consent)} style={styles.consent}>
        <View style={[styles.box, { borderColor: consent ? t.colors.primary : t.colors.border, backgroundColor: consent ? t.colors.primary : "transparent" }]}>{consent ? <Check size={14} color={t.colors.primaryForeground} strokeWidth={3} /> : null}</View>
        <Text variant="caption" style={styles.flex}>
          myHoodora may use my name{claimConsentExtra(claim)} only to check and deliver this. They are deleted on {campaignDay(claim.detailsDeleteAt)}.
        </Text>
      </Pressable>
      {error ? (
        <Text tone="destructive" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button label="Send claim" loading={busy} disabled={!ready} onPress={() => void submit()} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12 },
  row: { flexDirection: "row", gap: 12 },
  flex: { flex: 1 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  history: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
  historyHead: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", paddingHorizontal: 14 },
  historyRow: { flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  terms: { gap: 4 },
  termsToggle: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" },
  links: { flexDirection: "row", gap: 8 },
  link: { minHeight: MIN_TOUCH, justifyContent: "center", paddingRight: 8 },
  gap: { gap: 12 },
  oddsRow: { flexDirection: "row", gap: 12, paddingVertical: 6 },
  modalHead: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4, minHeight: 56 },
  close: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center" },
  modalBody: { padding: 16, gap: 20 },
  result: { borderRadius: 18, padding: 20, alignItems: "center", gap: 6 },
  centerText: { textAlign: "center" },
  consent: { flexDirection: "row", gap: 10, alignItems: "flex-start", minHeight: MIN_TOUCH },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center", marginTop: 1 },
});
