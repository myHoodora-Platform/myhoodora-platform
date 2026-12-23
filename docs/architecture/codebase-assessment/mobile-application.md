# Mobile application

Location: `apps/mobile`. One codebase builds the Android and iPhone apps. It was assessed separately from the web app; differences between the two are at the end.

## Technical profile

| Aspect | What is used |
|---|---|
| Framework | Expo SDK 57, React Native 0.86.3, React 19.2.3, React Compiler on |
| Language | TypeScript 6.0.3 (the rest of the repository uses 5.9) |
| Navigation | Expo Router: files in `src/app` are screens |
| Server data | TanStack Query 5 (`src/core/api/query-client.ts`) |
| Forms | React Native inputs with shared rules; Zod available |
| Lists, images, video | React Native lists, `expo-image`, `expo-video` |
| Maps | MapLibre with OpenFreeMap tiles, no API key |
| Errors | Sentry, with personal details scrubbed before sending (`src/core/monitoring`) |
| Analytics | Firebase Analytics, production only, after consent |
| App identity | `com.myhoodora.app`, version 1.0.1, phones only (no tablet layout), portrait |

Code is split into `src/core` (sign-in, API, push, updates), `src/features` (screens by domain) and `src/shared` (interface components, theme).

## Screens

There are three tabs (Home, For Sale, Menu) and 61 screen files in total.

| Area | Screens (`src/app`) | Code (`src/features`) |
|---|---|---|
| First run | `intro`, `(auth)/welcome`, `login`, `register`, `forgot-password` | `intro`, `auth` |
| Account gates | `confirm-age`, `accept-terms`, `onboarding`, `session-error`, `welcome-back` | `age`, `legal`, `onboarding` |
| Feed and posts | `news-feed`, `compose`, `p/[id]`, `p/[id]/edit`, `p/[id]/comments`, `saved` | `feed`, `compose`, `comments`, `polls` |
| Alerts | `alerts`, `alerts/map` | `alerts` |
| Marketplace | `for-sale`, `for-sale/[id]`, `for-sale/seller/[uid]`, `sell` | `listings` |
| Events and groups | `events`, `groups`, `g/[id]` and its edit, invite and manage pages | `events`, `groups` |
| Messages | `inbox`, `inbox/[id]`, `new`, `new-group`, `forward`, `info`, `add` | `chat` |
| People and profile | `u/[uid]`, `settings/profile` | `profile`, `account` |
| Invites and challenge | `invite`, `i/[code]` | `invites` |
| Settings | Notifications, privacy, email, neighbourhoods, moderation | `account`, `moderation` |
| Help and feedback | `help`, `inbox/support`, `feedback/[id]`, `web` | `help`, `support`, `feedback` |
| Testing only | `qa-feed` | Off in production |

## Journey from launch to feed

`src/core/auth/session-phase.ts` decides which screen a person belongs on, so no screen can be skipped.

```mermaid
stateDiagram-v2
  [*] --> Splash
  Splash --> Intro: first launch
  Splash --> Welcome: signed out
  Intro --> Welcome
  Welcome --> AgeCheck: signed in
  Splash --> AgeCheck: session restored
  AgeCheck --> Terms: 18 or over
  Terms --> Onboarding
  Onboarding --> Feed
  Splash --> Feed: everything already done
  Splash --> SessionError: profile could not load
  SessionError --> Feed: retry
```

If the profile can't load, for example with no signal, the person stays signed in and can try again.

## Features

| Feature | Status | Notes |
|---|---|---|
| Email, Google and Apple sign-in | ✅ | Apple is on iPhone only. Google on iPhone needs a client ID at build time: **Requires verification** for the released build |
| Onboarding and Hood verification | ✅ | Device location, address or home-pin map. Address search goes through the website |
| Feed | ✅ | Promoted posts, pinned posts, nearby posts, starters, challenge strip, greeting |
| Create, edit, save, follow, share posts | ✅ | Photos, polls, events, alerts |
| Comments, replies and likes | ✅ | Drafts kept |
| Alerts with map | ✅ | Can attach a place within 5 km |
| For Sale | 🟡 | A published listing can only change status or be deleted. No payments |
| Deals, business directory | ❌ | Don't exist |
| Chat | ✅ | Direct and group, requests, photos, pins, archive, mute, forward, edit |
| Groups, events, Hood Leads | ✅ | |
| Profile | ✅ | Shows the badge on the photo, and its name on your own profile |
| Followed Hoods and move requests | ✅ | |
| Search, blocking, reporting, appeals | ✅ | |
| Push notifications | ✅ | See below |
| Feedback prompts and store review | 🟡 | Work in the app. Tapping the **push** for one goes to the notification list, not the question (H-2) |
| Festive look | ✅ | Dated from the server, respects reduced motion, can be switched off |
| Digest setting | 🟡 setting only | No digest is sent (H-3) |
| Account closure | ✅ | Apple sign-in access isn't revoked on deletion (M-8) |

## Device capabilities

| Topic | How it works |
|---|---|
| **Session storage** | Keychain or Keystore through `expo-secure-store`. If a phone refuses, it falls back to ordinary app storage and reports it to Sentry (`src/core/firebase/secure-storage.ts`) |
| **Permissions** | Location while in use, camera, photos, notifications. Microphone, biometrics, calendar, overlay and advertising ID are explicitly blocked in `app.config.ts` |
| **Push** | Asked for in context, registered at `/push/devices`, removed on logout. One Android channel, "Neighbourhood updates" |
| **Push in the foreground** | Shows a banner with no sound |
| **Background** | Live updates close. Push is the only thing that reaches a closed app. There are no background tasks |
| **Offline** | Content loaded in this session stays visible, and the app says it is offline. Nothing is cached on disk and sends aren't queued |
| **Deep links** | `myhoodora.com` links under `/p/`, `/i/`, `/for-sale/`, `/g/` and `/profile/`, from version 1.0.1 |
| **Install referrer** | Android keeps an invite code through a Play Store install. iPhone has no equivalent, so people type the code or reopen the link |

### Links to plan around

- **A new campaign path won't open in the app.** The list of paths is part of the native build, so a link such as `/festive` opens the website until a store release adds it. Links under `/i/` work today.
- **Links without `www` open in the browser.** The bare domain redirects, and phones don't follow redirects for app-link checks. This was confirmed on 14 December 2026. Use `https://www.myhoodora.com/...` in campaign material.
- **Push taps only open known screens** (`src/core/push/push-routes.ts`). `/invite`, `/saved`, `/feedback/…` and `/u/…` aren't on the list and fall back to the notification list.

## Updates and compatibility

```mermaid
flowchart TD
  C{What changed?} -->|JavaScript, text, images, screens| O[OTA update: minutes to hours]
  C -->|New native module, permission, link path, icon| S[Store build: days, with review]
  O --> V[Reaches only phones on the same app version]
  S --> N[New version number]
```

- The app checks for updates at launch and again after 30 minutes away. It offers a restart, or applies the update at the next launch.
- `runtimeVersion` follows the app version. Phones on 1.0.0 and 1.0.1 therefore need **separate** OTA updates.
- Staff can set the latest and minimum store versions. People on an older version see an optional prompt, or a required one below the minimum.

**What a campaign can ship by OTA, with no store release:** new screens, animations and vibration (Reanimated, SVG and `expo-haptics` are already installed), new API calls, badges and new push routes.
**What would need a store release:** sounds through a new native audio module, new link paths, or any other native library.

## Building and releasing

`eas.json` defines four profiles: `development`, `preview`, `preview-simulator` and `production`. Production build numbers rise automatically. Android submissions go to the internal track as drafts, so a person promotes them. Steps are in `docs/mobile/play-store-release.md` and `docs/mobile/app-store-release.md`.

| | Android | iPhone |
|---|---|---|
| Push | FCM | APNs |
| Apple sign-in | No | Yes |
| In-app store review | Play | App Store |
| Invite code through install | Yes | No |
| Upcoming requirement | None recorded | Builds from April 2027 must use the iOS 27 SDK, per `docs/backlog-status.md` |

## Compatibility concerns

- Real-device testing is recorded for **one Android phone** (a Redmi). Budget phones common in Nigeria, such as Tecno, Infinix and itel, and older Android versions have no recorded test.
- `trackEvent` exists in `src/core/analytics/analytics.ts` and nothing calls it. Only screen views are measured.
- An uncommitted change turns on iOS scene support. It affects native code, so it needs a store build.

## Web and mobile compared

| Capability | Web | Mobile |
|---|---|---|
| Marketing pages, business application, admin | ✅ | ❌ |
| Push notifications | ❌ | ✅ |
| Apple sign-in | ❌ | iPhone only |
| Ads and promoted posts | ❌ | ✅ |
| Feedback prompts | ❌ | ✅ |
| Save, edit and follow posts; like comments | ❌ | ✅ |
| Create group chats, archive, mute | ❌ | ✅ |
| Followed Hoods, move requests | ❌ | ✅ |
| Seller's other listings | ❌ | ✅ |
| QR poster for invites | ✅ | ❌ |
| Change an unconfirmed email | ❌ | ✅ |
| Error reporting | ❌ | ✅ |
| Usage analytics | ❌ | Screen views, with consent |
