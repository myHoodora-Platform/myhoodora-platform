# Notifications and integrations

## Channels

| Channel | Web | Mobile | Admin | Provider |
|---|---|---|---|---|
| In-app list, live | ✅ | ✅ | Live queue updates | Our API |
| Push | ❌ | ✅ | Can send | Expo, then FCM and APNs |
| Email | Received by the person | Received by the person | Sent by replies and account actions | Resend |
| SMS, WhatsApp messages | ❌ | ❌ | ❌ | None |

## How a notification travels

```mermaid
flowchart LR
  E[Something happens] --> N[NotificationsService.notify]
  N --> R[("In-app row, kept 90 days")]
  N --> L[Live event]
  N --> P{Push allowed for this category?}
  P -- yes --> X[Expo] --> D[Phone]
  N --> M{Does this event include an email?}
  M -- yes, and allowed --> Z[Resend]
  D -->|tap| DL{Screen in the app's list?}
  DL -- yes --> S[That screen]
  DL -- no --> NL[Notification list]
```

Source: `apps/api/src/notifications/notifications.service.ts`, `apps/api/src/push/push.service.ts`, `apps/mobile/src/core/push`.

## What triggers a notification

| Trigger | Who gets it | Push | Email | Preference |
|---|---|---|---|---|
| Urgent safety alert | The Hood and its followers | ✅ always | ❌ | Push can't be turned off |
| Other safety alert | Same | ✅ | ❌ | Alerts |
| Comment, reply, like, reaction | Author, people in the thread, followers of the post | ✅ | ❌ | Comments |
| Message or message request | People in the chat who haven't muted it | ✅ | ❌ | Messages |
| RSVP, event reminder and follow-up | Host; people attending | Off by default | Reminders only, if switched on | Events |
| Group request, approval, new admin | Person or group admins | ✅ | ❌ | Groups |
| Streak reminder, 18:00 | People about to lose a streak of 3 or more | ✅ | ❌ | Streaks |
| Hood verified, request decided | The person | ✅ | Some staff decisions | Always |
| Warning, restriction, appeal result | The person | ✅ | Account actions | Always |
| Support reply | The person | ✅ | ✅ | Always |
| Broadcast | Everyone, Hoods, or up to 500 people | ✅ | ❌ | **Ignores preferences** |
| Feedback question | Chosen audience | ✅ if selected | ❌ | Always |
| **Ordinary post, new listing, new event** | **Nobody** | ❌ | ❌ | |

Emails sent outside this path: welcome with confirmation link, confirmation, business application updates, contact-form replies.

## Settings that do nothing

Verified by following every call in the API:

| Setting people can change | Reality |
|---|---|
| Email switches for urgent alerts, alerts, comments, messages, for sale and groups | **No email is ever sent** for these. Urgent alerts and messages are *on* by default |
| Push switch for "For sale" | No notification uses this category |
| Neighbourhood digest: daily, weekly, off | **No digest exists.** "Daily" is the default |

See H-3 in [technical-debt.md](./technical-debt.md).

## Push in detail

| Topic | Behaviour |
|---|---|
| Registration | Each launch, at `PUT /push/devices`. Up to 10 phones per person |
| Removal | Logout, sign-out everywhere, account deletion, or when Expo says the app was removed |
| Sending | Batches of 100, 10-second limit |
| Failure | Logged and dropped. **No retry** |
| Delivery proof | **None.** Expo's receipts are never requested, so "accepted" is the most that is known |
| Opens | **Not recorded** |
| While the app is open | Banner without sound |
| Languages, quiet hours | None. A broadcast at 3 a.m. would go out at 3 a.m. |

### Where a tap leads

The app opens only the screens listed in `apps/mobile/src/core/push/push-routes.ts`. `/invite`, `/saved`, `/feedback/<id>` and `/u/<id>` aren't listed, so those taps land on the notification list. Within that list, a row the app doesn't know opens the website. For `/feedback/<id>` the website has no such page either (H-2).

## Broadcasts

- Title up to 60 characters, message up to 1,000.
- Sent in batches of 1,000, with no duplicates after a restart.
- **Defect:** over 280 characters, no in-app row is saved although the screen says it was delivered. The push still goes out, and tapping it opens a list without the message. **Keep broadcasts to 280 characters until H-1 is fixed.**
- No scheduling, no chosen destination, no email, no segments.

## Email

| Topic | Detail |
|---|---|
| Templates | Four, in `apps/api/src/communications/templates`: welcome, confirm email, account action, general message |
| Record | `communications` keeps status: queued, sent, delivered, delayed, bounced, complained, failed |
| Delivery reports | Resend calls `POST /webhooks/resend`; the signature is checked |
| Marketing email | None. There is no unsubscribe flow, so don't use these templates for promotion |

## Live updates

One event stream, `GET /realtime/stream`, tells clients that something changed. It carries ids and no content, and clients then load the change through normal, permission-checked calls. The web reconnects by itself. Mobile closes it in the background.

## Third-party services

| Service | Purpose | Used by | If it fails |
|---|---|---|---|
| Firebase Authentication | Sign-in | All | No new sign-ins |
| MongoDB Atlas | Data | API | Full outage |
| Cloudinary | Photos, video, documents | API | Uploads and images fail |
| Resend | Email | API | Confirmation emails stop, so **new people can't post** |
| Expo push, FCM, APNs | Push | API, mobile | Push lost, in-app list still works |
| Upstash Redis | Live updates | API, optional | Falls back to MongoDB |
| geocode.maps.co | Address to map point | Web server, for both apps | Use device location or place the pin |
| OpenFreeMap | Map tiles | Web, mobile | Blank maps |
| ip-api.com | Rough location from network address | Web server, fallback only | Skipped |
| Google Identity Services | One Tap | Web | Button still works |
| Sentry | Crash reports | Mobile | Blind to crashes |
| Firebase Analytics | Screen views, with consent | Mobile, production | No usage data |
| Expo Application Services | Builds and OTA updates | Mobile | Can't release |
| Google Play, App Store | Distribution and version check | Mobile, API | |
| UptimeRobot | Keeps the API awake, reports outages | Operations | Cold starts may return |
| myHoodora AI | Sign in with a myHoodora account | API | Off by default |

The public list for members is in `apps/web/src/components/legal/providers.ts`. **Payments, rewards and airtime: no integration exists.**
