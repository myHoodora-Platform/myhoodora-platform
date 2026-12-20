# Backend API

Location: `apps/api`. A NestJS 10 application on Express with Mongoose 9.7. It serves both apps and the admin panel, and also runs the scheduled work.

## Structure

Each business domain is a folder under `apps/api/src` with its controller (routes), service (rules), schema (data) and request types. Pure rules often sit in a `domain` folder with unit tests.

| Group | Modules |
|---|---|
| People and places | `users`, `auth`, `verification`, `hoods`, `hood-requests` |
| Community | `posts`, `public-posts`, `comments`, `groups`, `chat`, `search` |
| Commerce | `listings`, `businesses`, `ads` |
| Safety | `moderation`, `mod-console`, `audit` |
| Growth | `engagement`, `invites`, `seasons`, `hood-content`, `prompts`, `funnel`, `dashboards` |
| Messaging | `notifications`, `push`, `communications`, `inbound`, `realtime` |
| Platform | `admin`, `platform`, `storage`, `jobs`, `insights`, `lookups`, `telemetry`, `oauth`, `database`, `config`, `shared` |

## Conventions

| Topic | Behaviour | Source |
|---|---|---|
| Address | `/api/v1/…`. The same routes also answer without a version, for older clients | `main.ts` |
| Validation | Unknown fields are refused with a 400; types are converted | `main.ts` |
| Success | Plain JSON with no wrapper. Admin lists return `{ items, page, pageSize, total }` | |
| Errors | `{ statusCode, message }`. Unknown errors give a general message | `shared/` filter |
| Sign-in | Private unless marked `@Public()` | `shared/auth` |
| Permission | `@Can("capability")` on the route, plus checks in services | `shared/authz` |
| Safe retries | `clientId` on posts and comments, unique keys on notifications and jobs | |
| Documentation | Swagger at `/api/docs`, off in production | |

### What runs before a request reaches its code

1. **Flood limit**: 1,000 requests per 10 seconds per address.
2. **Sign-in**: Firebase token checked. A bad token gives 401; Google being unreachable gives 503.
3. **Personal limit**: 10 a second, 60 a minute, 500 an hour per person. Some routes are stricter.
4. **Account**: loads the person, refuses suspended or closed accounts, and attaches their Hood.
5. **Capability**: checks the permission named on the route.

## Scheduled and background work

All of it runs inside the API process. There is no separate worker or external scheduler.

| Work | How often | Source | If the API restarts |
|---|---|---|---|
| Job queue: alert delivery, scheduled Hood posts, prompt pushes, account removal, welcome message | Every 15 s, up to 5 attempts | `jobs/jobs.service.ts` | Continues; jobs are stored |
| Scheduled Hood content and daily prompt | 5 min | `hood-content/hood-content.service.ts` | Catches up |
| Event reminders | 5 min | `posts/event-reminders.service.ts` | Catches up |
| Streak reminders, 18:00 to 21:00 Lagos | 5 min | `engagement/streak-reminders.service.ts` | Catches up within the window |
| Streak and badge refresh, one person at a time | 6 h | `engagement/engagement.service.ts` | Waits for the next turn |
| Account deletion check | 1 h | `users/account-deletion.service.ts` | Continues |
| Unused file clean-up | 1 h | `storage/storage.module.ts` | Continues |
| App store version check | 6 h | `platform/app-version-watcher.service.ts` | Continues |
| Broadcast delivery | On send | `admin/broadcasts.service.ts` | Resumes at start-up |
| **Push delivery** | On send, in memory | `push/push.service.ts` | **Lost** |

## Third-party calls made by the API

Firebase Admin, Cloudinary, Resend, Expo push, the two app stores (version check) and, when switched on, myHoodora AI. See [notifications-integrations.md](./notifications-integrations.md).

## Findings

### Endpoints with no caller in web, admin or mobile

| Endpoint | Assessment |
|---|---|
| `POST /neighborhoods`, `DELETE /neighborhoods/:id` | Older duplicates of `/admin/hoods`. Remove after checking for outside use |
| `GET /admin/hoods/:id/members`, `/posts`, `/reports` | Built; the panel uses filtered lists |
| `GET /admin/neighbours/:uid/posts`, `/reports` | Same |
| `GET /admin/funnel` | Daily funnel figures no screen shows. The challenge dashboard shows totals only |
| `GET /notifications/unread-count` | Both apps count from the list, which holds at most 100 |
| `GET /business-pages/mine` | No screen lets an owner see their page |
| `GET /version` | Information only, reasonable to keep |

The search covered static and built-up addresses in both codebases. Server logs are the final proof before removing any of them.

### Duplicate or overlapping functions

- `PATCH /posts/:id/like` (older) and `PUT /posts/:id/reaction`.
- `GET /posts/neighborhood/:id` (web, and some mobile lists) and `GET /feed/hood/:id` (the mobile feed, with ads). Two feed paths must be kept in step.
- Hood management under both `/neighborhoods` and `/admin/hoods`.

### Incomplete integrations

| Item | State |
|---|---|
| SMS | Interface only, no provider |
| Direct uploads | Built, off |
| myHoodora AI sign-in | Built, off by default. Production state **Requires verification** |
| Digest | A saved preference with no sender |
| Hood content follow-ups (`hood-content/domain/engagement.ts`) | Uncommitted rules, not connected |

## Endpoint inventory

295 endpoints, generated from the controllers at commit `02364a2`.

**How to read it**

- Paths are relative to `/api/v1`, except `/.well-known/…`, which sits at the root.
- **Access.** "Signed in" means a valid session on an active account. `capability` is the permission named on the route. Many member routes check more inside the service: reading needs a verified neighbour, and posting or messaging also needs a confirmed email.
- **Request** lists body fields, then query fields. `?` marks optional. Path values are visible in the route.
- **Response** names in `code style` are described in the table below. "No body" means success with an empty answer.
- **Collections** are the main ones involved, not every one touched.
- **Used by** is the app whose code calls it.

### Shared response shapes

| Shape | Fields |
|---|---|
| `AdAdminView` | _id, effectiveStatus, startsAt, endsAt, createdAt?, updatedAt?, stats?, seller?, status, title, advertiserName, advertiserLogoUrl?, official, pinned, +19 more |
| `AdminReport` | id, target, reasons, reporterCount, firstReportedAt, lastReportedAt, severity, status, assignee?, resolution?, reopenedAt?, route |
| `AdminSeason` | _id, startsAt, endsAt, countdownTo, live, updatedAt?, accent, label, updatedBy?, key, enabled, effect, intensity, mascot, +4 more |
| `CommentView` | _id, postId, authorUid, author, content, createdAt, likes, parentId?, replyToUid?, likeCount, replyCount, liked, deleted? |
| `ConversationView` | _id, participantUids, participants, context?, lastMessage?, unreadCount, readBy, updatedAt, archived, mutedUntil?, pinned, pins?, kind, title?, +3 more |
| `EngagementAdminView` | settings, counts |
| `EngagementView` | streak, challenge, badge |
| `GroupView` | _id, name, description, privacy, category, boundary, coverPhoto?, memberCount, neighborhoodId, createdBy, official, membership, isAdmin, createdAt |
| `HoodSummary` | _id, name, city, country |
| `InboxThreadView` | id, source, topic, subject, from, status, priority, assignee?, messages, createdAt, updatedAt |
| `ListingView` | _id, sellerUid, seller, neighborhoodId, title, description, priceNaira, negotiable, category, condition, photos, photoAspects, status, createdAt |
| `MeResponse` | uid, email, emailVerified, displayName?, photoURL?, bio?, neighborhoodId?, isOnboarded, ageConfirmed, role, verificationStatus, accountStatus, restrictedUntil?, location?, +5 more |
| `MediaAssetView` | id, url, resourceType, format?, bytes, width?, height?, durationSeconds? |
| `MessageView` | _id, conversationId, senderUid, body, photos?, replyTo?, reactions?, editedAt?, deleted?, forwarded?, forwardedManyTimes?, system?, createdAt |
| `Page` | items, page, pageSize, total |
| `PollResults` | postId, counts, total, myVote, closed |
| `PostView` | _id, authorUid, author, neighborhoodId, type, content, message, category, alertCategory?, urgent, eventDate?, eventLocation?, thankedName?, priceNaira?, +26 more |
| `RsvpSummary` | ended, postId, goingCount, interestedCount, myStatus |

### Platform, configuration and telemetry

Source: `app.controller.ts`, `funnel/funnel.module.ts`, `lookups/lookup-outcomes.module.ts`, `platform/platform.controller.ts`, `telemetry/telemetry.module.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/app-config` | App settings set by admins | Public | none | AppConfig { analytics, links, updates, season, appPrompts } | platform_settings, seasons | Web, Mobile |
| GET | `/health` | Health check | Public | none | HealthCheckResult { status, info?, error?, details } | none | Uptime monitor, host |
| POST | `/internal/lookup-outcomes` | count | Shared key | outcome, city, area | no body | lookup_outcome_counts | Web (server) |
| POST | `/public/funnel` | Count one funnel step (no personal data) | Public | event | no body | funnel_counts | Web |
| POST | `/telemetry/kindness` | Count a kindness reminder (anonymous daily counter) | Signed in | outcome? | no body | telemetry_daily | Web |
| GET | `/version` | API versions | Public | none | { current, supported, deprecated } | none | **None found** |

### Authentication, sessions and email confirmation

Source: `auth/auth.controller.ts`, `communications/resend-webhook.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/auth/email-verification/confirm` | Confirm an email-verification token | Public | token | no body | email_verifications, users | Web |
| POST | `/auth/email-verification/resend` | Send a new verification email (rate-limited) | Signed in | none | no body | email_verifications, users | Web, Mobile |
| POST | `/auth/logout-everywhere` | Sign out everywhere: revokes all of the user's Firebase refresh tokens and session cookies | Signed in · suspended allowed | none | no body | users | Web, Mobile |
| POST | `/auth/session` | Exchange your ID token for a web session cookie (called by the web server) | Signed in · suspended allowed | none | WebSession { sessionCookie, expiresIn } | users | Web |
| GET | `/auth/session` | Is this session cookie still live, i.e. not revoked? (called by the web server) | Session cookie · suspended allowed | none | no body | users | Web (server) |
| GET | `/auth/session/staff` | Is this session cookie's owner staff? (called by the web server) | Session cookie · `admin.access` | none | no body | users | Web (server) |
| POST | `/webhooks/resend` | handle | Signed webhook | none | { ok, result } | communications | Resend |

### Users, profile, preferences and account

Source: `users/users.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/users/:uid/public` | A neighbour's public profile (your Hood only; never an address) | Signed in | none | PublicProfile { uid, displayName, photoURL?, neighborhoodName?, neighbourSince?, bio?, verified, kind?, badge? } | users | Web, Mobile |
| GET | `/users/me` | Get (or create on first sign-in) the current user | Signed in · suspended allowed | none | `MeResponse` | users | Web, Mobile |
| PATCH | `/users/me` | Update display name, bio or photo (Hood changes go through verification) | Signed in | displayName?, bio?, photoURL? | `MeResponse` | users | Web, Mobile |
| POST | `/users/me/age` | The age check: the year of birth (the full date only when the year can't settle it), once, before onboarding | Signed in | birthDate | { adult, profile } or { adult } | users | Web, Mobile |
| GET | `/users/me/blocks` | People you've blocked (uids) | Signed in | none | array of string | users | Web, Mobile |
| POST | `/users/me/blocks` | Block a neighbour (hides them both ways) | Signed in | uid | no body | users | Web, Mobile |
| DELETE | `/users/me/blocks/:uid` | Unblock | Signed in | none | no body | users | Web, Mobile |
| POST | `/users/me/deactivate` | Close your account: mode 'deactivate' (until you reactivate) or 'delete' (deleted for good in 7 days unless you cancel) | Signed in · suspended allowed | reason, mode?, details? | no body | users | Web, Mobile |
| POST | `/users/me/email` | Change your email while it's still unconfirmed | Signed in | email | `MeResponse` | users | Mobile |
| POST | `/users/me/hood-request` | Ask to join a nearby Hood (staff approve) | Signed in | hoodId | `MeResponse` | users, hood_requests, neighborhoods | Web, Mobile |
| DELETE | `/users/me/hood-request` | Withdraw your pending request to join a Hood | Signed in | none | `MeResponse` | users, hood_requests, neighborhoods | Web |
| POST | `/users/me/legal` | Agree to the current Terms of Use and Privacy Policy (body: the versions read) → Me | Signed in | terms, privacy, via? | `MeResponse` | users | Web, Mobile |
| PATCH | `/users/me/onboarding` | Finish onboarding (name, rough location) | Signed in | displayName?, location? | `MeResponse` | users | Web, Mobile |
| GET | `/users/me/preferences` | Your notification, digest and privacy preferences | Signed in | none | Preferences { notifications, digest, privacy } | users | Web, Mobile |
| PATCH | `/users/me/preferences` | Update notification, digest and privacy preferences | Signed in | notifications?, digest?, privacy? | Preferences { notifications, digest, privacy } | users | Web, Mobile |
| POST | `/users/me/reactivate` | Come back: reopen a deactivated account, or cancel a scheduled deletion → Me | Signed in · suspended allowed | none | `MeResponse` | users | Web, Mobile |
| POST | `/users/me/verify-location` | Match the caller's coordinates to a Hood | Signed in | lat, lng, address?, neighborhoodId?, source? | { verificationStatus, reason, nearbyHoods, neighborhoodId?, distanceMeters? } or { verificationStatus, neighborhoodId, distanceMeters, reason?, nearbyHoods? } | users | Web, Mobile |
| POST | `/users/me/verify-location/preview` | Which Hood a point would join, without verifying | Signed in | lat, lng | LocationPreview { hood, distanceMeters?, nearbyHoods, cannotJoin? } | users | Web, Mobile |
| GET | `/users/search` | Find neighbours in your Hood by name (for group invites) | Signed in | query: q? | array of PublicProfile { uid, displayName, photoURL?, neighborhoodName?, neighbourSince?, bio?, verified, kind?, badge? } | users | Web, Mobile |

### Hoods and Hood requests

Source: `hood-content/hood-content.controller.ts`, `hood-requests/hood-requests.controller.ts`, `hoods/hoods.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/hood-content/starters` | Conversation starters for the composer, filled in for your Hood ([] before you join one) | Signed in | none | array of { code, category, text } | hood_content_items | Web, Mobile |
| GET | `/neighborhoods` | List open neighbourhoods (centre and radius only for your own Hood, or for staff) | Signed in | none | array of { _id, name, description?, city, state?, country, location?, radiusMeters, status, reviewDemo?, isActive?, createdAt?, updatedAt? } or `HoodSummary` | neighborhoods | Mobile |
| POST | `/neighborhoods` | Create a neighbourhood (admins) | Signed in · `hoods.manage` | name, city, state, country?, description?, center, radiusMeters | { _id, name, description?, city, state?, country, location?, radiusMeters, status, reviewDemo?, isActive?, createdAt?, updatedAt? } | neighborhoods | **None found** |
| GET | `/neighborhoods/:id` | One Hood (centre and radius only for your own Hood, or for staff) | Signed in | none | { _id, name, description?, city, state?, country, location?, radiusMeters, status, reviewDemo?, isActive?, createdAt?, updatedAt? } or `HoodSummary` | neighborhoods | Web, Mobile |
| DELETE | `/neighborhoods/:id` | Archive a neighbourhood (admins) | Signed in · `hoods.manage` | none | no body | neighborhoods | **None found** |
| GET | `/neighborhoods/coverage` | Where we're live: open Hoods by state and city (demo Hoods left out) | Public | none | Coverage { total, states } | neighborhoods | Web, Mobile |
| GET | `/neighborhoods/nearby` | Open neighbourhoods near a point (centre and radius only for your own Hood, or for staff) | Signed in | query: lng, lat, maxDistance? | array of { _id, name, description?, city, state?, country, location?, radiusMeters, status, reviewDemo?, isActive?, createdAt?, updatedAt? } or `HoodSummary` | neighborhoods | Mobile |
| POST | `/users/me/hood-requests` | Ask to follow another neighbourhood, or to move home | Signed in | kind, hoodId?, reason, address?, lat?, lng? | HoodRequestView { id, kind, status, hood, reason, decisionNote?, threadId?, createdAt, decidedAt? } | users, hood_requests, neighborhoods | Mobile |
| DELETE | `/users/me/hood-requests/:id` | Withdraw a pending request | Signed in | none | no body | users, hood_requests, neighborhoods | Mobile |
| GET | `/users/me/hoods` | Your home and secondary neighbourhoods, and your requests | Signed in | none | MyHoods { home, secondary, requests, maxSecondary } | users, hood_requests, neighborhoods | Mobile |
| DELETE | `/users/me/secondary-hoods/:hoodId` | Stop following a secondary neighbourhood | Signed in | none | no body | users, hood_requests, neighborhoods | Mobile |

### Feed, posts, polls, events and alerts

Source: `posts/posts.controller.ts`, `public-posts/public-posts.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/posts` | Create a post in the caller's own Hood | Signed in · `content.create` | neighborhoodId?, clientId?, content?, message?, type?, category?, alertCategory?, urgent?, eventDate?, eventLocation?, thankedName?, priceNaira?, poll?, visibility?, +2 more | `PostView` | posts, reactions, users | Web, Mobile |
| GET | `/posts/:id` | One post (404 outside your Hood, removed or from someone you blocked) | Signed in | none | `PostView` | posts, reactions, users | Web, Mobile |
| DELETE | `/posts/:id` | Delete your post | Signed in | none | no body | posts, reactions, users | Web, Mobile |
| PATCH | `/posts/:id` | Edit your post's text (shown as edited) → post | Signed in · `content.create` | message?, visibility? | `PostView` | posts, reactions, users | Mobile |
| PATCH | `/posts/:id/alert` | Mark your alert resolved (or reopen it) → { resolvedAt } | Signed in | resolved | { resolvedAt } | posts, reactions, users | Web, Mobile |
| PUT | `/posts/:id/follow` | Turn this post's notifications on (follow) or off (mute) → { following } | Signed in | on | { following } | post_follows | Mobile |
| PATCH | `/posts/:id/like` | Toggle a 'like' (legacy alias of PUT /reaction) | Signed in · `content.react` | none | `PostView` | posts, reactions, users | Web |
| GET | `/posts/:id/poll` | Poll results (anonymous counts + your vote) | Signed in | none | `PollResults` | posts, poll_votes | Web |
| PUT | `/posts/:id/poll/vote` | Vote or change your vote while the poll is open (410 once closed) | Signed in · `content.react` | optionId | `PollResults` | posts, poll_votes | Web, Mobile |
| DELETE | `/posts/:id/poll/vote` | Remove your vote while the poll is open | Signed in · `content.react` | none | `PollResults` | posts, poll_votes | Web, Mobile |
| PUT | `/posts/:id/reaction` | Set your reaction (one per post; replaces the previous one) → post | Signed in · `content.react` | type | `PostView` | posts, reactions | Web, Mobile |
| DELETE | `/posts/:id/reaction` | Remove your reaction → post | Signed in · `content.react` | none | `PostView` | posts, reactions | Web, Mobile |
| GET | `/posts/:id/rsvp` | Event RSVP counts + your status | Signed in | none | `RsvpSummary` | posts, rsvps | Web |
| PUT | `/posts/:id/rsvp` | RSVP going / interested (host is notified on 'going') | Signed in | status | `RsvpSummary` | posts, rsvps | Web, Mobile |
| DELETE | `/posts/:id/rsvp` | Cancel your RSVP | Signed in | none | `RsvpSummary` | posts, rsvps | Web, Mobile |
| PUT | `/posts/:id/save` | Save a post for later → { saved } | Signed in | none | { saved } | saved_posts | Mobile |
| DELETE | `/posts/:id/save` | Unsave → { saved } | Signed in | none | { saved } | saved_posts | Mobile |
| POST | `/posts/:id/share` | Count a share (once per neighbour) → { shareCount } | Signed in | none | { shareCount } | post_shares, posts | Mobile |
| GET | `/posts/neighborhood/:id` | Feed for the caller's Hood (?limit&before\|skip&category&since) | Signed in | query: category?, q?, since? | array of `PostView` | posts, reactions, users | Web, Mobile |
| GET | `/posts/saved` | Posts you saved, newest saved first (?limit&before=savedAt) | Signed in | query: limit?, before? | array of { _id, authorUid, author, neighborhoodId, type, content, message, category, alertCategory?, urgent, eventDate?, eventLocation?, thankedName?, priceNaira?, +27 more } | saved_posts | Mobile |
| GET | `/public/posts/:id` | A shared post as someone not signed in sees it: full (Anyone) or a teaser; 404 unknown, 410 gone | Public | none | PublicPostPreview { _id, mode, hood, category, alertCategory?, createdAt, reactionTotal, commentCount, author, message?, mediaUrls?, mediaAspects?, poll?, pollResults?, +4 more } | posts, reactions, users | Web |

### Comments

Source: `comments/comments.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| DELETE | `/comments/:id` | Delete a comment (author or staff) | Signed in | none | no body | comments, posts | Web, Mobile |
| PUT | `/comments/:id/like` | Like a comment → { likeCount, liked } | Signed in · `content.react` | none | { likeCount, liked } | comment_likes, comments | Mobile |
| DELETE | `/comments/:id/like` | Take your like back → { likeCount, liked } | Signed in · `content.react` | none | { likeCount, liked } | comment_likes, comments | Mobile |
| GET | `/posts/:id/comments` | Comments on a post: the newest page, oldest first (blocked people hidden) | Signed in | query: thread?, sort?, offset? | array of `CommentView` | comments, posts | Web, Mobile |
| POST | `/posts/:id/comments` | Comment on a post (verified neighbours); notifies the author | Signed in · `content.create` | content, parentId?, clientId? | `CommentView` | comments, posts | Web, Mobile |

### Marketplace (For Sale & Free)

Source: `listings/listings.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/listings` | Listings in your Hood, newest first (sold items hidden except your own) | Signed in | query: neighborhoodId?, category?, free?, seller?, q?, limit? | array of `ListingView` | listings | Web, Mobile |
| POST | `/listings` | List an item (verified neighbours; 10 a day) | Signed in · `content.create` | neighborhoodId?, title, description?, priceNaira, negotiable?, category, condition, photos | `ListingView` | listings | Web, Mobile |
| GET | `/listings/:id` | One listing | Signed in | none | `ListingView` | listings | Web, Mobile |
| PATCH | `/listings/:id` | Mark available / pending / sold (seller only) | Signed in | status | `ListingView` | listings | Web, Mobile |
| DELETE | `/listings/:id` | Delete your listing | Signed in | none | no body | listings | Web, Mobile |

### Groups

Source: `groups/groups.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/groups` | Groups you can find: your Hood, nearby/city boundaries, and ones you belong to. Official first, then by size | Signed in | query: neighborhoodId? | array of `GroupView` | groups, group_members | Web, Mobile |
| POST | `/groups` | Create a group; you become its first admin (verified neighbours, 3 a day) | Signed in · `content.create` | name, description, category, privacy, boundary, coverPhoto?, neighborhoodId? | `GroupView` | groups, group_members | Web, Mobile |
| GET | `/groups/:id` | One group (viewer-relative membership / isAdmin). `?invite=` lets invitees from elsewhere see it | Signed in | query: invite? | `GroupView` | groups, group_members | Web, Mobile |
| PATCH | `/groups/:id` | Edit (group admins). Private → open approves every pending request | Signed in | name?, description?, category?, privacy?, boundary?, coverPhoto? | `GroupView` | groups, group_members | Web, Mobile |
| DELETE | `/groups/:id` | Delete (group admins) — only while no one else has posted | Signed in | none | no body | groups, group_members | Web, Mobile |
| POST | `/groups/:id/invite-link` | Shareable invite link → { url }. Private groups: admins only. `reset: true` revokes old links | Signed in | reset? | { url } | group_members, group_requests, groups | Web, Mobile |
| POST | `/groups/:id/invites` | Invite neighbours (in-app notification each) | Signed in | uids | no body | group_members, group_requests, groups | Web, Mobile |
| POST | `/groups/:id/join` | Join an open group (or with an invite); request to join a private one → { membership } | Signed in · `content.react` | inviteToken? | { membership } | group_members, group_requests, groups | Web, Mobile |
| GET | `/groups/:id/members` | Members, admins first (private groups: members only) | Signed in | none | array of { photoURL?, displayName, uid, role, joinedAt } | group_members, group_requests, groups | Web, Mobile |
| DELETE | `/groups/:id/members/:uid` | Remove a member (group admins); they're told the reason | Signed in | reason? | no body | group_members, group_requests, groups | Web, Mobile |
| PATCH | `/groups/:id/members/:uid` | Make admin / member (group admins) | Signed in | role | no body | group_members, group_requests, groups | Web, Mobile |
| DELETE | `/groups/:id/membership` | Leave, or cancel your request | Signed in | none | no body | group_members, group_requests, groups | Web, Mobile |
| GET | `/groups/:id/posts` | Group posts, newest first (private: members only) | Signed in | none | array of { _id, groupId, authorUid, author, content, createdAt } | group_posts | Web, Mobile |
| POST | `/groups/:id/posts` | Post in a group (members) | Signed in · `content.create` | content | { _id, groupId, authorUid, author, content, createdAt } | group_posts | Web, Mobile |
| DELETE | `/groups/:id/posts/:postId` | Delete a group post (author or a group admin) | Signed in | none | no body | group_posts | Web, Mobile |
| GET | `/groups/:id/requests` | Pending join requests (group admins) | Signed in | none | array of { photoURL?, displayName, uid, requestedAt } | group_members, group_requests, groups | Web, Mobile |
| POST | `/groups/:id/requests/:uid/approve` | Approve a request (group admins); they're notified | Signed in | none | no body | group_members, group_requests, groups | Web, Mobile |
| POST | `/groups/:id/requests/:uid/decline` | Decline a request (group admins); not notified | Signed in | none | no body | group_members, group_requests, groups | Web |

### Chat

Source: `chat/chat.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/conversations` | Your conversations, newest activity first (viewer-relative unreadCount). `archived=true`: only the ones you archived; `requests=true`: only message requests | Signed in | query: archived?, requests? | array of `ConversationView` | conversations, messages | Web, Mobile |
| POST | `/conversations` | Start (or reuse) a conversation with a neighbour, optionally about a listing. Idempotent | Signed in · `messages.send` | recipientUid, context? | `ConversationView` | conversations, messages | Web, Mobile |
| GET | `/conversations/:id` | One conversation (participants only) | Signed in | none | `ConversationView` | conversations, messages | Web, Mobile |
| DELETE | `/conversations/:id` | Delete for you: it leaves your inbox and its messages so far are hidden from you. The other person keeps everything | Signed in | none | no body | conversations, messages | Web, Mobile |
| PATCH | `/conversations/:id` | Rename a group (its admins) | Signed in | title | `ConversationView` | conversations, messages | Mobile |
| PUT | `/conversations/:id/admins/:uid` | Make someone a group admin, or not (its admins). A group always keeps one | Signed in | admin | `ConversationView` | conversations, messages | Mobile |
| PUT | `/conversations/:id/archive` | Archive (or unarchive) for you. A new message brings it back | Signed in | archived | no body | conversations, messages | Mobile |
| POST | `/conversations/:id/leave` | Leave a group. If you were its last admin, whoever has been in it longest becomes admin | Signed in | none | no body | conversations, messages | Mobile |
| POST | `/conversations/:id/members` | Add neighbours to a group (its admins). They see messages from now on | Signed in · `messages.send` | uids | `ConversationView` | conversations, messages | Mobile |
| DELETE | `/conversations/:id/members/:uid` | Remove someone from a group (its admins) | Signed in | none | `ConversationView` | conversations, messages | Mobile |
| GET | `/conversations/:id/messages` | Messages: the newest page, oldest first. Marks the conversation read for you | Signed in | query: before?, limit? | array of `MessageView` | messages, conversations | Web, Mobile |
| POST | `/conversations/:id/messages` | Send a message (up to 2000 chars, and/or up to 4 photos uploaded for messages); notifies the other neighbour unless they muted it | Signed in · `messages.send` | body?, photos?, replyTo? | `MessageView` | messages, conversations | Web, Mobile |
| PATCH | `/conversations/:id/messages/:messageId` | Edit your own message's words, within 15 minutes. Shows \ | Signed in | body | `MessageView` | messages, conversations | Web, Mobile |
| DELETE | `/conversations/:id/messages/:messageId` | Delete your own message for everyone, within 2 days and 12 hours. Shows \ | Signed in | none | `MessageView` | messages, conversations | Web, Mobile |
| POST | `/conversations/:id/messages/:messageId/forward` | Forward a message to up to 5 chats or neighbours, marked \ | Signed in · `messages.send` | conversationIds?, recipientUids? | { sent, failed } | messages, conversations | Web, Mobile |
| PUT | `/conversations/:id/messages/:messageId/hidden` | Delete for me: hide any message in the chat from yourself only. The other person keeps it | Signed in | none | no body | messages, conversations | Web, Mobile |
| PUT | `/conversations/:id/messages/:messageId/pin` | Pin a message for everyone in the chat for 24h, 7d or 30d; a fourth replaces the oldest. Returns the conversation (with `pins`) | Signed in | for | `ConversationView` | messages, conversations | Web, Mobile |
| DELETE | `/conversations/:id/messages/:messageId/pin` | Unpin a message. Returns the conversation | Signed in | none | `ConversationView` | messages, conversations | Web, Mobile |
| PUT | `/conversations/:id/messages/:messageId/reaction` | React with one emoji (replaces yours), or `emoji: null` to take it back. Tells the sender | Signed in | emoji? | `MessageView` | messages, conversations | Web, Mobile |
| PUT | `/conversations/:id/mute` | No notifications from it for 8 hours, a week, until turned back on, or `off`. Unread still counts | Signed in | for | { mutedUntil } | conversations, messages | Mobile |
| PUT | `/conversations/:id/pin` | Pin to (or off) the top of your inbox; up to 3 (409 past that). Only you see it | Signed in | pinned | { pinned } | conversations, messages | Web, Mobile |
| PUT | `/conversations/:id/request` | Accept a message request: it moves to your inbox and the sender sees when you've read it | Signed in | none | `ConversationView` | conversations, messages | Web, Mobile |
| POST | `/conversations/:id/typing` | Tell the other neighbour you're typing (live only, nothing stored). Send every few seconds while typing | Signed in | none | no body | conversations, messages | Web, Mobile |
| POST | `/conversations/for-group/:groupId` | A community Group's own chat, for its members (made the first time). Its members follow the Group's | Signed in · `messages.send` | none | `ConversationView` | conversations, messages | Mobile |
| POST | `/conversations/groups` | Start a group chat: a name and up to 49 neighbours who accept messages from you. You're its admin | Signed in · `messages.send` | title, memberUids | `ConversationView` | conversations, messages | Mobile |
| GET | `/conversations/unread-count` | Unread messages in your inbox (requests not counted), and message requests waiting → { count, requests } | Signed in | none | { count, requests } | conversations, messages | Web, Mobile |

### Business pages

Source: `businesses/businesses.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/business-pages/applications` | Apply for a free Business Page (public) → { id, status: 'pending_review' } | Public | businessName, category, description, areasServed, address?, contactName, phone, email, cacNumber?, wantsAdsUpdates | { id, status } | business_pages | Web |
| POST | `/business-pages/claim` | Claim an approved page with the emailed link's token → { id, businessName } | Signed in | token | { id, businessName } | business_pages | Web |
| GET | `/business-pages/mine` | Business Pages you manage | Signed in | none | array of { id, businessName, category, status, areasServed } | business_pages | **None found** |

### Support, contact and inbound forms

Source: `inbound/inbound.controllers.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/ai/pilot-requests` | Join the myHoodora AI pilot waitlist → { id, status: 'waitlisted' } | Public | name, email, institution, institutionType, role?, subjects? | { id, status } | ai_pilot_requests | Web |
| POST | `/careers/talent-network` | Join the talent network → { id, status: 'joined' } | Public | name, email, team, city, link?, note? | { id, status } | talent_profiles | Web |
| POST | `/contact` | Contact form → { id, status: 'received' }. Safety topics go to the trust team first | Public | topic, name, email, message, organisation? | { id, status } | inbound_messages | Web |
| POST | `/feedback` | Send app feedback to the team | Signed in | kind, message, path? | no body | inbound_messages | Web |
| POST | `/support` | Ask the team for help → { id, status: 'received' }. Continue it at /support/threads/:id | Signed in | topic, message | { id, status } | inbound_messages | Web, Mobile |
| GET | `/support/threads` | Your support conversations, newest first | Signed in | none | array of SupportThreadSummary { status, createdAt, updatedAt, id, subject, topic, startedBy, unread, lastMessage? } | inbound_messages | Web, Mobile |
| GET | `/support/threads/:id` | One of your conversations (marks it read) | Signed in | none | SupportThreadView { id, subject, topic, status, startedBy, messages, unread, createdAt, updatedAt } | inbound_messages | Web, Mobile |
| POST | `/support/threads/:id/messages` | Reply in your conversation (reopens it if it was resolved) | Signed in | body?, attachments? | SupportThreadView { id, subject, topic, status, startedBy, messages, unread, createdAt, updatedAt } | inbound_messages | Web, Mobile |
| POST | `/support/threads/:id/typing` | Tell the team you're typing (live only, nothing stored) | Signed in | none | no body | inbound_messages | Web, Mobile |
| GET | `/support/threads/unread-count` | How many of your conversations have an unread team reply | Signed in | none | { count } | inbound_messages | Web, Mobile |

### Reporting, Hood Leads and appeals

Source: `moderation/moderation.controller.ts`, `moderation/reports.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/moderation/cases/:id/appeals` | Appeal a decision (author, or a reporter when we kept the content) within 30 days → { id, status } | Signed in · suspended allowed | reason | { id, status } | appeals, moderation_cases | Web, Mobile |
| POST | `/moderation/cases/:id/votes` | Vote keep / maybe_remove / remove (Leads). ≥3 votes and a 2/3 majority decide; otherwise staff after 48 h | Signed in | optionId | { myVote, decided } | appeals, moderation_cases | Web, Mobile |
| POST | `/moderation/check` | Kindness Reminder check before posting or commenting | Signed in | text | KindnessResult { flagged, reasons } | appeals, moderation_cases | Web, Mobile |
| GET | `/moderation/lead/queue` | Reports in my Hood waiting for Lead votes (Leads only). Reporters are never shown | Signed in | none | array of LeadCaseView { id, target, content, reasons, reporterCount, firstReportedAt, votes, myVote, closesAt } | appeals, moderation_cases | Web, Mobile |
| GET | `/moderation/lead/status` | Am I a Hood Lead? → { isLead, hoodId, waiting } | Signed in | none | { isLead, hoodId, waiting } | appeals, moderation_cases | Web, Mobile |
| GET | `/moderation/my-decisions` | Decisions about my content and outcomes of my reports (90 days), with appeal status | Signed in · suspended allowed | none | array of MyDecision { caseId, role, target, action, reason, decidedAt, canAppeal, appeal? } | appeals, moderation_cases | Web, Mobile |
| POST | `/reports` | Report content or a person (private; idempotent per reporter + item) | Signed in · `report.create` | targetType, targetId, reason, details? | no body | reports, moderation_cases | Web, Mobile |

### Notifications, push and realtime

Source: `notifications/notifications.controller.ts`, `push/push.controller.ts`, `realtime/realtime.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/notifications` | Your notifications, newest first | Signed in · suspended allowed | none | array of AppNotification { _id, type, kind?, subjectId?, actorUid?, actors?, actorCount?, preview?, title, body?, href, createdAt, read } | notifications | Web, Mobile |
| PATCH | `/notifications/:id` | Mark one read | Signed in | read | AppNotification { _id, type, kind?, subjectId?, actorUid?, actors?, actorCount?, preview?, title, body?, href, createdAt, read } | notifications | Web, Mobile |
| POST | `/notifications/read-all` | Mark all read | Signed in | none | no body | notifications | Web, Mobile |
| GET | `/notifications/unread-count` | Unread count for the bell → { count } | Signed in · suspended allowed | none | { count } | notifications | **None found** |
| PUT | `/push/devices` | Register this phone for push (idempotent) | Signed in · suspended allowed | token, platform | no body | push_devices | Mobile |
| DELETE | `/push/devices/:token` | Stop pushes to this phone (logout). URL-encode the token | Signed in · suspended allowed | none | no body | push_devices | Mobile |
| SSE | `/realtime/stream` | Live updates for the signed-in person (text/event-stream) | Signed in | none | event stream (named events, no payload data beyond ids) | none | Web, Mobile |

### Engagement, invites and feedback prompts

Source: `engagement/engagement.controller.ts`, `invites/invites.controller.ts`, `prompts/prompts.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/engagement/me` | My streak, launch challenge progress and badge (worked out fresh) | Signed in | none | `EngagementView` | users, posts, comments, poll_votes, rsvps | Web, Mobile |
| POST | `/engagement/signal` | Something the neighbour just did (or the app opened) → { prompt \| null, storeReview } | Signed in | key, subjectId? | { prompt, storeReview } | engagement_counters, prompts | Mobile |
| POST | `/invites/claim` | Say who invited me (by code, or a neighbour in my Hood). First answer stays → { invitedBy: { name } } | Signed in | code?, uid?, via, device? | { invitedBy } | users | Web, Mobile |
| GET | `/invites/me` | My invite code and link, who joined with it, who invited me, and whether to ask 'Who invited you?' | Signed in | query: device? | InviteSummary { code, link, joined, verified, verifiedInMyHood, people, invitedBy, askWhoInvited } | users | Web, Mobile |
| POST | `/invites/me/dismiss` | Close the 'Who invited you?' card without answering | Signed in | none | no body | users | Web, Mobile |
| GET | `/prompts/:id` | One prompt to answer (from a notification): 404 once closed, 409 if already answered | Signed in | none | PromptView { _id, kind, question, detail?, options, commentMode, commentLabel?, thanksMessage, layout, accent, emoji?, delaySeconds, contextKey?, subjectId? } | prompts, prompt_responses, prompt_exposures | Mobile |
| POST | `/prompts/:id/dismiss` | Closed without answering | Signed in | none | { ok } | prompts, prompt_responses, prompt_exposures | Mobile |
| POST | `/prompts/:id/respond` | Answer (once) → { thanks } | Signed in | value?, optionId?, comment?, contextKey?, subjectId?, platform? | { thanks } | prompts, prompt_responses, prompt_exposures | Mobile |
| POST | `/prompts/:id/shown` | The app showed it (counts toward its limit and starts the cooldown) | Signed in | none | { ok } | prompts, prompt_responses, prompt_exposures | Mobile |
| GET | `/public/invites/:code` | Who a code belongs to: first name and Hood only (404 unknown) | Public | none | PublicInvite { code, inviter, hood, badge } | users | Web |

### Advertising

Source: `ads/ads.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/ads/:id/hide` | Never show me this ad again → { hidden } | Signed in | sessionId? | { hidden } | ads, ad_events, ad_hides | Mobile |
| PUT | `/ads/:id/like` | Like an ad that allows it → { liked, count } | Signed in | none | { liked, count } | ads, ad_events, ad_hides | Mobile |
| DELETE | `/ads/:id/like` | Take the like back → { liked, count } | Signed in | none | { liked, count } | ads, ad_events, ad_hides | Mobile |
| POST | `/ads/:id/report` | Report an ad (also hides it for you) → { reported } | Signed in · `report.create` | reason, sessionId? | { reported } | ads, ad_events, ad_hides | Mobile |
| POST | `/ads/events` | Record impressions and clicks (each counts once per ad, feed session and kind) → { recorded } | Signed in | events | { recorded } | ads, ad_events, ad_hides | Mobile |
| GET | `/feed/hood/:id` | Neighbourhood feed with sponsored items → { items: [{type:'post'\|'ad', data, slotId?}], nextCursor } (?limit&cursor&category&session) | Signed in | query: limit?, cursor?, category?, session, supports? | { items, nextCursor } | posts, reactions, users | Mobile |

### Media uploads

Source: `storage/storage.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/media` | Upload a photo or video | Signed in | multipart file; purpose | `MediaAssetView` | media_assets | Web, Mobile |
| DELETE | `/media/:id` | Delete a file you uploaded | Signed in | none | no body | media_assets | Web, Mobile |
| POST | `/media/:id/complete` | Finish a direct upload | Signed in | none | `MediaAssetView` | media_assets | Web |
| POST | `/media/direct` | Start a direct upload (large videos go straight to storage) | Signed in | purpose, mimetype, size | { id, upload } | media_assets | Web |
| POST | `/media/import` | Add a photo or video from a link | Signed in | url, purpose | `MediaAssetView` | media_assets | Web |

### Search

Source: `search/search.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/search` | Search your Hood: posts, For Sale & Free, neighbours | Signed in | query: q, type?, limit? | SearchResults { q, posts?, listings?, people? } | posts, listings, users, groups | Web, Mobile |

### myHoodora AI sign-in (OAuth / OIDC)

Source: `oauth/integrations.controller.ts`, `oauth/oauth.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/.well-known/jwks.json` | jwks | Public | none | { keys } | none | myHoodora AI (external) |
| GET | `/.well-known/openid-configuration` | discovery | Public | none | Record | none | myHoodora AI (external) |
| GET | `/integrations/ai/subjects/:sub` | subject | Client assertion | none | Response | oauth_codes, oauth_used_assertions, integration_links | myHoodora AI (external) |
| POST | `/oauth/authorize` | The web page's half of signing in to myHoodoraAI: issue a code, or say what's needed first | Signed in · suspended allowed | response_type?, client_id?, redirect_uri?, scope?, state?, nonce?, code_challenge?, code_challenge_method?, decision? | { kind, url } or { kind, step } | oauth_codes, oauth_used_assertions, integration_links | Web |
| POST | `/oauth/token` | Redeem an authorisation code for an ID token (form-encoded; client authenticated with private_key_jwt) | Client assertion | Record<string, unknown> | no body | oauth_codes, oauth_used_assertions, integration_links | myHoodora AI (external) |

### Admin: overview, insights and dashboards

Source: `admin/admin.controllers.ts`, `dashboards/dashboards.module.ts`, `funnel/funnel.module.ts`, `insights/hood-spread.module.ts`, `lookups/lookup-outcomes.module.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/audit` | Moderation history (append-only) | Signed in · `moderation.act` | query: actorUid?, action?, targetType? | `Page` | audit_events | Admin |
| GET | `/admin/dashboards/activation` | Every open Hood against the activated checklist (red, amber, green) | Signed in · `admin.access` | none | { rows, counts } | neighborhoods, users, posts, hood_roles, funnel_counts | Admin |
| GET | `/admin/dashboards/challenge` | Weekly sign-ups (and from invites), the sharing funnel, Builders, and keep/push/end advice | Signed in · `admin.access` | none | { advice, why, startedAt, weekly, funnel, builders, hoods } | neighborhoods, users, posts, hood_roles, funnel_counts | Admin |
| GET | `/admin/funnel` | Funnel counts per day (?from, default the last 30 days) | Signed in · `admin.access` | query: from? | { days, totals, daily } | funnel_counts | **None found** |
| GET | `/admin/insights` | 30-day insights: sign-ups, verification funnel, activity, reports, kindness reminders | Signed in · `admin.access` | none | { signups, verifiedFunnel, activeByHood, reportsByReason, medianResolveHours, kindnessPrompts } | users, posts, neighborhoods, moderation_cases, telemetry_daily | Admin |
| GET | `/admin/insights/spread` | Where neighbours are now: Hoods with and without neighbours, and the spread by Hood, city and state | Signed in · `admin.access` | none | HoodSpread { hoods, activatedAt, neighbours, people, joinRequests, concentration, buckets, byState, byCity, topHoods, emptyHoods } | users, posts, neighborhoods, moderation_cases, telemetry_daily | Admin |
| GET | `/admin/lookup-outcomes` | What the address lookup found, by outcome, with the areas it couldn't find (?days, default 30) | Signed in · `verification.review` | query: days? | LookupOutcomeReport { days, since, totals, notFound, notFoundHoodNames, streetMissed } | lookup_outcome_counts | Admin |
| GET | `/admin/overview` | What needs attention + weekly pulse + recent staff actions | Signed in · `admin.access` | none | { attention, pulse, recentActions } | users, posts, moderation_cases, inbound_messages, business_pages, hood_requests | Admin |

### Admin: moderation, reports, appeals and console

Source: `admin/admin-community.controller.ts`, `admin/admin.controllers.ts`, `mod-console/mod-console.module.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/appeals` | Appeals on moderation decisions | Signed in · `moderation.act` | query: status? | `Page` | appeals, moderation_cases | Admin |
| POST | `/admin/appeals/:id/decide` | Uphold or overturn (not by the original decider). Overturn reverses the enforcement | Signed in · `moderation.act` | outcome, reason | AdminAppeal { id, caseId, party, by, reason, decision, target, status, outcome?, createdAt } | appeals, moderation_cases | Admin |
| GET | `/admin/console/assignments` | Who looks after which Hoods | Signed in · `admin.access` `moderation.act` | none | { staff } | posts, comments, hood_assignments | Admin |
| PUT | `/admin/console/assignments/:uid` | Set the Hoods a staff member looks after | Signed in · `admin.access` `team.manage` | hoodIds | { staff } | posts, comments, hood_assignments | Admin |
| GET | `/admin/console/needs-reply` | Posts nobody has answered (last 3 days): newcomers' first posts first (?mine=true for my Hoods, ?hoodId) | Signed in · `admin.access` `moderation.act` | query: mine?, hoodId? | { items, waiting, overdue, myHoods } | posts, comments, hood_assignments | Admin |
| POST | `/admin/console/reply` | Reply as yourself (Staff label) or as the Hood Team | Signed in · `admin.access` `moderation.act` | postId, content, as | `CommentView` | posts, comments, hood_assignments | Admin |
| GET | `/admin/console/stats` | Last 7 days: posts, how many got a reply, the median minutes to the first, first replies per staff member | Signed in · `admin.access` `moderation.act` | none | ConsoleStats { posts, replied, medianMinutesToFirstReply, firstRepliesByStaff } | posts, comments, hood_assignments | Admin |
| GET | `/admin/reports` | Report queue (one row per reported item), most severe and oldest first | Signed in · `moderation.act` | query: status?, type?, reason?, hoodId?, authorUid?, severity? | `Page` | moderation_cases, reports, audit_events | Admin |
| GET | `/admin/reports/:id` | Report detail: content, author, reporters (staff only), related, timeline, Lead votes | Signed in · `moderation.act` | none | { leadVotes, content, author, hood, reports, related, timeline, id, target, reasons, reporterCount, firstReportedAt, lastReportedAt, severity, +5 more } | moderation_cases, reports, audit_events | Admin |
| POST | `/admin/reports/:id/actions` | Decide: keep · remove_content · warn/restrict/suspend author · escalate | Signed in · `moderation.act` | action, reason, note?, restrictDays? | `AdminReport` | moderation_cases, reports, audit_events | Admin |
| POST | `/admin/reports/:id/claim` | Claim a report so no one else works on it (409 if taken) | Signed in · `moderation.act` | none | `AdminReport` | moderation_cases, reports, audit_events | Admin |
| POST | `/admin/reports/:id/release` | Release your claim on a report | Signed in · `moderation.act` | none | `AdminReport` | moderation_cases, reports, audit_events | Admin |

### Admin: neighbours, verification and team

Source: `admin/admin.controllers.ts`, `hood-requests/hood-requests.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/hood-requests` | Neighbourhood requests: pending (oldest first) or decided | Signed in · `verification.review` | query: status?, kind? | `Page` | hood_requests, users, inbound_messages | Admin |
| POST | `/admin/hood-requests/:id/approve` | Approve: add the secondary Hood, or move them (optionally to a Hood you choose) | Signed in · `verification.review` | hoodId?, note? | no body | hood_requests, users, inbound_messages | Admin |
| POST | `/admin/hood-requests/:id/chat` | Message the neighbour about it (opens or continues a support conversation) | Signed in · `verification.review` | body | { threadId } | hood_requests, users, inbound_messages | Admin |
| POST | `/admin/hood-requests/:id/decline` | Decline, with the reason the neighbour will see | Signed in · `verification.review` | reason, note? | no body | hood_requests, users, inbound_messages | Admin |
| GET | `/admin/neighbours` | Neighbours with filters | Signed in · `admin.access` | query: hoodId?, verification?, account?, role? | { items, page, pageSize, total } | users, audit_events | Admin |
| GET | `/admin/neighbours/:uid` | Neighbour detail (address for admins only) | Signed in · `admin.access` | none | { counts, location, verificationAttempts, secondaryHoods, timeline, aiOperator, uid, displayName, email, photoURL?, role, hood?, verificationStatus, accountStatus, +3 more } | users, audit_events | Admin |
| POST | `/admin/neighbours/:uid/actions` | verify · reject_verification · change_hood · warn · restrict · suspend · reinstate | Signed in · `admin.access` | action, hoodId?, days?, reason, note? | { counts, location, verificationAttempts, secondaryHoods, timeline, aiOperator, uid, displayName, email, photoURL?, role, hood?, verificationStatus, accountStatus, +3 more } | users, audit_events | Admin |
| POST | `/admin/neighbours/:uid/ai-operator` | Grant or revoke the myHoodoraAI operator role (only before their first sign-in there) | Signed in · `team.manage` | grant, reason, note? | AiOperatorStatus { granted, signedIn } | users, audit_events | Admin |
| GET | `/admin/neighbours/:uid/posts` | A neighbour's posts | Signed in · `admin.access` | query: hoodId?, category?, authorUid?, status?, reported?, from?, to? | `Page` | users, audit_events | **None found** |
| GET | `/admin/neighbours/:uid/reports` | Reports about a neighbour's content | Signed in · `admin.access` | query: status?, type?, reason?, hoodId?, authorUid?, severity? | `Page` | users, audit_events | **None found** |
| POST | `/admin/neighbours/:uid/secondary-hoods/:hoodId/remove` | Remove a secondary neighbourhood from a neighbour | Signed in · `verification.review` | reason, note? | no body | users, audit_events | Admin |
| POST | `/admin/neighbours/bulk` | Bulk verify / restrict (max 100) | Signed in · `admin.access` | uids | { updated, results } | users, audit_events | Admin |
| GET | `/admin/team` | Staff list | Signed in · `team.manage` | none | array of NeighbourRow { uid, displayName, email, photoURL?, role, hood?, verificationStatus, accountStatus, restrictedUntil?, joinedAt, lastActiveAt? } | users, audit_events | Admin |
| PATCH | `/admin/team/:uid` | Change a staff role (admin/owner changes need an owner) | Signed in · `team.manage` | role | array of NeighbourRow { uid, displayName, email, photoURL?, role, hood?, verificationStatus, accountStatus, restrictedUntil?, joinedAt, lastActiveAt? } | users, audit_events | Admin |
| GET | `/admin/verification` | Address verification queue (pending review + failed attempts) | Signed in · `verification.review` | query: status? | { items, page, pageSize, total } | users | Admin |

### Admin: Hoods

Source: `admin/admin-community.controller.ts`, `admin/admin.controllers.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/hoods` | Hoods with stats | Signed in · `admin.access` | query: state?, city?, status? | `Page` | neighborhoods, users, hood_roles | Admin |
| POST | `/admin/hoods` | Create a Hood (409 if it would sit over another Hood's centre; overlapping is allowed) | Signed in · `hoods.manage` | name, city, state, country?, description?, center, radiusMeters | { members7d, timeline, id, name, city, state, country, description?, center, radiusMeters, status, stats, createdAt } | neighborhoods, users, hood_roles | Admin |
| GET | `/admin/hoods/:id` | Hood detail, 7-day members series and timeline | Signed in · `admin.access` | none | { members7d, timeline, id, name, city, state, country, description?, center, radiusMeters, status, stats, createdAt } | neighborhoods, users, hood_roles | Admin |
| PATCH | `/admin/hoods/:id` | Rename, move, resize, pause or archive a Hood | Signed in · `hoods.manage` | name?, description?, city?, state?, center?, radiusMeters?, status?, reason? | { members7d, timeline, id, name, city, state, country, description?, center, radiusMeters, status, stats, createdAt } | neighborhoods, users, hood_roles | Admin |
| GET | `/admin/hoods/:id/leads` | A Hood's volunteer Leads | Signed in · `admin.access` | none | array of LeadCard { uid, displayName, photoURL?, since } | neighborhoods, users, hood_roles | Admin |
| PUT | `/admin/hoods/:id/leads` | Replace a Hood's Leads (verified, active neighbours of that Hood; max 15). Voting starts at 3 | Signed in · `hoods.manage` | uids | array of LeadCard { uid, displayName, photoURL?, since } | neighborhoods, users, hood_roles | Admin |
| GET | `/admin/hoods/:id/members` | Members of a Hood | Signed in · `admin.access` | query: hoodId?, verification?, account?, role? | `Page` | neighborhoods, users, hood_roles | **None found** |
| GET | `/admin/hoods/:id/posts` | Posts in a Hood | Signed in · `admin.access` | query: hoodId?, category?, authorUid?, status?, reported?, from?, to? | `Page` | neighborhoods, users, hood_roles | **None found** |
| GET | `/admin/hoods/:id/reports` | Reports in a Hood | Signed in · `admin.access` | query: status?, type?, reason?, hoodId?, authorUid?, severity? | `Page` | neighborhoods, users, hood_roles | **None found** |
| GET | `/admin/hoods/near` | Every Hood a Hood centred at this point could overlap, nearest first (admin map) | Signed in · `admin.access` | query: lat, lng | array of HoodFootprint { id, name, city, status, center, radiusMeters } | neighborhoods, users, hood_roles | Admin |
| GET | `/admin/hoods/places` | Every state and city with a Hood that isn't archived, and how many Hoods each has | Signed in · `admin.access` | none | array of HoodPlace { state, city, hoods } | neighborhoods, users, hood_roles | Admin |

### Admin: content (posts, comments, alerts, groups, listings)

Source: `admin/admin-community.controller.ts`, `admin/admin.controllers.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/alerts` | Safety alerts by level (live, urgent, active, resolved, ended) | Signed in · `admin.access` | query: level?, hoodId? | { items, page, pageSize, total } | posts | Admin |
| POST | `/admin/alerts/:id/actions` | End, downgrade or remove an alert | Signed in · `moderation.act` | action, reason | { ok } | posts | Admin |
| POST | `/admin/comments/:id/actions` | Remove or restore a comment | Signed in · `moderation.act` | action, reason, note? | { ok } | comments, moderation_cases | Admin |
| GET | `/admin/groups` | Groups across Hoods | Signed in · `admin.access` | query: status?, hoodId?, privacy?, reported? | `Page` | groups, moderation_cases | Admin |
| POST | `/admin/groups/:id/actions` | Archive (or remove) / restore a group | Signed in · `moderation.act` | action, reason, note? | { ok } | groups, moderation_cases | Admin |
| GET | `/admin/listings` | For Sale & Free listings (most reported first when filtered) | Signed in · `admin.access` | query: status?, hoodId?, reported? | `Page` | listings, moderation_cases | Admin |
| POST | `/admin/listings/:id/actions` | Remove or restore a listing | Signed in · `moderation.act` | action, reason, note? | { ok } | listings, moderation_cases | Admin |
| GET | `/admin/posts` | Posts across Hoods (filters incl. reported/removed) | Signed in · `admin.access` | query: hoodId?, category?, authorUid?, status?, reported?, from?, to? | `Page` | posts, comments, moderation_cases | Admin |
| GET | `/admin/posts/:id` | Post with comments (incl. removed), reports and timeline | Signed in · `admin.access` | none | { media, alertCategory, commentsList, reports, timeline, id, message, category, urgent?, author, hood?, createdAt, status, reactions, +2 more } | posts, comments, moderation_cases | Admin |
| POST | `/admin/posts/:id/actions` | Remove or restore a post | Signed in · `moderation.act` | action, reason, note? | { ok } | posts, comments, moderation_cases | Admin |

### Admin: Hood content

Source: `hood-content/hood-content.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| POST | `/admin/hood-content/activation` | Schedule the first-ten-days plan in the chosen Hoods that are still quiet | Signed in · `admin.access` `content.manage` | startDate?, skipIfPostsAtLeast? | ScheduleResult { batchId, hoods, scheduled, alreadyScheduled, needsLocalDetails, activeHoods? } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| POST | `/admin/hood-content/batches/:batchId/cancel` | Cancel everything in one batch that hasn't gone out → { cancelled } | Signed in · `admin.access` `content.manage` | none | { cancelled } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| POST | `/admin/hood-content/compose` | Post as the Hood Team in the chosen Hoods, now or at runAt | Signed in · `admin.access` `content.manage` | itemId?, message?, category?, pollOptions?, pollDays?, eventDate?, eventLocation?, pinDays?, runAt? | ScheduleResult { batchId, hoods, scheduled, alreadyScheduled, needsLocalDetails, activeHoods? } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| GET | `/admin/hood-content/daily` | Daily prompt settings and the next 14 days | Signed in · `admin.access` | none | { daily, dailyDoneFor, upcoming } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| PATCH | `/admin/hood-content/daily` | Switch the daily prompt on/off, its hour, the smallest Hood that gets it | Signed in · `admin.access` `content.manage` | enabled?, hour?, minNeighbours? | { daily, dailyDoneFor, upcoming } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| PUT | `/admin/hood-content/daily/calendar/:date` | Choose the item for one day ({ code: null } goes back to the rotation) | Signed in · `admin.access` `content.manage` | code? | { daily, dailyDoneFor, upcoming } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| GET | `/admin/hood-content/items` | The content bank (?tag&q&active) | Signed in · `admin.access` | query: tag?, q?, active? | array of { _id, code, tag, category, body, pollOptions, pollDays, pinDays, cityVariants, needsLocalDetails, active, timesUsed, updatedAt } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| POST | `/admin/hood-content/items` | Add an item | Signed in · `admin.access` `content.manage` | code?, tag?, category?, body?, pollOptions?, pollDays?, pinDays?, cityVariants?, active? | { _id, code, tag, category, body, pollOptions, pollDays, pinDays, cityVariants, needsLocalDetails, active, timesUsed, updatedAt } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| PATCH | `/admin/hood-content/items/:id` | Change an item (text, city versions, switch on/off) | Signed in · `admin.access` `content.manage` | code?, tag?, category?, body?, pollOptions?, pollDays?, pinDays?, cityVariants?, active? | { _id, code, tag, category, body, pollOptions, pollDays, pinDays, cityVariants, needsLocalDetails, active, timesUsed, updatedAt } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| DELETE | `/admin/hood-content/items/:id` | Delete an item (posts already made stay) | Signed in · `admin.access` `content.manage` | none | no body | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| POST | `/admin/hood-content/items/import` | Import docs/product/hood-content-bank.md → { added, updated, unchanged, problems } | Signed in · `admin.access` `content.manage` | markdown, overwrite? | { added, updated, unchanged, problems } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| PATCH | `/admin/hood-content/posts/:id/pin` | Pin a Hood Team post for N days (0 unpins) | Signed in · `admin.access` `content.manage` | days | no body | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| GET | `/admin/hood-content/scheduled` | Hood Team posts: waiting, published, cancelled, failed (?status&source&hoodId&batchId&limit) | Signed in · `admin.access` | query: status?, source?, hoodId?, batchId?, limit? | array of { _id, hoodId, hoodName, source, batchId, code, message, category, pinDays, runAt, status, postId, problem } | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |
| POST | `/admin/hood-content/scheduled/:id/cancel` | Cancel one post that hasn't gone out | Signed in · `admin.access` `content.manage` | none | no body | hood_content_items, hood_content_scheduled, hood_content_settings, posts | Admin |

### Admin: engagement, invites and seasons

Source: `engagement/engagement.controller.ts`, `invites/invites.controller.ts`, `seasons/seasons.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/engagement` | Challenge settings, kill switches and counts (builders, streak tiers) | Signed in · `admin.access` | none | `EngagementAdminView` | engagement_settings, users | Web |
| PATCH | `/admin/engagement` | Change the challenge (name, dates, thresholds) or the switches | Signed in · `admin.access` `engagement.manage` | challengeName?, challengeStartsAt?, challengeEndsAt?, minInvites?, minActiveDays?, streaksOn?, badgesOn? | `EngagementAdminView` | engagement_settings, users | Web |
| GET | `/admin/engagement/builders` | Hood Builders (format=csv for a spreadsheet) | Signed in · `admin.access` | query: format? | string or array of BuilderRow { uid, displayName, hood?, since, by, invites, activeDays } | engagement_settings, users | Web |
| PUT | `/admin/engagement/builders/:uid` | Grant or take away the Hood Builder badge | Signed in · `admin.access` `engagement.manage` | on, reason | `EngagementView` | users, audit_events | Web |
| POST | `/admin/engagement/end-challenge` | End the launch challenge now (badges already earned stay) | Signed in · `admin.access` `engagement.manage` | none | `EngagementAdminView` | engagement_settings, users | Web |
| GET | `/admin/engagement/people/:uid` | One neighbour's streak, challenge progress and badge (worked out fresh) | Signed in · `admin.access` | none | `EngagementView` | engagement_settings, users | Web |
| GET | `/admin/invites` | Top inviters and Hoods (?from&hoodId&limit; format=csv for a spreadsheet) | Signed in · `admin.access` | query: from?, hoodId?, limit?, format? | string or InviteLeaderboard { totals, people, hoods } | users (invitedBy, inviteCode) | Admin |
| PUT | `/admin/invites/:uid` | Credit someone else for inviting this neighbour (code), or nobody (null) | Signed in · `admin.access` `engagement.manage` | code, reason | { invitedBy } | users (invitedBy, inviteCode) | Admin |
| POST | `/admin/invites/:uid/reviewed` | A flagged invite was checked and is fine: stop flagging it (audited) | Signed in · `admin.access` `engagement.manage` | reason | no body | users (invitedBy, inviteCode) | Admin |
| GET | `/admin/invites/flags` | Invites that look like one person (own phone, one phone, one network), not yet reviewed | Signed in · `admin.access` | none | array of InviteFlagGroup { inviter, reasons, invitees } | users (invitedBy, inviteCode) | Admin |
| GET | `/admin/invites/people/:uid` | A neighbour's invite code, who invited them (and any flag), and how many they brought | Signed in · `admin.access` | none | StaffInviteView { code, invitedBy, flags, joined, verified } | users (invitedBy, inviteCode) | Admin |
| GET | `/admin/seasons` | Every season, newest first, with whether it's on now | Signed in · `admin.access` `settings.manage` | none | array of `AdminSeason` | seasons | Admin |
| POST | `/admin/seasons` | Add a season (key, label, startsAt, endsAt, look, greeting) | Signed in · `admin.access` `settings.manage` | key?, label?, enabled?, startsAt?, endsAt?, effect?, intensity?, mascot?, accent?, greetingTitle?, greetingBody?, imageUrl?, imageCredit?, countdownTo? | `AdminSeason` | seasons | Admin |
| PATCH | `/admin/seasons/:id` | Change a season (dates, look, greeting, on/off) | Signed in · `admin.access` `settings.manage` | key?, label?, enabled?, startsAt?, endsAt?, effect?, intensity?, mascot?, accent?, greetingTitle?, greetingBody?, imageUrl?, imageCredit?, countdownTo? | `AdminSeason` | seasons | Admin |
| DELETE | `/admin/seasons/:id` | remove | Signed in · `admin.access` `settings.manage` | none | no body | seasons | Admin |

### Admin: businesses and support inbox

Source: `admin/admin-community.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/businesses` | Business applications and pages by tab | Signed in · `admin.access` | query: tab?, category?, area? | `Page` | business_pages, audit_events | Admin |
| GET | `/admin/businesses/:id` | Business detail with checks and timeline | Signed in · `admin.access` | none | { description, address, checks, wantsAdsUpdates, claimed, timeline, id, name, category, owner, areasServed, status, cacNumber?, appliedAt, +1 more } | business_pages, audit_events | Admin |
| POST | `/admin/businesses/:id/actions` | approve (emails a claim link) · request_info · reject · suspend · reinstate | Signed in · `businesses.review` | action, reason?, message?, cac? | { description, address, checks, wantsAdsUpdates, claimed, timeline, id, name, category, owner, areasServed, status, cacNumber?, appliedAt, +1 more } | business_pages, audit_events | Admin |
| GET | `/admin/inbox` | Support inbox: in-app help, contact form and feedback | Signed in · `admin.access` | query: status?, source?, topic? | `Page` | inbound_messages | Admin |
| POST | `/admin/inbox` | Start a conversation with one neighbour (notified in-app and by email) | Signed in · `admin.access` | uid, subject, body | `InboxThreadView` | inbound_messages | Admin |
| GET | `/admin/inbox/:id` | One thread | Signed in · `admin.access` | none | `InboxThreadView` | inbound_messages | Admin |
| PATCH | `/admin/inbox/:id` | Status, priority or assignee | Signed in · `admin.access` | status?, priority?, assignToMe?, assigneeUid? | `InboxThreadView` | inbound_messages | Admin |
| POST | `/admin/inbox/:id/reply` | Reply (emailed, and notified in-app if they have an account) | Signed in · `admin.access` | body?, attachments?, resolve? | `InboxThreadView` | inbound_messages | Admin |
| POST | `/admin/inbox/:id/typing` | Show the neighbour that the team is typing (live only, nothing stored) | Signed in · `admin.access` | none | no body | inbound_messages | Admin |

### Admin: broadcasts, feedback prompts and ads

Source: `admin/admin.controllers.ts`, `ads/ads.controller.ts`, `prompts/prompts.controller.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/ads` | Ads with quick stats (?status&q) | Signed in · `ads.manage` | query: status?, q? | array of `AdAdminView` | ads, ad_events, ad_settings | Admin |
| POST | `/admin/ads` | Create an ad (a draft unless you then set it active) | Signed in · `ads.manage` | title?, advertiserName?, advertiserLogoUrl?, official?, pinned?, likeable?, retireOn?, totalCapPerUser?, format?, primaryText?, headline?, ctaType?, ctaUrl?, ctaPhone?, +11 more | `AdAdminView` | ads, ad_events, ad_settings | Admin |
| GET | `/admin/ads/:id` | One ad with its stats | Signed in · `ads.manage` | none | `AdAdminView` | ads, ad_events, ad_settings | Admin |
| PATCH | `/admin/ads/:id` | Edit an ad | Signed in · `ads.manage` | title?, advertiserName?, advertiserLogoUrl?, official?, pinned?, likeable?, retireOn?, totalCapPerUser?, format?, primaryText?, headline?, ctaType?, ctaUrl?, ctaPhone?, +11 more | `AdAdminView` | ads, ad_events, ad_settings | Admin |
| DELETE | `/admin/ads/:id` | Delete an ad (it leaves the feed; its stats are kept) | Signed in · `ads.manage` | none | no body | ads, ad_events, ad_settings | Admin |
| GET | `/admin/ads/:id/stats` | Impressions, reach, clicks, CTR, hides, reports and a daily series (?from&to, default last 30 days) | Signed in · `ads.manage` | query: from?, to? | { impressions, reach, clicks, ctr, hides, reports, videoPlays, unmutes, swipes, whyOpens, likes, from, to, daily } | ads, ad_events, ad_settings | Admin |
| PUT | `/admin/ads/:id/status` | Go live, pause, end, or back to draft (going live checks it's complete) | Signed in · `ads.manage` | status | `AdAdminView` | ads, ad_events, ad_settings | Admin |
| GET | `/admin/ads/settings` | Placement rules | Signed in · `ads.manage` | none | { firstAfter, minGap, maxGap, minOrganic, enabled } | ads, ad_events, ad_settings | Admin |
| PATCH | `/admin/ads/settings` | Change the placement rules | Signed in · `ads.manage` | enabled?, firstAfter?, minGap?, maxGap?, minOrganic? | { firstAfter, minGap, maxGap, minOrganic, enabled } | ads, ad_events, ad_settings | Admin |
| GET | `/admin/broadcasts` | Sent broadcasts | Signed in · `broadcasts.send` | none | array of { id, title, body, audience, audienceLabel, reach, sentAt, sentBy, status, delivered } | broadcasts, notifications, users | Admin |
| POST | `/admin/broadcasts` | Send a broadcast (in-app notification). 'Everyone' is admin only | Signed in · `broadcasts.send` | title, body, audience | { id, estimatedReach, status } | broadcasts, notifications, users | Admin |
| POST | `/admin/broadcasts/:id/retry` | Retry a failed broadcast (nobody is notified twice) | Signed in · `broadcasts.send` | none | { id, status } | broadcasts, notifications, users | Admin |
| POST | `/admin/broadcasts/estimate` | Estimated reach for an audience | Signed in · `broadcasts.send` | audience | { estimatedReach } | broadcasts, notifications, users | Admin |
| GET | `/admin/prompts` | Prompts with how many saw and answered them (?status&q) | Signed in · `feedback.manage` | query: status?, q? | array of { responses, shown, _id, startsAt, endsAt, sentAt, createdAt, updatedAt, effectiveStatus, title, kind, question, detail?, options, +20 more } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| POST | `/admin/prompts` | Create a prompt (a draft) | Signed in · `feedback.manage` | title?, kind?, question?, detail?, options?, commentMode?, commentLabel?, thanksMessage?, layout?, accent?, emoji?, triggerType?, triggerKey?, triggerCount?, +10 more | { _id, startsAt, endsAt, sentAt, createdAt, updatedAt, effectiveStatus, title, kind, question, detail?, options, commentMode, commentLabel?, +18 more } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| GET | `/admin/prompts/:id` | get | Signed in · `feedback.manage` | none | { _id, startsAt, endsAt, sentAt, createdAt, updatedAt, effectiveStatus, title, kind, question, detail?, options, commentMode, commentLabel?, +18 more } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| PATCH | `/admin/prompts/:id` | update | Signed in · `feedback.manage` | title?, kind?, question?, detail?, options?, commentMode?, commentLabel?, thanksMessage?, layout?, accent?, emoji?, triggerType?, triggerKey?, triggerCount?, +10 more | { _id, startsAt, endsAt, sentAt, createdAt, updatedAt, effectiveStatus, title, kind, question, detail?, options, commentMode, commentLabel?, +18 more } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| DELETE | `/admin/prompts/:id` | remove | Signed in · `feedback.manage` | none | no body | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| GET | `/admin/prompts/:id/export.csv` | Every answer as CSV | Signed in · `feedback.manage` | none | string | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| GET | `/admin/prompts/:id/results` | Shown, answered, average or NPS, distribution, comments | Signed in · `feedback.manage` | none | PromptResults { shown, dismissed, responses, responseRate, average, distribution, nps?, comments } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| POST | `/admin/prompts/:id/send` | Send a manual prompt now (shows on next app open; with push, a notification too) | Signed in · `feedback.manage` | none | { _id, startsAt, endsAt, sentAt, createdAt, updatedAt, effectiveStatus, title, kind, question, detail?, options, commentMode, commentLabel?, +18 more } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| PUT | `/admin/prompts/:id/status` | Go live, pause, end, back to draft | Signed in · `feedback.manage` | status | { _id, startsAt, endsAt, sentAt, createdAt, updatedAt, effectiveStatus, title, kind, question, detail?, options, commentMode, commentLabel?, +18 more } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| GET | `/admin/prompts/settings` | Cooldown between prompts, and when the app asks for a store review | Signed in · `feedback.manage` | none | PromptSettingsView { cooldownDays, storeReview } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |
| PATCH | `/admin/prompts/settings` | Change them | Signed in · `feedback.manage` | cooldownDays?, storeReviewEnabled?, storeReviewMilestones?, storeReviewMinDaysSinceJoin?, storeReviewCooldownDays? | PromptSettingsView { cooldownDays, storeReview } | prompts, prompt_responses, prompt_exposures, prompt_settings | Admin |

### Admin: platform settings

Source: `admin/admin-community.controller.ts`, `admin/admin.controllers.ts` (under `apps/api/src/`)

| Method | Route | Purpose | Access | Request | Response | Collections | Used by |
|---|---|---|---|---|---|---|---|
| GET | `/admin/me` | Your staff session: role and capabilities (403 for non-staff) | Signed in · `admin.access` | none | { uid, displayName, role, can } | users | Admin |
| GET | `/admin/settings` | Platform settings: report reasons, alert windows, analytics re-ask, myHoodora AI link, app store versions, coverage | Signed in · `settings.manage` | none | { coverageCities, alertWindows, reportReasons, analyticsReaskDays, hoodoraAi, appUpdates, appUpdatesAuto, appStoreStatus, blockedTerms, appPrompts } | platform_settings | Admin |
| PATCH | `/admin/settings` | Update report reasons, alert windows, the analytics re-ask interval, where myHoodora AI links go and the app store versions | Signed in · `settings.manage` | reportReasons?, alertWindows?, analyticsReaskDays?, hoodoraAi?, appUpdates?, appUpdatesAuto?, blockedTerms?, appPrompts?, appStoreStatus?, coverageCities? | { coverageCities, alertWindows, reportReasons, analyticsReaskDays, hoodoraAi, appUpdates, appUpdatesAuto, appStoreStatus, blockedTerms, appPrompts } | platform_settings | Admin |
| POST | `/admin/settings/app-updates/check` | Check the App Store and Google Play now and move the app versions as the automatic check would | Signed in · `settings.manage` | none | { coverageCities, alertWindows, reportReasons, analyticsReaskDays, hoodoraAi, appUpdates, appUpdatesAuto, appStoreStatus, blockedTerms, appPrompts } | platform_settings | Admin |
| GET | `/admin/signups` | Read-only waitlists: AI pilot, talent network, Local Ads | Signed in · `settings.manage` | query: type | array of SignupEntry { id, type, name, email, detail, at } | ai_pilot_requests, talent_profiles, business_pages | Admin |
