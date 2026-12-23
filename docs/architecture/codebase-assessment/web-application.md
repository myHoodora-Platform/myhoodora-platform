# Web application

Location: `apps/web`. It holds three things in one deployment: the public marketing site, the signed-in resident app, and the staff panel ([admin-panel.md](./admin-panel.md)).

## Technical profile

| Aspect | What is used |
|---|---|
| Framework | Next.js 16.4.6 with the App Router, React 19 |
| Language | TypeScript 5.9.2 |
| Styling | Tailwind CSS 4, colours from `packages/design-tokens`, light and dark themes |
| Components | `packages/ui` (built on Radix), shared pieces in `src/components/shared` |
| Forms | React Hook Form with Zod on sign-in, post, listing, group, business and contact forms; plain React state in settings and admin screens |
| State | React context: `src/context/AuthContext.tsx` (person and session) and `src/features/feed/feed-context.tsx` (feed). **No data-fetching library** such as TanStack Query |
| API access | `src/lib/api/client.ts` and one file per domain in `src/lib/api` |
| Live updates | `src/lib/realtime/realtime-provider.tsx` |
| Motion, maps | Framer Motion, MapLibre (loaded only where needed) |
| Sample data | `NEXT_PUBLIC_USE_MOCKS=true` runs the app without a backend. For development only |

## Structure and routing

| Folder | Purpose |
|---|---|
| `src/app` | Pages: 105 page files, including 42 under `/admin` |
| `src/app/(app)` | Signed-in resident pages, wrapped in the app shell |
| `src/app/(auth)` | Sign-in, registration and account gates |
| `src/app/api` | Server routes: session cookie, address lookup, approximate location |
| `src/features` | Screens by domain |
| `src/lib` | API clients, sign-in, routes, live updates, search-engine helpers |
| `src/proxy.ts` | The gate in front of every page |

**Protected by default.** `src/proxy.ts` treats any page not listed as public in `src/lib/routes.ts` as private. A new page therefore can't be published by accident. This matters for campaigns: **a public landing page must be added to that list.** Non-staff who open `/admin` see a "not found" page.

**Layout.** On a large screen the app shows a left sidebar, the content and a right rail. On a phone-width screen it uses a bottom tab bar. The main menu is Home, For Sale & Free, Alerts, Events and Groups (`src/components/layout/app-shell/navigation.ts`).

## Main journeys

```mermaid
flowchart LR
  L[Landing or invite link] --> R[Register or log in] --> AGE[Confirm 18+] --> T[Agree to terms] --> O[Onboarding: name and location]
  O --> P{In a Hood?}
  P -- yes --> F[News feed and first-run tour]
  P -- near one --> Q[Ask to join, staff decide]
  P -- no --> N[Not available here yet]
  F --> PO[Post, comment, message, sell, invite]
```

Register, age check and terms each have their own page under `src/app/(auth)`. Onboarding (`src/app/onboarding/page.tsx`, `src/features/onboarding/steps.tsx`) saves a draft, so a refresh doesn't lose progress.

## Features

Statuses: ✅ works end to end in code · 🟡 partial · ❌ missing.

### Public

| Feature | Status | Source | Notes |
|---|---|---|---|
| Landing page | ✅ | `src/app/page.tsx`, `src/components/marketing/landing.tsx` | Doesn't carry the festive look |
| About, How it works, Safety, Press, Careers, Contact, AI | ✅ | `src/app/<page>` | Forms are delivered to the staff inbox or a sign-up list |
| For business | ✅ | `src/app/business` | Application and claim flow |
| Legal pages with earlier versions | ✅ | `src/app/privacy`, `src/app/terms`, `src/app/guidelines`, `src/app/child-safety` | |
| Shared post preview | ✅ | `src/features/shared-post`, `src/app/shared/p/[id]` | Full post for "Anyone", teaser for the rest |
| Invite landing, poster, badge share page | ✅ | `src/app/i/[code]`, `src/features/invites` | Has preview images for WhatsApp |
| Coming soon pages | 🟡 placeholder | `src/components/coming-soon.tsx` | Includes "Marketplace" and "Developer API" |

### Account

| Feature | Status | Source | Notes |
|---|---|---|---|
| Email and password, Google | ✅ | `src/app/(auth)`, `src/lib/firebase/auth.ts` | Google button and One Tap |
| Apple sign-in | ❌ switched off | `src/components/shared/social-auth-buttons.tsx` | Someone who joined with Apple on an iPhone can't sign in on the web |
| Email confirmation, password reset | ✅ | `src/app/(auth)/verify-email`, `reset-password` | |
| Onboarding and Hood verification | ✅ | `src/app/onboarding` | Device location, address search or map pin |
| Profile | ✅ | `src/features/profile/profile-page.tsx` | Photo, bio, Hood, verified mark. The Builder badge shows on the avatar; there is no achievements section |
| Settings | ✅ | `src/features/settings` | Profile, account, neighbourhood, notifications, privacy, moderation |
| Followed Hoods and moving Hood | ❌ | | Mobile only |
| Close, pause or restore account | ✅ | `src/features/settings/account-settings.tsx` | |

### Community

| Feature | Status | Source | Notes |
|---|---|---|---|
| News feed | ✅ | `src/features/feed` | Reads `/posts/neighborhood/:id`, with live updates and posts from nearby Hoods when quiet |
| Create a post | ✅ | `src/features/feed/components/post-composer.tsx` | Categories, photos, poll, event, alert, audience |
| Edit, save or follow a post | ❌ | | API and mobile have them |
| Reactions, polls, RSVP | ✅ | `src/features/feed/components`, `src/features/events` | |
| Comments and replies | 🟡 | `src/features/post` | No liking of comments |
| Safety alerts | ✅ | `src/features/alerts` | List, map, resolve, urgent banner |
| Groups | ✅ | `src/features/groups` | Create, join, manage, invite, group posts |
| Messages | 🟡 | `src/features/chat` | Replies, reactions, edit, forward, pin, requests. Can't **create or manage** group chats, archive or mute |
| Search | ✅ | `src/features/search` | Posts, listings, people and groups |
| Hood Leads voting | ✅ | `src/features/leads` | |
| Invite neighbours and challenge progress | ✅ | `src/features/invites` | |

### Commerce

| Feature | Status | Source | Notes |
|---|---|---|---|
| For Sale & Free | 🟡 | `src/features/for-sale` | Create, browse, message the seller, mark sold, delete. **No editing** of a published listing, no payments |
| Deals | ❌ | | No deals or coupons exist anywhere |
| Local business discovery | ❌ | `src/features/business` is apply and claim only | Residents can't browse or search verified businesses |
| Ads in the feed | ❌ | | Mobile only |

### Platform

| Feature | Status | Source |
|---|---|---|
| Notification list and bell | ✅ in-app only, no browser push | `src/features/notifications` |
| Festive look: lights, sparkles, fireworks, greeting | ✅ signed-in app only | `src/features/season` |
| "Open in the app" prompts | ✅ | `src/features/app-prompts` |
| First-run tour | ✅ | `src/features/tour` |
| Feedback prompts sent by admins | ❌ | Mobile only |
| Give feedback, support conversations | ✅ | `src/features/settings/feedback-dialog.tsx`, `src/features/support` |
| Product analytics and error tracking | ❌ | |

## Loading, empty and error states

Shared components in `src/components/shared/states.tsx` and `connection-states.tsx` cover loading, empty, failed and offline cases, and are used across the feature screens. Skeletons stand in for content while it loads. `src/app/not-found.tsx` handles missing pages.

**Gap:** there is no `error.tsx` or `global-error.tsx` anywhere in `src/app`. If a page crashes while rendering, the person gets Next.js's default error screen, and nobody at myHoodora is told.

## Accessibility and responsiveness

The project runs automated accessibility checks (axe) on its main public pages in CI, and has a skip link, reduced-motion support and dark-theme checks. A full screen-reader review hasn't been done, and `docs/backlog-status.md` records no Safari or Firefox testing.

## Incomplete or unconnected

| Item | Evidence |
|---|---|
| Digest frequency can be chosen, but no digest is ever sent | `src/features/settings/notification-settings.tsx` (H-3) |
| A feedback notification opens a page that doesn't exist | The API links to `/feedback/<id>`; there is no such page in `src/app` (H-2) |
| `PATCH /posts/:id/like` is an older route still called beside reactions | `src/lib/api/posts.ts:158` |
| Direct video upload is written but switched off | `src/lib/api/media.ts` |
