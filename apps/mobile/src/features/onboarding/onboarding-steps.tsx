import { areaPreview, citiesByState, CITY_NOT_LISTED, listedCity } from "@myhoodora/api-contract/coverage";
import { errorMessage } from "@myhoodora/api-contract/errors";
import { gpsTooLoose, joinAddress } from "@myhoodora/api-contract/lookups";
import { Check, CircleAlert, Hourglass, House, Keyboard, Lock, LocateFixed, MapPin, MapPinned, Pencil, ShieldCheck, Tag, ThumbsUp, TriangleAlert } from "lucide-react-native";
import { useRef, useState, type ComponentType } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View, type TextInput } from "react-native";
import { MIN_TOUCH, tint, useTheme } from "@/shared/theme/theme";
import { MascotLockup } from "@/shared/ui/brand";
import { Chip } from "@/shared/ui/chip";
import { InlineAlert } from "@/shared/ui/inline-alert";
import { Text } from "@/shared/ui/text";
import { TextField } from "@/shared/ui/text-field";
import { confirmAction, formatAccuracy, formatDistance, LOOSE_GPS_M, needsBetterPoint } from "./onboarding-rules";
import { useCoverage } from "./use-coverage";
import type { Onboarding } from "./use-onboarding";

type IconType = ComponentType<{ size?: number; color?: string }>;

export function StepHeading({ title, body, centred = false }: { title: string; body?: string; centred?: boolean }) {
  const align = centred ? styles.centred : undefined;
  return (
    <View style={styles.heading}>
      <Text variant="title" style={[styles.title, align]}>
        {title}
      </Text>
      {body ? (
        <Text tone="muted" style={align}>
          {body}
        </Text>
      ) : null}
    </View>
  );
}

/** The web's PrivacyNote: said where the address is asked for, not buried in a policy. */
export function PrivacyNote() {
  const t = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: t.colors.muted, borderRadius: t.radius.xl }]}>
      <Lock size={16} color={t.colors.primary} />
      <Text variant="caption" style={styles.flex}>
        Your address is private. Neighbours only ever see your neighbourhood&apos;s name.
      </Text>
    </View>
  );
}

/** A large round icon at the top of an outcome screen. */
function Badge({ Icon, tone = "primary" }: { Icon: IconType; tone?: "primary" | "warning" | "destructive" }) {
  const t = useTheme();
  const look = { primary: [tint(t.colors.primary), t.colors.primary], warning: [t.colors.warningSoft, t.colors.warning], destructive: [t.colors.dangerSoft, t.colors.destructive] }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: look[0] }]}>
      <Icon size={34} color={look[1]} />
    </View>
  );
}

// ── Step 1: name and address ────────────────────────────────────────────────

/** One answer to "Are you at home right now?". */
function ChoiceCard({ selected, Icon, title, detail, onPress }: { selected: boolean; Icon: IconType; title: string; detail: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={title}
      accessibilityHint={detail}
      style={({ pressed }) => [
        styles.choice,
        { borderColor: selected ? t.colors.primary : t.colors.border, backgroundColor: pressed || selected ? tint(t.colors.primary, 0.06) : t.colors.card, borderRadius: t.radius["2xl"] },
      ]}
    >
      <Icon size={22} color={selected ? t.colors.primary : t.colors.mutedForeground} />
      <View style={styles.flex}>
        <Text variant="label" style={styles.choiceTitle}>
          {title}
        </Text>
        <Text variant="caption" tone="muted">
          {detail}
        </Text>
      </View>
      {selected ? <Check size={20} color={t.colors.primary} /> : null}
    </Pressable>
  );
}

/** At home: where the phone's location stands, and what to do when it can't be had. */
function LocateStatus({ o }: { o: Onboarding }) {
  const t = useTheme();
  const { locate } = o;
  const found = locate.status === "found";
  return (
    <View style={[styles.locate, { borderColor: found ? t.colors.primary : t.colors.border, backgroundColor: found ? tint(t.colors.primary, 0.06) : t.colors.card, borderRadius: t.radius["2xl"] }]}>
      <View style={[styles.locateIcon, { backgroundColor: t.colors.primary }]}>
        {locate.status === "locating" ? <ActivityIndicator color={t.colors.primaryForeground} /> : found ? <Check size={22} color={t.colors.primaryForeground} /> : <LocateFixed size={22} color={t.colors.primaryForeground} />}
      </View>
      <View style={[styles.flex, styles.locateBody]} accessibilityLiveRegion="polite">
        {locate.status === "locating" ? (
          <>
            <Text variant="label">Finding your location…</Text>
            <Text variant="caption" tone="muted">
              Allow location access if your phone asks.
            </Text>
          </>
        ) : found ? (
          <>
            <Text variant="label">Location found</Text>
            <Text variant="caption" tone="muted">
              {`${locate.accuracyM ? `${formatAccuracy(locate.accuracyM).replace(/^w/, "W")}. ` : ""}You'll check it on a map next.`}
            </Text>
          </>
        ) : (
          <>
            <Text variant="label">{locate.status === "failed" ? locate.message : "We'll use your phone's location."}</Text>
            <View style={styles.locateActions}>
              <Text variant="label" tone="primary" onPress={() => void o.locateMe()} accessibilityRole="button" style={styles.link}>
                {locate.status === "failed" ? "Try again" : "Use my location"}
              </Text>
              {locate.status === "failed" ? (
                <Text variant="label" tone="primary" onPress={() => o.chooseAtHome(false)} accessibilityRole="button" style={styles.link}>
                  Type your address instead
                </Text>
              ) : null}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

export function DetailsStep({ o }: { o: Onboarding }) {
  const t = useTheme();
  // Grouped by state, A to Z, so people find their city under their state.
  const groups = citiesByState(useCoverage());
  const cities = groups.flatMap((g) => g.cities);
  const streetRef = useRef<TextInput>(null);
  const areaRef = useRef<TextInput>(null);
  const cityRef = useRef<TextInput>(null);
  const gpsKept = o.point?.source === "gps";
  // City/LGA: the live cities as chips, then "My city isn't listed", which reveals the text box. A
  // prefilled city that isn't listed (a draft, the profile, a GPS lookup) shows as not listed, text kept.
  const [notListed, setNotListed] = useState(false);
  const listed = listedCity(cities, o.address.city);
  const typingCity = notListed || (o.address.city.trim() !== "" && !listed);
  return (
    <>
      <StepHeading title="Let's find your neighbourhood" body="Tell us your name and where you live, and we'll connect you with verified neighbours nearby." />
      {o.problem ? <InlineAlert>{o.problem}</InlineAlert> : null}
      <TextField
        label="Your name"
        placeholder="e.g. Adaeze Okafor"
        value={o.name}
        onChangeText={o.editName}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={() => (o.atHome === false ? streetRef.current?.focus() : undefined)}
        hint="Use the name your neighbours know you by."
        error={o.errors?.name}
        maxLength={60}
      />
      <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel="Are you at home right now?">
        <Text variant="label">Are you at home right now?</Text>
        <ChoiceCard selected={o.atHome === true} Icon={House} title="Yes, I'm at home" detail="We'll use your location: no address to type" onPress={() => o.chooseAtHome(true)} />
        <ChoiceCard selected={o.atHome === false} Icon={Keyboard} title="No" detail="I'll type my address" onPress={() => o.chooseAtHome(false)} />
        {o.errors?.atHome ? (
          <View style={styles.fieldError} accessibilityLiveRegion="polite">
            <CircleAlert size={15} color={t.colors.destructive} />
            <Text variant="caption" tone="destructive" style={styles.flex}>
              {o.errors.atHome}
            </Text>
          </View>
        ) : null}
        {o.atHome === true ? <LocateStatus o={o} /> : null}
      </View>
      {o.atHome === false ? (
        <View style={styles.group}>
          <TextField
            ref={streetRef}
            label="Street address"
            placeholder="e.g. 12 Admiralty Way"
            value={o.address.street}
            onChangeText={(street) => o.editAddress({ street })}
            autoComplete="address-line1"
            textContentType="streetAddressLine1"
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => areaRef.current?.focus()}
            error={o.errors?.street}
            maxLength={100}
          />
          <TextField
            ref={areaRef}
            label="Area"
            placeholder="e.g. Lekki Phase 1 or Magodo GRA"
            value={o.address.area}
            onChangeText={(area) => o.editAddress({ area })}
            autoComplete="address-line2"
            textContentType="sublocality"
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => (typingCity ? cityRef.current?.focus() : undefined)}
            hint="Many streets share a name. This tells us which is yours."
            error={o.errors?.area}
            maxLength={100}
          />
          <Text variant="label">City/LGA</Text>
          {groups.map((g) => (
            <View key={g.state} style={styles.stateGroup} accessibilityLabel={`Cities in ${g.state}`}>
              <Text variant="caption" tone="muted">
                {g.state}
              </Text>
              <View style={styles.chips}>
                {g.cities.map((city) => (
                  <Chip
                    key={`${g.state}|${city}`}
                    label={city}
                    selected={!typingCity && listed === city}
                    onPress={() => {
                      setNotListed(false);
                      o.editAddress({ city });
                    }}
                  />
                ))}
              </View>
            </View>
          ))}
          <View style={styles.chips}>
            <Chip
              label={CITY_NOT_LISTED}
              selected={typingCity}
              onPress={() => {
                setNotListed(true);
                // A fresh box, unless what's there is already typed text.
                if (listed) o.editAddress({ city: "" });
              }}
            />
          </View>
          {typingCity ? (
            <TextField
              ref={cityRef}
              label="Your city or LGA"
              placeholder="e.g. Abeokuta"
              value={o.address.city}
              onChangeText={(city) => o.editAddress({ city })}
              autoComplete="postal-address-locality"
              textContentType="addressCity"
              autoCapitalize="words"
              returnKeyType="done"
              onSubmitEditing={() => void o.toConfirm()}
              error={o.errors?.city}
              maxLength={100}
            />
          ) : o.errors?.city ? (
            <View style={styles.fieldError} accessibilityLiveRegion="polite">
              <CircleAlert size={15} color={t.colors.destructive} />
              <Text variant="caption" tone="destructive" style={styles.flex}>
                {o.errors.city}
              </Text>
            </View>
          ) : null}
          {gpsKept ? (
            <Text variant="caption" tone="muted">
              We&apos;ll match you using the location we found. Not at home right now?{" "}
              <Text variant="caption" tone="primary" onPress={o.forgetLocation} accessibilityRole="button" style={styles.link}>
                Find the address above instead
              </Text>
            </Text>
          ) : null}
        </View>
      ) : null}
      <PrivacyNote />
    </>
  );
}

// ── Step 2: check the neighbourhood before joining ──────────────────────────

function Verdict({ o }: { o: Onboarding }) {
  const t = useTheme();
  if (o.previewError) {
    return (
      <InlineAlert action={<Text variant="label" tone="primary" onPress={o.retryPreview} accessibilityRole="button">Try again</Text>}>
        {errorMessage(o.previewError)}
      </InlineAlert>
    );
  }
  if (!o.preview) {
    return (
      <View style={styles.checking} accessibilityLiveRegion="polite">
        <ActivityIndicator color={t.colors.primary} />
        <Text tone="muted">Checking which neighbourhood this is…</Text>
      </View>
    );
  }
  const { hood, nearbyHoods, cannotJoin } = o.preview;
  if (hood) {
    return (
      <View style={[styles.verdict, { backgroundColor: cannotJoin ? t.colors.warningSoft : tint(t.colors.primary, 0.08), borderColor: cannotJoin ? t.colors.warning : t.colors.primary, borderWidth: 1.5, borderRadius: t.radius["2xl"] }]} accessibilityLiveRegion="polite">
        <ShieldCheck size={22} color={cannotJoin ? t.colors.warning : t.colors.primary} />
        <View style={styles.flex}>
          <Text variant="caption" tone="muted">
            This address is in
          </Text>
          <Text variant="title">{hood.name}</Text>
          <Text variant="caption" tone="muted">
            {hood.city}
          </Text>
          <Text variant="caption" style={styles.verdictNote}>
            {cannotJoin ?? "Not your neighbourhood? Edit your address, or use your current location at home."}
          </Text>
        </View>
      </View>
    );
  }
  const [closest] = nearbyHoods;
  return (
    <View style={[styles.verdict, { backgroundColor: t.colors.muted, borderRadius: t.radius["2xl"] }]} accessibilityLiveRegion="polite">
      <MapPinned size={22} color={t.colors.mutedForeground} />
      <Text style={styles.flex}>
        {closest
          ? `This address is just outside our neighbourhoods. The closest is ${closest.name} (${formatDistance(closest.distanceMeters)}), and you can ask to join it next.`
          : "This address isn't in one of our neighbourhoods yet. You can still join with limited access."}
      </Text>
    </View>
  );
}

export function ConfirmStep({ o }: { o: Onboarding }) {
  const t = useTheme();
  const source = o.point?.source ?? null;
  // A GPS fix looser than HOME_GPS_MAX_M is placed on the map from where it fell (Step 5).
  const looseGps = source === "gps" && gpsTooLoose(o.point?.accuracyM);
  return (
    <>
      <StepHeading title="Is this your neighbourhood?" body="It decides whose posts you see and who you can message, so check it before you join." />
      {o.problem ? <InlineAlert>{o.problem}</InlineAlert> : null}
      <View style={[styles.addressRow, { borderColor: t.colors.border, borderRadius: t.radius["2xl"], backgroundColor: t.colors.card }]}>
        <MapPin size={20} color={t.colors.primary} />
        <View style={styles.flex}>
          <Text variant="label">{o.atHome ? "Your current location" : "Your address"}</Text>
          <Text variant="caption" tone="muted">
            {o.atHome ? "No address needed: only your neighbourhood's name is shown to others." : joinAddress(o.address)}
          </Text>
        </View>
        <Pressable onPress={o.backToDetails} accessibilityRole="button" accessibilityLabel={o.atHome ? "Change how we find your home" : "Edit your address"} hitSlop={10} style={styles.edit}>
          <Pencil size={14} color={t.colors.primary} />
          <Text variant="label" tone="primary">
            Edit
          </Text>
        </Pressable>
      </View>
      {looseGps ? (
        <InlineAlert tone="warning">{`Your phone placed you ${formatAccuracy(o.point!.accuracyM!)}. Move the pin onto your home.`}</InlineAlert>
      ) : source === "area" ? (
        <InlineAlert
          tone="warning"
          action={
            <Text variant="label" tone="primary" onPress={() => void o.locateMe()} accessibilityRole="button">
              {o.locate.status === "locating" ? "Finding your location…" : "Use my current location"}
            </Text>
          }
        >
          {o.point?.basis === "city"
            ? `We couldn't find ${o.address.area.trim() || "your area"}. We've started the map in ${o.address.city.trim() || "your city"}. Move the pin onto your home.`
            : `We couldn't find ${o.address.street.trim() || "your street"} in ${o.address.area.trim() || "your area"}, so we can't tell which neighbourhood your home is in. Place your home on the map, use your current location (best at home), or edit the street name.`}
        </InlineAlert>
      ) : (
        <>
          {o.locate.status === "failed" ? <InlineAlert tone="warning">{o.locate.message}</InlineAlert> : null}
          {source === "gps" && o.point?.accuracyM && o.point.accuracyM > LOOSE_GPS_M ? (
            <InlineAlert tone="info">{`Your phone placed you ${formatAccuracy(o.point.accuracyM)}. If the neighbourhood below isn't yours, try again at home or edit your address.`}</InlineAlert>
          ) : null}
          <Verdict o={o} />
        </>
      )}
      <PrivacyNote />
    </>
  );
}

/**
 * The label of step 2's main button, and whether it can be pressed. When only the area was found it opens
 * the map instead (`placeOnMap`), so the neighbour can put the pin on their home.
 */
export function confirmButton(o: Onboarding): { label: string; enabled: boolean; placeOnMap?: true } {
  if (o.point && needsBetterPoint(o.point.source, o.point.accuracyM)) return { label: "Place your home on the map", enabled: true, placeOnMap: true };
  if (!o.preview) return { label: "Checking…", enabled: false };
  const action = confirmAction(o.preview, o.point?.source ?? null, o.point?.accuracyM);
  if (action.kind === "join") return { label: `Yes, join ${action.hoodName}`, enabled: true };
  if (action.kind === "blocked") return { label: "You can't join yet", enabled: false };
  return { label: "Continue", enabled: true };
}

// ── Step 3: saving and checking ─────────────────────────────────────────────

function CheckItem({ label, state }: { label: string; state: "waiting" | "active" | "done" }) {
  const t = useTheme();
  return (
    <View style={styles.checkItem} accessible accessibilityLabel={`${label}: ${state === "done" ? "done" : state === "active" ? "in progress" : "waiting"}`}>
      <View style={[styles.checkDot, { backgroundColor: state === "done" ? t.colors.primary : state === "active" ? tint(t.colors.primary) : t.colors.muted }]}>
        {state === "done" ? <Check size={14} color={t.colors.primaryForeground} /> : state === "active" ? <ActivityIndicator size="small" color={t.colors.primary} /> : null}
      </View>
      <Text variant="label" tone={state === "waiting" ? "muted" : "default"}>
        {label}
      </Text>
    </View>
  );
}

export function VerifyingStep({ o }: { o: Onboarding }) {
  const t = useTheme();
  const saving = o.milestone === "saving";
  return (
    <View style={styles.centre}>
      <Badge Icon={ShieldCheck} />
      <StepHeading centred title="Joining your neighbourhood" body="This only takes a moment." />
      <View style={[styles.checklist, { borderColor: t.colors.border, borderRadius: t.radius["2xl"], backgroundColor: t.colors.card }]} accessibilityLiveRegion="polite">
        <CheckItem label="Saving your details" state={saving ? "active" : "done"} />
        <CheckItem label="Matching you to a neighbourhood" state={saving ? "waiting" : "active"} />
      </View>
    </View>
  );
}

// ── Outcomes ────────────────────────────────────────────────────────────────

const FIRST_THINGS: { Icon: IconType; title: string; body: string }[] = [
  { Icon: TriangleAlert, title: "Safety alerts", body: "Security, power and flooding updates from your street." },
  { Icon: ThumbsUp, title: "Trusted recommendations", body: "Artisans, tailors and schools neighbours vouch for." },
  { Icon: Tag, title: "For sale and free", body: "Good deals and giveaways from people nearby." },
];

export function JoinedStep({ o }: { o: Onboarding }) {
  const t = useTheme();
  return (
    <View style={styles.centre} accessibilityLiveRegion="polite">
      <MascotLockup height={110} />
      <StepHeading centred title={`Welcome to ${o.joinedHood ?? "your neighbourhood"}!`} body="You're a verified neighbour. Here's what's waiting for you:" />
      <View style={styles.things}>
        {FIRST_THINGS.map(({ Icon, title, body }) => (
          <View key={title} style={[styles.thing, { backgroundColor: t.colors.card, borderColor: t.colors.border, borderRadius: t.radius["2xl"] }]}>
            <View style={[styles.thingIcon, { backgroundColor: tint(t.colors.primary) }]}>
              <Icon size={20} color={t.colors.primary} />
            </View>
            <View style={styles.flex}>
              <Text variant="label">{title}</Text>
              <Text variant="caption" tone="muted">
                {body}
              </Text>
            </View>
          </View>
        ))}
      </View>
      {o.problem ? <InlineAlert>{o.problem}</InlineAlert> : null}
    </View>
  );
}

export function NearbyStep({ o }: { o: Onboarding }) {
  const t = useTheme();
  const only = o.nearby.length === 1 ? o.nearby[0] : null;
  return (
    <>
      <View style={styles.centre}>
        <Badge Icon={MapPinned} />
        <StepHeading
          centred
          title="You're close to a neighbourhood"
          body={
            only
              ? `Your address isn't inside one of our neighbourhoods yet, but you're near ${only.name}. Would you like to join?`
              : "Your address isn't inside one of our neighbourhoods yet, but you're near these. Choose the one you'd like to join."
          }
        />
      </View>
      {o.problem ? <InlineAlert>{o.problem}</InlineAlert> : null}
      <View accessibilityRole="radiogroup" style={styles.group}>
        {o.nearby.map((h, i) => {
          const checked = h.id === o.selectedHoodId;
          return (
            <Pressable
              key={h.id}
              onPress={() => o.selectHood(h.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              accessibilityLabel={`${h.name}, ${h.city}, ${formatDistance(h.distanceMeters)}`}
              style={[styles.option, { borderColor: checked ? t.colors.primary : t.colors.border, backgroundColor: checked ? tint(t.colors.primary, 0.06) : t.colors.card, borderRadius: t.radius["2xl"] }]}
            >
              <View style={[styles.radio, { borderColor: checked ? t.colors.primary : t.colors.mutedForeground, backgroundColor: checked ? t.colors.primary : "transparent" }]}>
                {checked ? <Check size={12} color={t.colors.primaryForeground} /> : null}
              </View>
              <View style={styles.flex}>
                <Text variant="label">{h.name}</Text>
                <Text variant="caption" tone="muted">
                  {h.city} · {formatDistance(h.distanceMeters)}
                </Text>
              </View>
              {i === 0 && o.nearby.length > 1 ? (
                <View style={[styles.pill, { backgroundColor: tint(t.colors.primary) }]}>
                  <Text variant="caption" tone="primary">
                    Closest
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <InlineAlert tone="info">
        To keep neighbourhoods local, our team reviews requests from just outside a neighbourhood. We&apos;ll let you know once it&apos;s approved. Until then you can browse with limited access.
      </InlineAlert>
    </>
  );
}

export function RequestedStep({ o }: { o: Onboarding }) {
  const hood = o.nearby.find((h) => h.id === o.selectedHoodId)?.name ?? "the neighbourhood";
  return (
    <View style={styles.centre} accessibilityLiveRegion="polite">
      <Badge Icon={Hourglass} />
      <StepHeading
        centred
        title={`Request sent to ${hood}`}
        body="We'll send you a notification once our team has reviewed it. Until then you can browse with limited access: alerts, events, groups and For Sale & Free unlock when you're approved."
      />
      {o.problem ? <InlineAlert>{o.problem}</InlineAlert> : null}
    </View>
  );
}

export function OutsideStep({ o }: { o: Onboarding }) {
  const t = useTheme();
  const coverage = useCoverage();
  return (
    <>
      <View style={styles.centre}>
        <Badge Icon={MapPin} tone="warning" />
        <StepHeading centred title="We're not in your area yet" body="Your details are saved. We're opening new neighbourhoods as residents join. Here's where we're live today:" />
      </View>
      <View style={[styles.checklist, { borderColor: t.colors.border, borderRadius: t.radius["2xl"], backgroundColor: t.colors.card }]}>
        {coverage.map((c) => (
          <View key={`${c.state ?? ""}|${c.city}`}>
            <Text variant="label">{c.state && c.state !== c.city ? `${c.city}, ${c.state} State` : c.city}</Text>
            <Text variant="caption" tone="muted">
              {areaPreview(c.areas)}
            </Text>
          </View>
        ))}
      </View>
      <Text variant="caption" tone="muted" style={styles.centred}>
        Live in one of these? Your address may be slightly off. Try editing it, or use your current location at home.
      </Text>
      {o.problem ? <InlineAlert>{o.problem}</InlineAlert> : null}
    </>
  );
}

export function FailedStep({ o }: { o: Onboarding }) {
  return (
    <>
      <View style={styles.centre}>
        <Badge Icon={TriangleAlert} tone="destructive" />
        <StepHeading
          centred
          title="We couldn't check your location"
          body="Your details are saved. This was just the location check, usually a connection problem. Try again, or continue and verify later."
        />
      </View>
      {o.problem ? <InlineAlert>{o.problem}</InlineAlert> : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heading: { gap: 6 },
  title: { fontSize: 26, lineHeight: 32 },
  group: { gap: 12 },
  note: { flexDirection: "row", gap: 10, padding: 12, alignItems: "flex-start" },
  badge: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderWidth: 1.5, minHeight: MIN_TOUCH + 16 },
  choiceTitle: { fontSize: 16 },
  locate: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 14, borderWidth: 1.5 },
  locateIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  locateBody: { gap: 4 },
  locateActions: { flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 4, paddingTop: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: -4 },
  stateGroup: { gap: 6 },
  fieldError: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  link: { textDecorationLine: "underline" },
  addressRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderWidth: 1 },
  edit: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: MIN_TOUCH, paddingHorizontal: 4 },
  checking: { flexDirection: "row", alignItems: "center", gap: 10, padding: 16 },
  verdict: { flexDirection: "row", gap: 12, padding: 16, alignItems: "flex-start" },
  verdictNote: { marginTop: 6 },
  centre: { gap: 18, alignItems: "stretch" },
  centred: { textAlign: "center" },
  checklist: { borderWidth: 1, padding: 16, gap: 14 },
  checkItem: { flexDirection: "row", alignItems: "center", gap: 12 },
  checkDot: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  things: { gap: 10 },
  thing: { flexDirection: "row", gap: 12, padding: 14, borderWidth: 1, alignItems: "center" },
  thingIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderWidth: 1.5, minHeight: MIN_TOUCH + 16 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
});
