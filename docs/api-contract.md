# API Contract: What the Frontend Expects

The frontend is built **contract-first**. Every screen already works against the shapes below. Where an endpoint doesn't exist yet, `apps/web` serves it from an in-browser mock store with the same shape, and the UI labels that area "Preview".

**How to ship an endpoint**
1. Implement it to match this doc.
2. Flip its key from `"planned"` to `"live"` in `apps/web/src/lib/api/config.ts` (`ENDPOINTS`).

No UI changes are needed.

**Sources of truth**
- Types: `apps/web/src/lib/api/types.ts`
- Calls: `apps/web/src/lib/api/*.ts`
- Mock behaviour (a working reference implementation): the non-live branch in each service

**Conventions**
- Auth: `Authorization: Bearer <Firebase ID token>`.
- IDs are strings. Dates are ISO 8601 strings.
- Errors return `{ message: string | string[] }` with a proper status. See §0 for how each status is shown.
- Everything is scoped to the caller's **own** `neighborhoodId`, from their profile, never from the client. The API must enforce this.
- "Viewer-relative" fields (`myReaction`, `membership`, `myStatus`, `unreadCount`) are computed for the calling user.

Run the whole app without a backend: `NEXT_PUBLIC_USE_MOCKS=true pnpm --filter web dev`.

---

## 0. Errors, timeouts and bad networks

The client (`apps/web/src/lib/api/client.ts`) classifies every failure. The backend only needs to return **correct status codes**:

| Situation | Status | What the neighbour sees |
| --- | --- | --- |
| Validation problem | 400 / 422 with `message` | Your `message`, shown verbatim next to the form. Keep it human, e.g. "Price must be more than ₦0". |
| Token missing or expired | 401 | "Your session has expired" + **Log in again** button |
| Not allowed (not your post, private group) | 403 | "You don't have access to this." |
| Doesn't exist, or outside the caller's neighbourhood | 404 | Screen-specific "isn't available" state |
| Already done (e.g. voted twice) | 409 | Treated as success where idempotent |
| Poll closed, listing sold | 410 | Screen-specific message |
| Too many requests (the rate limiter; always has a `Retry-After` header, in seconds) | 429 + `Retry-After` | "You're doing that a lot. Give it a moment and try again." Reads wait that long and retry once, unless it is more than 10 s |
| One of our own daily or hourly rules (urgent alerts, new conversations, uploads…) | 429, no `Retry-After`, with `message` | Your `message`, shown verbatim. Not retried |
| Server error | 5xx | "Something went wrong on our side", with **one automatic retry** for reads |
| The API can't reach Firebase to check a sign-in | 503 | Same as any 5xx. **Never 401**: the web signs the person out on a 401 (§26) |
| No response within **15 s** | — | "Your connection is slow" |
| Device offline | — | Offline banner. The last loaded feed stays on screen with "Showing posts from 5m ago · Retry". The composer keeps the draft. |

Only 400/422 `message` strings (and a 429 without `Retry-After`) are shown verbatim. For 401, 403 and 5xx the client uses its own wording, so never put stack traces or internals in those messages.

**Performance:** keep feed responses small. Page size is 10, and author and neighbourhood fields should be embedded (see §3) to avoid N+1 requests. This matters a lot on Nigerian mobile data.

---

## Status overview

| Key (`config.ts`) | Status | Endpoints |
| --- | --- | --- |
| `posts.list` | ✅ live | `GET /posts/neighborhood/:id?limit&before&category&since` (legacy `skip` still accepted) |
| `posts.create` | ✅ live | `POST /posts` |
| `posts.like` | ✅ live | `PATCH /posts/:id/like` (alias for the `like` reaction) |
| `posts.delete` | ✅ live | `DELETE /posts/:id` |
| `posts.get` | ✅ live | `GET /posts/:id` |
| `posts.reaction` | ✅ live | `PUT/DELETE /posts/:id/reaction` |
| `polls` | ✅ live | `GET /posts/:id/poll`, `PUT /posts/:id/poll/vote`, `DELETE /posts/:id/poll/vote` |
| `alerts` | ✅ live | `PATCH /posts/:id/alert` (resolve); `activeUntil` + `resolvedAt` on alert posts |
| `comments` | ✅ live | `GET/POST /posts/:id/comments`, `DELETE /comments/:id` |
| `users.publicProfile` | ✅ live | `GET /users/:uid/public` |
| `listings` | ✅ live | `GET/POST /listings`, `GET/PATCH/DELETE /listings/:id` |
| `groups` | ✅ live | All of §8, plus `GET /users/search` and `GET /groups/:id?invite=` |
| `events.rsvp` | ✅ live | `GET/PUT/DELETE /posts/:id/rsvp` |
| `chat` | ✅ live | `GET/POST /conversations`, `GET /conversations/unread-count`, `GET /conversations/:id`, `GET/POST /conversations/:id/messages` |
| `notifications` | ✅ live | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id`, `POST /notifications/read-all` |
| `reports` | ✅ live | `POST /reports` |
| `settings` | ✅ live | `GET/PATCH /users/me/preferences`, `PATCH /users/me` (displayName, bio, photoURL), `GET/POST /users/me/blocks`, `DELETE /users/me/blocks/:uid`, `POST /users/me/deactivate` |
| `support.threads` | ✅ live | `GET /support/threads`, `GET /support/threads/:id`, `POST /support/threads/:id/messages`, `GET /support/threads/unread-count`; staff `POST /admin/inbox` (§18) |
| realtime | ✅ live | `GET /realtime/stream` (SSE, §19) |
| push | ✅ live | `PUT /push/devices`, `DELETE /push/devices/:token` (mobile app, §30), `POST /push/opened` (§51) |
| `users.hoodRequest` | ✅ live | `verify-location` adds `nearbyHoods`; `POST/DELETE /users/me/hood-request`; `Me.requestedHood`; `VerificationCase.requestedHood` (§16) |
| `media` | ✅ live | `POST /media` (multipart), `DELETE /media/:id` (§20) |
| `search` | ✅ live | `GET /search?q&type&limit`; `q` on `GET /posts/neighborhood/:id` and `GET /listings` (§21) |
| `moderation.check` | ✅ live | `POST /moderation/check` (§22) |
| `feedback` | ✅ live | `POST /feedback` |
| `auth.emailVerification` | ✅ live | `POST /auth/email-verification/confirm` (public), `POST /auth/email-verification/resend` — see §14 |
| `business` · `business.claim` | ✅ live | `POST /business-pages/applications` (public), `POST /business-pages/claim`, `GET /business-pages/mine` |
| `ai.pilot` · `contact` · `careers` | ✅ live | §11b, §11c (public) |
| `support` | ✅ live | `POST /support` (in-app help → team inbox) |
| `telemetry` | ✅ live | `POST /telemetry/kindness` |
| `moderation.leads` · `moderation.appeals` | ✅ live | §15 |
| `admin.session` · `admin.overview` · `admin.moderation` · `admin.neighbours` · `admin.verification` · `admin.hoods` · `admin.content` · `admin.broadcasts` · `admin.insights` · `admin.team` · `admin.settings` | ✅ live | §13 (content = posts, comments, alerts) |
| `admin.businesses` · `admin.marketplace` · `admin.groups` · `admin.inbox` · `admin.signups` | ✅ live | §13.6–13.9, plus Hood Leads and appeals (§15) |

Every live row is covered by the API's integration tests (`apps/api/test/*.e2e-spec.ts`). `admin-contract.e2e-spec.ts` parses `apps/web/src/lib/api/admin/*.ts` and fails if an admin response is missing a field the web type requires.

Everything in this contract is now live. Interactive docs for every route: `/api/docs` (Swagger; on in development, and in production when `SWAGGER_ENABLED=true`).

---

## 1. Posts

### Post fields migration (important)

The `Post` schema only has `type: text | image | event | alert` and one `content` string. The frontend needs more fields, so today it stores them **inside `content`** behind a JSON prefix. This data is real and already in the database:

```
<!--mh:{"category":"alert","alertCategory":"power","urgent":true}-->
Light has been out on Admiralty Way since 6am…
```

Older event posts use `<!--event:{"date":"…","location":"…"}-->`. Both are decoded in `apps/web/src/lib/api/post-meta.ts`.

✅ **Done (pass 1).** These are first-class fields on `Post`, returned on every read. Migration `003-posts-first-class-fields` parsed existing prefixes (`pnpm --filter @myhoodora/api migrate`). `POST /posts` accepts either the fields below or the legacy encoded `content`. `content` is still returned (with the prefix) for older clients. `message` is limited to 8,192 characters and `mediaUrls` to 10 https URLs (Nextdoor's limits).

| Field | Type | Notes |
| --- | --- | --- |
| `category` | `"general" \| "recommendation" \| "for_sale" \| "alert" \| "event" \| "lost_found" \| "thanks" \| "poll"` | What the neighbour picked in the composer. Filterable. |
| `alertCategory` | `"security" \| "power" \| "water" \| "flooding" \| "traffic" \| "fire" \| "scam" \| "other"` | Required when `category = alert`. |
| `urgent` | `boolean` | Urgent alerts show an app-wide red banner for 2 h. Consider rate-limiting per user. |
| `eventDate` | ISO datetime | Required when `category = event`. |
| `eventLocation` | `string` | Required when `category = event`. |
| `thankedName` | `string` | Required when `category = thanks`. |
| `priceNaira` | `number \| null` | `for_sale` posts; `null` = free. |
| `poll` | `{ options: { id, text }[]; closesAt: ISO }` | Required when `category = poll`. 2–4 options, each 1–60 chars and unique. Durations offered: 1, 3 or 7 days. The question is the post `message`. |
| `visibility` | `"neighbourhood" \| "nearby" \| "anyone"` | Default `neighbourhood`. **Immutable after create.** Only `anyone` posts may be publicly previewable. |
| `location` | `{ lat, lng, label? }` (optional, alerts only) | For alert pins on the Alerts map. Must be within 5 km of the neighbourhood's centre (or twice its radius, if larger), else `400`; rounded to 4 decimal places (about 10 m). `label` (≤ 120) is the place in words. Returned on alert posts as `location: { lat, lng, label? }` (2026-10-28). |
| `commentCount` | `number` | Denormalised, returned on list/get. |
| `myReaction` | `ReactionType \| null` | Viewer-relative. |
| `reactionCounts` | `Partial<Record<ReactionType, number>>` | For showing the top reactions. |
| `reactionTotal` | `number` | Sum of `reactionCounts`. |
| `author` | `{ uid, displayName, photoURL?, neighborhoodName? }` | Embedded (no N+1). |
| `activeUntil` · `resolvedAt` | ISO · ISO \| null | Alerts only. See Alert lifecycle. |
| `likes` | `string[]` | **Deprecated**, always `[]`. Use `reactionTotal` / `myReaction`. |

`lib/api/posts.ts` (`hydratePost`) reads the fields directly when present.

Feed query (all optional): `limit` 1–50 (default 10; larger values get a 400), `before=<ISO createdAt>` cursor, `category`, and `since=<ISO>`. `skip` still works (≤ 1000) but is deprecated. Asking for another Hood's feed returns 404.

### `GET /posts/:id` ✅
Returns a `Post` (same shape as the list). 404 if deleted, removed by staff, from someone you blocked, or outside the caller's neighbourhood. Malformed ids return 400.

**Later, for link previews:** a public variant that returns `{ message snippet, first image, neighbourhood name }` only for `visibility = anyone`. The page uses it in `generateMetadata` so links shared on WhatsApp show the real post.

### The post menu: save, notifications, share, edit ✅
Every `Post` also carries `saved`, `following`, `shareCount` and `editedAt` (null if never edited).

- `PUT /posts/:id/save` · `DELETE /posts/:id/save` → `{ saved }`. Repeat-safe. Any post you can read; unsaving works even once it's gone.
- `GET /posts/saved?limit&before` → `Post[]` plus `savedAt` each, newest saved first. Page with `before` = the last `savedAt`. Posts that are deleted, removed, from someone blocked or outside your neighbourhoods are left out.
- `PUT /posts/:id/follow` body `{ on: boolean }` → `{ following }`. `on: true` follows: you're told when someone comments (bundled per post while unread: "Ada and Bola commented on a post you follow"). `on: false` mutes: nothing more from this post, even as its author or when someone answers you. With no choice made, the author hears about comments and people hear about replies to them.
- `POST /posts/:id/share` → `{ shareCount }`. Call it when someone shares; each neighbour counts once however often they share.
- `PATCH /posts/:id` body `{ message }` → `Post`. Author only (403 otherwise); 1 to 8,192 characters. Only the text changes: kind, photos, event details stay. Sets `editedAt` (unchanged text isn't an edit). The earlier text is kept for moderators (the report's content shows `earlierVersions`), never sent to clients.

### Link preview cards (2026-12-17) ✅
The first link in a post gets a card, as on Facebook and WhatsApp: the page's picture, the site, the title and a line of description.

- **`Post.linkPreview`**: `LinkPreview` (`@myhoodora/api-contract/links`) = `{ url, site, siteName?, title, description?, image? }`. `site` is the link's host without `www.` and is always shown, so people see where a link goes. `image` is https only. Absent when the text has no link, the page gave nothing to show, the post has photos or video, the author removed it, or the site is blocked.
- **The composer**: `GET /links/preview?url=` (`content.create`, 30 a minute) → `{ preview: LinkPreview | null }`. Ask once typing settles (the apps wait 600 ms) and show the card with a ✕. A post sent with `linkPreview: false` on `POST /posts` gets no card. Polls and posts with photos show none.
- **Never waits**: `POST /posts` uses the card when the page is already known, which is the usual case because the composer asked for it. Otherwise the post is created at once and the card is added a moment later, then a `post.updated` event is sent.
- **The author changes their mind**: `PATCH /posts/:id { linkPreview: false }` removes the card (the link stays in the text; not shown as edited), `{ linkPreview: true }` brings it back. A removed card stays removed through edits of the text. Editing the link away removes the card; a new first link gets a new one.
- **How it's fetched** (`apps/api/src/links`, a `LinkPageFetcher` port with `SafeHttpPageFetcher` as its adapter). The server fetches, never the reader's phone:
  - https only, on the standard port; an http link is tried as https;
  - every address the name resolves to must be public, checked at connect time, so this machine, private networks and the cloud metadata service are refused, including after a redirect or a DNS change;
  - at most 4 redirects, 5 seconds and 2 MB, HTML only, no cookies;
  - only the page's `<head>` is read: Open Graph, then Twitter tags, then `<title>` and the description.
- **Cached** in `link_previews` for 7 days (an hour when the page gave nothing), keyed without `#…` and tracking parameters (`utm_*`, `fbclid`…), so a link posted by a hundred people is fetched once.
- Some sites refuse servers (for example Jumia's Cloudflare): those links get no card, and the link in the text still works.

### `PUT /posts/:id/reaction` · `DELETE /posts/:id/reaction` ✅
Body `{ type: "like" | "helpful" | "agree" | "haha" | "wow" | "sad" }`, returns the updated `Post`.

There's deliberately **no "angry"**, matching Nextdoor. A user has at most one reaction per post, and PUT replaces it.

Today the frontend toggles `PATCH /posts/:id/like` and remembers the type locally.

### Polls ✅

One question, 2–4 options, **one anonymous vote per neighbour**. Results show after you vote or when the poll closes. **While the poll is open a neighbour can change their vote (tap another option) or remove it (tap their choice again).** This is a product decision, 2026-09-28; Nextdoor votes are final.

```ts
interface PollResults {
  postId;
  counts: Record<optionId, number>;
  total: number;
  myVote: optionId | null;   // viewer-relative
  closed: boolean;           // now >= closesAt
}
```

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/posts/:id/poll` | — | `PollResults` |
| PUT | `/posts/:id/poll/vote` | `{ optionId }` | `PollResults`. Casts **or changes** the caller's vote (upsert) · **410** if closed · **400** for an unknown option |
| DELETE | `/posts/:id/poll/vote` | — | `PollResults` with `myVote: null` · **410** if closed · idempotent |

**Anonymity:**
- Store votes as `(postId, uid, optionId)` with a unique `(postId, uid)` constraint. Changing a vote updates that row; removing deletes it.
- **Never** expose who voted for what, not even to the post author.
- Consider embedding `pollResults` on the post in feed responses to avoid one request per poll card.

Mock reference: `apps/web/src/lib/api/polls.ts`.

### Alert lifecycle ✅

Alerts must not pile up into a wall. The model follows Nextdoor's green/yellow/red levels, Citizen's incident resolution, and the usual alert-fatigue rules (group, merge duplicates, expire). The frontend implements it in `apps/web/src/features/alerts/lifecycle.ts`. Move these rules server-side:

| State | Rule | UI |
| --- | --- | --- |
| **urgent** (red) | `urgent: true` and under 2 h old and not resolved | One red strip across the app. Several urgent alerts share **one** strip ("2 urgent alerts · Fire · Security"). Dismissible per session; a new urgent alert shows it again. |
| **active** (yellow) | Within its type's active window and not resolved | Summarised in one "N active alerts" card at the top of the feed, **grouped by type** ("Power · 3 reports"). In "All" they appear only in that card, not also as full posts. Shown in full under the "Alerts" chip and on the Alerts page. Counted in badges. |
| **resolved** | Author (or a lead) marked it over | Green "Resolved" tag. Moves to "Earlier this week". |
| **ended** | Active window passed | Grey "Ended" tag. Moves to "Earlier this week". |
| history | Older than 7 days | Leaves the Alerts page (still in the feed history), matching Nextdoor's 7-day map. |

**Active windows:** traffic 3 h · fire 6 h · security 12 h · power 12 h · flooding 24 h · water 24 h · other 24 h · scam 7 days.

**API asks:**
- Return `activeUntil` (ISO) and `resolvedAt` (ISO or null) on alert posts, computed with the windows above, so web and mobile agree.
- `PATCH /posts/:id/alert { resolved: true }` → `{ resolvedAt }`. Author, neighbourhood lead or admin only; 403 otherwise.
- `GET /posts/neighborhood/:id?category=alert&since=<7 days ago>` for the Alerts page. Today it only sees loaded feed pages.
- **Rate-limit urgent alerts**, e.g. 1 per user per 6 h, to protect the red state. Consider requiring verification for urgent alerts.
- **Notifications:** bundle alerts of the same type within 30 minutes into one notification ("3 power updates"). Push urgent alerts immediately. Put everything else into the bundle or digest per the user's preferences. Preview implementation: `lib/api/notifications.ts`.
- **Later:** merge reports of the same incident (same type, within ~500 m and ~30 min) into one incident with updates, as Citizen does.

---

## 2. Comments ✅

```ts
interface Comment {
  _id; postId; authorUid; content; createdAt; likes: string[];
  parentId?; replyToUid?;          // a reply: its top-level comment, and whom it answers
  likeCount; replyCount; liked;    // liked = you like it
  deleted?: true;                  // threaded view only: a deleted comment kept because it has replies (no author, no words)
}
```

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/posts/:id/comments?before&limit` | — | `Comment[]`: the newest page (up to 500), oldest first, replies included as plain comments. `before=<comment id>` gives the page before it (§26). What app builds before the comments sheet use. |
| GET | `/posts/:id/comments?thread=root&sort=top\|newest\|oldest&offset&limit` | — | Threaded view: top-level comments only (default `sort=top`: replies count ×3, likes ×2, then newest). `limit` up to 100, default 20; a full page means there may be more |
| GET | `/posts/:id/comments?thread=<comment id>&offset&limit` | — | That comment's replies, oldest first |
| POST | `/posts/:id/comments` | `{ content, parentId?, clientId? }` | `Comment`. `parentId` makes it a reply (a reply to a reply joins the same thread). Same `clientId` again (8–64 of `A-Za-z0-9_-`) returns the first comment instead of a second |
| PUT / DELETE | `/comments/:id/like` | — | `{ likeCount, liked }`. One like per neighbour; repeating is harmless. Home Hood only, like reactions |
| DELETE | `/comments/:id` | — | 204 (author, or neighbourhood lead/admin) |

Every comment and reply moves `post.commentCount`. Notifications: the post's author ("commented on your post", or "replied to a comment on your post"); the person answered and the thread's starter ("replied to your comment"); a comment's author when it's liked (grouped: "Tunde and 2 others liked your comment").

---

## 3. Public profiles ✅

`GET /users/:uid/public` returns:

```ts
interface PublicProfile {
  uid; displayName; photoURL?;
  neighborhoodName?;      // name only, never the address
  neighbourSince?;        // ISO date verified in this neighbourhood
  bio?;
  verified: boolean;
  kind?: "neighbour" | "organisation" | "team";  // organisation: e.g. residents' association; team: the Hood Team (§37)
  badge?: AvatarBadge;    // Hood Builder mascot + streak ring (§42); absent when badges are switched off
}
```

**Privacy:**
- Never return email, phone, exact address or coordinates.
- Return 404 for users outside the caller's neighbourhood and nearby ones.

Also consider embedding a small `author: { uid, displayName, photoURL, neighborhoodName }` object on posts and comments, to avoid N+1 lookups in the feed.

Profile editing needs `bio` (≤ 160 chars) and `photoURL` on `PATCH /users/me`. See §10.

---

## 4. For Sale & Free ✅

```ts
interface Listing {
  _id; sellerUid; neighborhoodId;
  title;                    // 3–80 chars
  description;              // ≤1500
  priceNaira: number | null;  // null = free
  negotiable: boolean;      // false when free
  category: "furniture" | "electronics" | "home_appliances" | "fashion" | "kids" | "books" | "vehicles" | "other";
  condition: "new" | "like_new" | "good" | "fair";
  photos: string[];         // URLs (Firebase Storage today)
  status: "available" | "pending" | "sold";
  createdAt;
}
```

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/listings?neighborhoodId&category&free=true&seller=<uid>` | Newest first. Exclude `sold`, except the caller's own. |
| GET | `/listings/:id` | |
| POST | `/listings` | Body = `Listing` minus server fields, plus `neighborhoodId`. Seller from token. |
| PATCH | `/listings/:id` | `{ status }` (seller only). |
| DELETE | `/listings/:id` | Seller only. |

---

## 5. Chat (in-app messaging) ✅

```ts
interface Conversation {
  _id; participantUids: string[];
  context?: { type: "listing"; id; title; photo?; priceNaira: number | null };
  lastMessage?: { body; senderUid; createdAt };
  unreadCount: number;      // viewer-relative
  updatedAt;
}
interface Message { _id; conversationId; senderUid; body; createdAt }
```

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/conversations` | Caller's threads, newest activity first. |
| POST | `/conversations` | `{ recipientUid, context? }`. **Idempotent**: return the existing thread for the same pair + `context.id`. |
| GET | `/conversations/:id` | Participant only. |
| GET | `/conversations/:id/messages?before&limit` | The newest page (up to 500), oldest first. **Marks the thread as read for the caller.** `before=<message id>` gives the page before it and marks nothing read (§26) |
| POST | `/conversations/:id/messages` | `{ body }` (1–2000 chars). Creates a `message` notification. |
| GET | `/conversations/unread-count` (nice-to-have) | For the header badge. |

**Flows the UI already implements:**
- "Message seller" on a listing creates or reuses a thread with listing context, pre-filling "Hi Ada, is the “…” still available?".
- "Message" on a profile creates or reuses a direct thread.

**Real-time:** live over SSE (§19). New messages and read receipts arrive as `chat.message` / `chat.read`; `ConversationView.readBy[]` carries each member's `lastReadAt` for "Seen".

**Added 2026-10-28 (additive; older clients unaffected):**

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/conversations/:id/messages` | Now `{ body?, photos? }`: text (0–2000) and/or up to 4 photos. Photos must be ones the sender uploaded with `POST /media` purpose `message` (links and other people's files are refused, 400). A photo-only message has `body: ""`; the inbox preview reads "📷 Photo". `Message.photos?: string[]`. |
| GET | `/conversations?archived=true` | Only the ones you archived. Without it, archived ones are left out. |
| PUT | `/conversations/:id/archive` | `{ archived }` → 204. For you only. A new message in it un-archives it for everyone. |
| PUT | `/conversations/:id/mute` | `{ for: "8h" \| "1w" \| "always" \| "off" }` → `{ mutedUntil }`. No notifications from it meanwhile; unread still counts. |
| DELETE | `/conversations/:id` | Delete for you (204): it leaves your inbox and its messages so far are hidden from you; the other person keeps everything. A new message brings it back with only what's new. |

`Conversation` gains viewer-relative `archived` and `mutedUntil?`. Media purpose `message` is photos only, for anyone who may send messages, and kept while a message uses it.

**Safety:** block and report (`POST /reports` with `targetType: "message"`, `targetId: conversationId`), and rate-limit new threads per user per day. Only the two people in a conversation can report it, and the report is about the other one (§26).


### Reply, react, edit, delete for everyone (2026-10-28)

| Route | |
| --- | --- |
| `POST /conversations/:id/messages` | Adds `replyTo` (a message id in the same conversation, else `400`). The response and the thread carry `replyTo: { _id, senderUid, body (≤ 140), photo, deleted }`. |
| `PUT /conversations/:id/messages/:messageId/reaction` | `{ emoji }`: one emoji (pictographs with skin tones, joiners, flags, keycaps; ≤ 16 chars; never words, `400`), replacing yours; `{ emoji: null }` takes it back. The sender is notified ("Ada reacted 👍 to your message", grouped per message) unless they muted the chat. `410` on a deleted message. |
| `PATCH /conversations/:id/messages/:messageId` | `{ body }`: your own message's words, within 15 minutes (`403` after, for someone else's, or for a forwarded one). Sets `editedAt`. |
| `DELETE /conversations/:id/messages/:messageId` | Delete for everyone: your own, within 2 days and 12 hours (WhatsApp's limit, since 2026-10-28; it was an hour), whether or not it was seen (`403` after). Returns it with `deleted: true`, empty `body` and no photos or reactions; the inbox preview becomes "🚫 This message was deleted". What it said is kept out of every response, for a report about the conversation. |
| `PUT /conversations/:id/messages/:messageId/hidden` | Delete for me (204): any message in the chat, yours or theirs, deleted or not, is gone for you only; the other person keeps it. It leaves your thread, your pinned bar, and, when it was the latest, your inbox line, which shows the message before it until something new arrives. |
| `POST /conversations/:id/messages/:messageId/forward` | `{ conversationIds?, recipientUids? }`: up to 5 in all (`400` for none or more). By neighbour, your chat with them is opened as `POST /conversations` would (same privacy and daily limits). It arrives as yours, with its words and photos (not a reply's quote), marked `forwarded: true`; after 5 hops also `forwardedManyTimes: true`, and such a message goes to one chat at a time (`400`). `410` on a deleted message. `201` with `{ sent: conversationIds, failed: [{ target, message }] }`: each chat succeeds or fails on its own (a block, a closed chat). Throttled to 20 a minute. |
| `PUT /conversations/:id/pin` | `{ pinned }`: pin the chat to the top of your inbox (or unpin). Only you see it. Up to 3; a fourth is `409` ("You can pin up to 3 chats. Unpin one first."). `GET /conversations` lists pinned chats first, most recently pinned on top. |
| `PUT /conversations/:id/messages/:messageId/pin` | `{ for: "24h" \| "7d" \| "30d" }`: pin a message for everyone in the chat. Up to 3; a fourth replaces the oldest. Pinning one again resets its length. `410` on a deleted message. Returns the conversation. |
| `DELETE /conversations/:id/messages/:messageId/pin` | Unpin it for everyone. Returns the conversation. |

Messages now carry `reactions?: { emoji, uids[] }[]` (most first), `editedAt?`, `deleted?`, `forwarded?` and `forwardedManyTimes?`. Conversations carry `pinned` (yours) and `pins?: { messageId, by, until, senderUid, body, photo }[]` (current, newest first; a deleted message or one cleared from your history drops out). Every change, pins included, is announced as `chat.message`, so open threads refetch.

### Message requests and group chats (2026-10-29)

**Requests.** A new direct chat that isn't about a listing, from someone the recipient has never written to (in any chat the two share), starts as a **request** for the recipient. It isn't in their inbox (`GET /conversations`) or archive, isn't counted in their unread total, sends one quiet notification ("Ada wants to message you") for its first message only, and opening it doesn't mark it read, so the sender sees no "Seen". The sender's side is an ordinary chat.

| Route | |
| --- | --- |
| `GET /conversations?requests=true` | Only your requests. Each carries viewer-relative `request: true`. |
| `GET /conversations/unread-count` | Now `{ count, requests }`: unread in your inbox, and requests waiting. |
| `PUT /conversations/:id/request` | Accept: into your inbox, marked read; "Seen" from now on. Replying accepts too. |
| `DELETE /conversations/:id` | On a request: it leaves your requests (it comes back if they write again). Block with the usual block route. |

**Group chats.** `Conversation.kind` is `"direct"` (absent on older data) or `"group"`, with `title`, `admins[]` and, for a community Group's own chat, `groupId`. Up to 50 people. Messages may carry `system: { type, actor, targets? }`: a notice ("Ada added Bola"), with its words in `body`; it can't be reacted to, edited, pinned or forwarded (`400`), only deleted for you. `lastMessage.system` marks a notice in the inbox line. Blocking someone doesn't take you out of a group with them.

| Route | |
| --- | --- |
| `POST /conversations/groups` | `{ title (1–60), memberUids (1–49) }` → the group; you're its admin. Each person must exist, not have blocked you (nor you them) and accept messages from you (their messaging preference), else `403` naming them. Counts toward the 20 new chats a day. |
| `POST /conversations/for-group/:groupId` | A community Group's chat, for its members (`403` otherwise), made the first time. Each open adds people who joined the Group since (they see messages from then on) and drops those who left; someone who left the Group gets `404` from the chat. |
| `PATCH /conversations/:id` | `{ title }`: rename (admins). |
| `POST /conversations/:id/members` | `{ uids }`: add (admins; not for a community Group's chat, whose members follow the Group). New members see messages from then on. |
| `DELETE /conversations/:id/members/:uid` | Remove someone (admins). |
| `PUT /conversations/:id/admins/:uid` | `{ admin }`: make or dismiss an admin (admins). A group keeps at least one. |
| `POST /conversations/:id/leave` | Leave (204). If you were the last admin, whoever has been in it longest becomes admin. |

In a group, every other member gets each message, its unread count and a notification ("Ada in Road 4"), unless they muted it; typing shows to all.

---

## 6. Notifications ✅

```ts
interface AppNotification {
  _id;
  type: "alert" | "comment" | "reaction" | "message" | "event" | "group" | "verification";
  actorUid?; title; body?;
  href: string;             // in-app route, e.g. /p/<id>, /inbox/<id>
  createdAt; read: boolean;
  actors?: { uid; displayName; photoURL? }[];  // GET only: the people behind it, latest first, up to 3
  actorCount?: number;      // GET only: how many people in all, when more than one
  preview?: { image: string }; // GET only: the linked post's first photo (never a video)
}
```

Grouped rows (same `groupKey`, still unread) remember everyone behind them, so `GET /notifications` says "Tunde and 2 others reacted to your post" (or "Tunde and Ada …" for two) and sends their faces. Rows written before this change have only `actorUid`; they come back with one actor and no count. All three fields are optional: older clients ignore them.

| Method | Path |
| --- | --- |
| GET | `/notifications` (newest first; paginate later) |
| PATCH | `/notifications/:id` `{ read: true }` |
| POST | `/notifications/read-all` |

**Generate on:**
- alert posted in my neighbourhood (not by me)
- comment on my post
- reaction on my post (batch these)
- new message
- RSVP to my event
- group request approved
- verification status change

Preview behaviour (derived client-side) is in `lib/api/notifications.ts`.

**Later:**
- `GET/PUT /users/me/notification-preferences`: per category, one of `push | email | digest | off`. Urgent alerts default to push.
- Push via FCM.

---

## 7. Events RSVP ✅

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/posts/:id/rsvp` | — | `{ postId, goingCount, interestedCount, myStatus: "going" \| "interested" \| null }` |
| PUT | `/posts/:id/rsvp` | `{ status }` | same |
| DELETE | `/posts/:id/rsvp` | — | same |

Only for `category = event` posts. Notify the host on "going".

---

## 8. Groups ✅

Modelled on Nextdoor's groups: see "How groups are created on Nextdoor" in `product/nextdoor-research.md`. Mock reference with every rule enforced: `apps/web/src/lib/api/groups.ts`. Tests: `groups.test.ts`.

```ts
interface Group {
  _id; name; description;
  privacy: "open" | "private";
  category: "safety" | "estate" | "parents" | "hobbies" | "business" | "other";
  boundary: "neighbourhood" | "nearby" | "city";   // who can FIND it in their Groups list
  coverPhoto?: string;
  memberCount; neighborhoodId; createdBy; createdAt;
  official: boolean;                                 // created by an organisation account (estate/RA)
  membership: "member" | "requested" | "none";       // viewer-relative
  isAdmin: boolean;                                  // viewer-relative
}
interface GroupMember { uid; role: "admin" | "member"; joinedAt; displayName; photoURL? }   // name + photo since 2026-10-28
interface GroupJoinRequest { uid; requestedAt; displayName; photoURL? }
interface GroupPost { _id; groupId; authorUid; author: { uid; displayName; photoURL? }; content; createdAt }
```

### Create & edit
| Method | Path | Body | Rules |
| --- | --- | --- | --- |
| POST | `/groups` | `{ name (3–60), description (10–500), category, privacy, boundary, coverPhoto?, neighborhoodId }` | **Verified neighbours only** (not business pages). The creator becomes the first **admin**. 409 if the name already exists in the neighbourhood (case-insensitive). **429 past 3 groups per user per 24 h.** |
| PATCH | `/groups/:id` | any create field | Admins only. Switching private → open **approves all pending requests**. |
| DELETE | `/groups/:id` | — | Admins only. **409 if any other member has posted** (Nextdoor rule). Otherwise deletes the group and its posts. |

### Browse & join
| Method | Path | Notes |
| --- | --- | --- |
| GET | `/groups?neighborhoodId` | Groups whose **boundary** includes the caller: `neighbourhood` = same neighbourhood; `nearby` = same + adjacent; `city` = same city. Official groups first, then by size. |
| GET | `/groups/:id` | |
| POST | `/groups/:id/join` | `{ inviteToken? }` → `{ membership }`. Open group or valid invite: `member`. Private without invite: `requested` (notify admins). |
| DELETE | `/groups/:id/membership` | Leave, or cancel a request. **409 for the last admin while other members remain** ("make someone else admin first"). |

### Invites
| Method | Path | Notes |
| --- | --- | --- |
| POST | `/groups/:id/invite-link` | `{ url }` = `/g/:id?invite=<token>`. Signed and revocable. Any member for open groups; **admins only for private**. A valid token joins private groups without approval. |
| POST | `/groups/:id/invites` | `{ uids: string[] }`. Sends an in-app and push invite to each neighbour. |
| GET | `/users/search?q&skip&limit&messageable` | Verified neighbours in the caller's Hood, A to Z, or by name. `limit` up to 50; `skip` for the next page. `messageable=true` leaves out people whose privacy setting wouldn't let this neighbour write to them. Blocks apply. Group invites, and the list when starting a chat. |

### Admin tools
| Method | Path | Notes |
| --- | --- | --- |
| GET | `/groups/:id/members` | Members; admins first. Private groups: members only. |
| GET | `/groups/:id/requests` | Admins only. |
| POST | `/groups/:id/requests/:uid/approve` | Admins. Adds member and notifies them. |
| POST | `/groups/:id/requests/:uid/decline` | Admins. **Not** notified with a reason. |
| DELETE | `/groups/:id/members/:uid` | `{ reason? }`. Admins. The removed neighbour is notified, including the reason. |
| PATCH | `/groups/:id/members/:uid` | `{ role }`. Admins. **409 if it would leave zero admins.** |
| GET/POST | `/groups/:id/posts` | Members only for private groups. |
| DELETE | `/groups/:id/posts/:postId` | Author or any group admin. |

**Moderation:** community guidelines apply inside groups. Group admins moderate their own group. Reports from inside groups still go to `POST /reports` for neighbourhood leads and admins.

---

## 9. Reports ✅

`POST /reports` with this body:

```ts
{
  targetType: "post" | "comment" | "listing" | "message",
  targetId,
  reason: "spam" | "harassment" | "child_safety" | "misinformation" | "scam" | "not_local" | "other",
  details?
}
```

Returns 204. Reports are private and never reveal the reporter. They feed the admin/lead review queue (Nextdoor model: volunteer Neighbourhood Leads vote on reported content).

---

## 10. Settings ✅

Built at `/settings/*` (Profile, Account, Neighbourhood, Notifications, Privacy & blocking, Feedback, Deactivate). Nextdoor was the reference: see `product/nextdoor-research.md`. Mock reference: `apps/web/src/lib/api/settings.ts`.

### Profile: `PATCH /users/me`
Add `bio?: string` (≤ 160) and `photoURL?: string` alongside the existing `displayName`. Return the updated profile.

### Preferences: `GET /users/me/preferences` · `PATCH /users/me/preferences`
PATCH deep-merges and returns the full object. Defaults are in `DEFAULT_PREFERENCES`.

```ts
interface Preferences {
  notifications: Record<
    "urgent_alerts" | "alerts" | "comments" | "messages" | "events" | "for_sale" | "groups" | "streaks",
    { push: boolean; email: boolean }
  >;
  digest: "daily" | "weekly" | "off";
  privacy: {
    profileVisibility: "neighbourhood" | "nearby";          // who sees full profile
    messaging: "neighbourhood" | "contacts" | "nobody";      // who can start a DM
    showNeighbourSince: boolean;
  };
}
```

**Enforce server-side:**
- `messaging`: `POST /conversations` returns 403 when the recipient doesn't allow the caller. "contacts" means the recipient has messaged them before.
- `profileVisibility`: `GET /users/:uid/public` omits `bio` and `neighbourSince` for callers outside the allowed scope.
- The notification sender checks these preferences before sending push or email.

**What each switch really does today** (settings show only these; the list is `NOTIFICATION_CATEGORIES` in `@myhoodora/api-contract/settings`):
- Push goes to the phone app only; the web has no push. Urgent alerts' push is always on (shown as "Always on").
- Push: urgent and other alerts, comments and reactions (your posts and posts you follow), messages and requests, events (RSVPs to yours, reminders for ones you're going to, and a new event in your Hood, at most one a day), For Sale & Free (something free in your Hood, at most one a day), groups, the 18:00 streak nudge.
- Email (since 2026-12-17, §58): urgent alerts you haven't seen in the app (`urgent_alerts.email`), a message still unread after 30 minutes (`messages.email`), event reminders (`events.email`). The other email flags are kept in the object but nothing sends them, so settings don't show them. Comments and group activity reach email through the digest.
- `digest`: daily (default), weekly (Mondays) or off (§58). Offered in settings only while an admin has the digest switched on (`emails.digest` in `GET /app-config`).
- A new post doesn't notify the Hood, except alerts, and new events and free things for the neighbours who turned those pushes on.

### Links in what people write
Posts, comments, messages, listing and group descriptions: links are found on the web and in the app with the same rules (`@myhoodora/api-contract/links`): `https://…`, `www.…` and bare names with a common ending (`lagosfoods.ng`). Emails, abbreviations, file names, other schemes and links with a password are left as text. Only http(s) links are made. "See more" never cuts a link in half. Web links open in a new tab with `rel="noopener noreferrer nofollow ugc"`; the app opens them in the in-app browser.

### Blocking
| Method | Path | Notes |
| --- | --- | --- |
| GET | `/users/me/blocks` | `string[]` of blocked uids |
| POST | `/users/me/blocks` | `{ uid }`; idempotent |
| DELETE | `/users/me/blocks/:uid` | |

**Effects, enforced both ways:**
- Neither party sees the other's posts or comments in lists.
- Neither can start a conversation (403).
- The blocked person is never notified.

The frontend already hides blocked authors client-side as a fallback.

### Age check: `POST /users/me/age` ✅
Body `{ birthDate: "YYYY" }`, or `"YYYY-MM-DD"` when the year alone can't settle it: born exactly 18 years ago (Lagos calendar), when it depends on whether the birthday has passed. A bare year then answers `400` "Enter your full date of birth". A full date is always accepted. Once per account, before onboarding, however they signed up (docs/compliance/ndpa.md §1). `Me` carries `ageConfirmed: boolean`; while it is `false` clients show the age check before anything else (web `/confirm-age`, app `needsAgeCheck` phase), and the API refuses onboarding, location checks and hood requests (`403`) and grants no member capabilities beyond `profile.manage` (staff keep theirs). `AGE_CHECK_REQUIRED=false` lifts the server side.

- 18 or over (counted on the Lagos calendar): `200 { adult: true, profile: Me }`. Stores `ageConfirmedAt` and `ageAssurance: "self_declared_dob"`, **never the year or the date**. Asked again afterwards: same answer, nothing changes.
- Under 18: `200 { adult: false }`. The account is closed at once: content hidden, Firebase sign-in disabled, sessions revoked, `deletionDueAt` set and a purge queued now (no 30 days; still needs `DATA_DELETION_MODE=live`). `GET /users/me` then answers `410` and never restores it. Audited as `account_closed_under_age`.
- Not a real date, in the future, or over 120 years: `400`. Closed account: `410`. Throttled to 10 an hour.

### Deactivate or delete: `POST /users/me/deactivate`, `POST /users/me/reactivate`
Two ways to leave, as on Nextdoor (decided 3 November 2026). Body `{ reason, details?, mode? }`, where `reason` is one of `moved | not_useful | privacy | too_many_notifications | negative | few_neighbours | duplicate | other` (Nextdoor's list) and `mode` is:

- `deactivate`: **take a break.** Closed until they reactivate, with no end date and nothing deleted.
- `delete`: **delete for good.** Closed now, `deletionDueAt` set 7 days on (`DELETION_GRACE_MS`), then purged (§27). Asking again never puts the date off. Deactivating instead cancels the deletion.
- Left out (app builds from before the choice): `delete`, in **30** days, as that copy promised. Migration `005-users-deletion-dates` gave accounts closed before 3 November their 30-day date.

Either way, at once: ✅ profile, posts and listings hidden from neighbours (staff still see them; what they wrote in other people's threads, groups and conversations stays, under "Former neighbour" with no photo); ✅ emails and pushes stop; ✅ every session revoked.

**Signing in doesn't reopen it** (as on Nextdoor). `GET /users/me` answers `200` with `closure: { kind: "deactivated", since } | { kind: "deleting", since, deleteAt }`; clients show "Welcome back" (web `/welcome-back`, app `closed` phase), and every other route answers `403` "This account is deactivated…" until they choose. `POST /users/me/reactivate` → `Me` reopens it, or cancels the deletion. `410` once deleted, past `deleteAt` with deletion live, or closed as under 18. Throttled to 10 an hour.

Purge (§27) also removes hood requests, support conversations started signed in, ad views/clicks/hides and email delivery records, and unlinks business pages they managed (November 2026). It runs only with `DATA_DELETION_MODE=live`; the default, `dry-run`, deletes nothing.

**The same email address** belongs to the closed account until it's purged: signing up with it again (on any device) answers "an account with this email already exists", and logging in with it offers "Welcome back". After the purge the Firebase sign-in is gone, so the address is free for a new account. An under-18 closure disables the sign-in at once, and frees the address after its purge.

### Feedback: `POST /feedback`
Body `{ kind: "idea" | "problem" | "praise" | "other", message (5–2000), path? }`. Goes to the team's inbox or admin queue.

### Reports (addition)
`targetType` now also accepts `"user"`, from the profile page's "Report" option.

---

## 11. Business Pages ✅

Public sign-up at `/business/get-started` (no personal account needed yet), modelled on Nextdoor's "Claim your free Business Page". Mock reference: `apps/web/src/lib/api/business.ts`.

`POST /business-pages/applications` → `{ id, status: "pending_review" }`

```ts
interface BusinessApplication {
  businessName: string;          // 2–80
  category: "home_services" | "food" | "retail" | "beauty" | "education" | "property" | "health" | "other";
  description: string;           // 20–300, shown on the page
  areasServed: string[];         // ≥1 neighbourhood names from coverage
  address?: string;              // only if customers visit
  contactName: string;
  phone: string;                 // normalised E.164 Nigerian mobile, e.g. +2348031234567
  email: string;
  cacNumber?: string;            // RC… or BN…, optional (sole traders welcome)
  wantsAdsUpdates: boolean;      // Local Ads waitlist
}
```

**Backend flow:**
1. Store as `pending_review`.
2. Verify the phone by OTP. If a CAC number is given, check it (CAC public search) to award the verified-business badge.
3. Email a link to claim the page, linking it to a myHoodora account.

Rate-limit by IP and phone number.

**Later endpoints for the page itself:**
- `GET/PATCH /business-pages/:id`
- `POST /business-pages/:id/posts`: Business Posts, targeted at `areasServed`
- `POST /business-pages/:id/recommendations`: verified residents only; **never purchasable**
- Local Ads (paid, in naira)

## 11b. myHoodora AI pilot waitlist ✅

The marketing page at `/ai` advertises myHoodora AI, a sister product that turns course material into a song, a game and a video (see the myHoodora AI PRD). For now the page only collects pilot sign-ups. Mock reference: `apps/web/src/lib/api/hoodora-ai.ts`. Endpoint key: `ai.pilot`.

`POST /ai/pilot-requests` (public, no account) → `{ id, status: "waitlisted" }`

```ts
interface AiPilotRequest {
  name: string;                  // ≥2
  email: string;
  institution: string;           // school / organisation name
  institutionType: "primary" | "secondary" | "university" | "online" | "corporate" | "other";
  role?: string;                 // ≤80, e.g. "Lecturer, Biochemistry"
  subjects?: string;             // ≤300, what they'd convert first
}
```

Rate-limit by IP and email. De-duplicate on email plus institution.

## 11c. Contact & careers ✅

These are public forms on `/contact` and `/careers`. Mock reference: `apps/web/src/lib/api/company.ts`. Endpoint keys: `contact`, `careers`.

`POST /contact` → `{ id, status: "received" }`. Route the message to the right inbox by `topic`; `safety` goes to the trust team first.

```ts
interface ContactMessage {
  topic: "general" | "account" | "safety" | "business" | "press" | "partnerships" | "ai";
  name: string;
  email: string;
  message: string;               // 20–2000
  organisation?: string;         // shown for press / partnerships / business / ai
}
```

`POST /careers/talent-network` → `{ id, status: "joined" }`

```ts
interface TalentProfile {
  name: string;
  email: string;
  team: "engineering" | "design" | "community" | "growth" | "operations";
  city: string;
  link?: string;                 // https URL: LinkedIn / portfolio / GitHub
  note?: string;                 // ≤500
}
```

Open roles are static for now (`apps/web/src/lib/careers.ts`, currently empty). Later this becomes `GET /careers/roles`, or an ATS feed. Press announcements are in `apps/web/src/lib/press.ts`.

## 13. Admin API ✅

These power the admin operations platform. The design and flows are in [`archive/2026-09-29-admin-target-architecture.md`](./archive/2026-09-29-admin-target-architecture.md) (the design it was built from). The frontend is built contract-first: each service in `apps/web/src/lib/api/admin/*` calls these when its `ENDPOINTS` key (`admin.*`) is `live`, and uses the mock store otherwise.

### 13.0 Rules for every `/admin/*` route

- **Guard:** `FirebaseAuthGuard` + a new **`RolesGuard`** with `@Roles("moderator", "admin")` (or `"admin"` where marked **A**). **The backend is the only authority.**
- **Errors:** `403 { code: "forbidden" }` when the role is insufficient, and `404` when the target doesn't exist.
- **Lists** take `?q=&page=1&pageSize=25&sort=field:asc|desc` plus the filters listed below, and return:
  ```ts
  interface Page<T> { items: T[]; page: number; pageSize: number; total: number }
  ```
- **Audit log:** every mutating call writes an `AuditEvent` in the same transaction and returns the updated entity.
- **Reasons:** actions that affect a neighbour require `reason` (a preset id) + optional `note`. The author-facing notification uses the preset's public text, never the internal note.

> 🔴 **Fix now, independently:** `POST /neighborhoods` and `DELETE /neighborhoods/:id` currently have no role check. Any signed-in user can call them. Add `@Roles("admin")`.

### 13.1 Session & overview

`GET /admin/me` → `{ uid, displayName, role: "moderator" | "admin", can: Capability[] }`

```ts
type Capability =
  | "moderation.act" | "moderation.suspend" | "verification.review"
  | "hoods.manage" | "businesses.review" | "broadcasts.send"
  | "team.manage" | "settings.manage";
```

`GET /admin/overview`:

```ts
interface AdminOverview {
  attention: {
    openReports: number; urgentReports: number; oldestOpenReportAt: string | null;
    pendingVerifications: number; businessApplications: number;
    unansweredInbox: number; liveUrgentAlerts: number;
  };
  pulse: {                                  // last 7 days vs previous 7
    newNeighbours: Trend; posts: Trend; activeHoods: Trend; medianResolveHours: Trend;
  };
  recentActions: AuditEvent[];              // last 10
}
interface Trend { value: number; previous: number }
```

### 13.2 Moderation

```ts
type ReportStatus = "open" | "under_review" | "escalated" | "resolved" | "dismissed";
type ReportSeverity = "high" | "medium" | "low";   // derived: threats/discrimination/scam = high
type ReportTargetType = "post" | "comment" | "listing" | "message" | "user" | "group" | "business";

interface AdminReport {
  id: string;
  target: { type: ReportTargetType; id: string; preview: string; authorUid?: string; hoodId?: string };
  reasons: { reason: ReportReason; count: number }[];   // grouped: many neighbours can report one thing
  reporterCount: number;
  firstReportedAt: string; lastReportedAt: string;
  severity: ReportSeverity;
  status: ReportStatus;
  assignee?: { uid: string; displayName: string };
  resolution?: { action: ModerationAction; reason: string; note?: string; by: string; at: string };
}
type ModerationAction =
  | "keep" | "remove_content" | "warn_author" | "restrict_author" | "suspend_author" | "escalate";
```

| Method & path | Notes |
| --- | --- |
| `GET /admin/reports?status&type&reason&hoodId&authorUid&severity` | `status`: a `ReportStatus` or `active` (open + under_review + escalated); omitted = all. Default sort `severity:desc,firstReportedAt:asc` |
| `GET /admin/reports/:id` | Adds `target` (full content as rendered: post/comment/listing/user), `author` summary + `priorActions: AuditEvent[]`, `reporters` (**admin-only**, never shown to the author), `related: AdminReport[]`, `timeline: AuditEvent[]` |
| `POST /admin/reports/:id/claim` · `/release` | Sets or clears the assignee. `409` if already claimed by someone else |
| `POST /admin/reports/:id/actions` | `{ action, reason, note?, restrictDays? }`. `suspend_author` and `restrictDays > 7` are **A**. Resolves the report (or `escalated`). Notifies the author |
| `GET /admin/audit?actorUid&action&targetType&from&to` | Moderation history. Immutable |

```ts
interface AuditEvent {
  id: string; at: string;
  actor: { uid: string; displayName: string; role: string };
  action: ModerationAction | "verify" | "reject_verification" | "change_hood" | "reinstate"
        | "hood_create" | "hood_update" | "hood_archive" | "business_approve" | "business_reject"
        | "broadcast_send" | "role_change" | "alert_end";
  target: { type: string; id: string; label: string };
  reason?: string; note?: string;
}
```

### 13.3 Neighbours (users)

This proposes splitting today's `verificationStatus: "banned"` into two fields:

```ts
interface AdminNeighbour {
  uid: string; displayName: string; email: string; photoURL?: string;
  role: "member" | "moderator" | "admin";
  hood?: { id: string; name: string };
  verificationStatus: "unverified" | "pending_review" | "verified" | "rejected";
  accountStatus: "active" | "restricted" | "suspended";   // 🆕 replaces "banned"
  restrictedUntil?: string;
  joinedAt: string; lastActiveAt?: string;
  counts: { posts: number; reportsAgainst: number; reportsFiled: number };
}
```

| Method & path | Notes |
| --- | --- |
| `GET /admin/neighbours?q&hoodId&verification&account&role&joinedFrom&joinedTo` | |
| `GET /admin/neighbours/:uid` | Adds `location` (address **admins only**), `verificationAttempts[]`, `timeline`, `aiOperator: { granted, signedIn }` |
| `POST /admin/neighbours/:uid/ai-operator` | `team.manage` (admins and owners). Body `{ grant: boolean, reason, note? }`. Grants or revokes the myHoodoraAI operator role (contract [§5.4](./integrations/myhoodora-ai.md)); **409** when granting to someone who has already signed in to myHoodoraAI. Answers `{ granted, signedIn }`. Audited as `ai_operator_grant` / `ai_operator_revoke` |
| `GET /admin/neighbours/:uid/posts` · `/reports` | Paged |
| `POST /admin/neighbours/:uid/actions` | `{ action: "verify" \| "reject_verification" \| "change_hood" \| "warn" \| "restrict" \| "suspend" \| "reinstate", hoodId?, days?, reason, note? }`. `suspend` is **A** |
| `POST /admin/neighbours/bulk` | `{ uids, action: "verify" \| "restrict", hoodId?, reason }`, max 100 → `{ updated, results: [{ uid, ok, message? }] }`. Each neighbour is handled on their own (§26) |

### 13.4 Verification queue

`GET /admin/verification?status=pending_review|failed&hoodId` → `Page<VerificationCase>`

```ts
interface VerificationCase {
  uid: string; displayName: string; submittedAt: string;
  address: string; point: { lat: number; lng: number };
  nearestHoods: { id: string; name: string; distanceMeters: number }[];
  attempts: number; lastError?: "outside_coverage" | "low_accuracy" | "mismatch";
}
```

Approve and reject use `POST /admin/neighbours/:uid/actions` (`verify` with `hoodId`, `reject_verification` with a reason).

### 13.5 Hoods

```ts
interface AdminHood {
  id: string; name: string; city: string; country: string;
  center: { lat: number; lng: number }; radiusMeters: number;
  status: "active" | "paused" | "archived";          // 🆕 replaces isActive + hard delete
  stats: { members: number; verifiedPct: number; posts7d: number; openReports: number; growth7d: number };
  createdAt: string;
}
```

| Method & path | Notes |
| --- | --- |
| `GET /admin/hoods?q&state&city&status` | Each Hood has `city` and `state` (one of Nigeria's 36 states or `FCT`; `null` on an older Hood until migration 006 or staff set it). `state` filters by state; `q` also matches the state |
| `GET /neighborhoods/coverage` (public) | `{ total, states: [{ state, hoods, cities: [{ city, areas[] }] }] }`: every open Hood by state and city, most Hoods first. Leaves out the store reviewers' demo Hoods (`reviewDemo`). Sign-up and the Careers and Press pages show it; the built-in `COVERAGE` list is only their fallback. `coverageCities` in settings counts the same way |
| `GET /admin/hoods/places` | `{ state, city, hoods }[]`: every state and city with a Hood that isn't archived, by state then city. For the State and City filters and the New Hood form |
| `GET /admin/hoods/near?lat&lng` | `HoodFootprint[]` (`{ id, name, city, status, center, radiusMeters }`): every Hood, in any city and of any status, that a Hood centred at the point could overlap at the largest allowed radius (its circle comes within 20 km of the point). Nearest first, at most 200. Archived Hoods are included so staff can keep clear of one that may be reopened; the placement rules ignore them. For the admin map (§28) |
| `GET /admin/hoods/:id` | Adds `timeline` and a `members7d` series for the chart |
| `GET /admin/hoods/:id/members` · `/posts` · `/reports` | Paged |
| `POST /admin/hoods` **A** | `{ name, city, state, country, center, radiusMeters, description? }`. `state` is required and must be a Nigerian state (`400` otherwise). `409` when its centre is inside another Hood or its radius covers another Hood's centre. Overlapping is allowed (§28) |
| `PATCH /admin/hoods/:id` **A** | Name, `city`, `state`, `center`, radius, status, description. A new `city` is copied to the Hood's groups and to neighbours' other Hoods (`secondaryHoods`), and targeting by city (ads, prompts, Hood content) follows it. `409` when a moved centre is inside another Hood or its radius covers another Hood's centre, or when a larger radius would cover another Hood's centre (§28) |

### 13.6 Content

| Method & path | Notes |
| --- | --- |
| `GET /admin/posts?q&hoodId&category&authorUid&status=visible\|removed&reported=true&from&to` | Category covers alerts, events, polls, recommendations, general, for_sale |
| `GET /admin/posts/:id` | Post + comments (incl. removed) + reports + timeline |
| `POST /admin/posts/:id/actions` | `{ action: "remove" \| "restore", reason, note? }` |
| `POST /admin/comments/:id/actions` | Same |
| `GET /admin/alerts?hoodId&level=urgent\|active\|resolved\|ended` | Live safety alerts |
| `POST /admin/alerts/:id/actions` | `{ action: "end" \| "downgrade" \| "remove", reason }` |
| `GET /admin/groups?q&hoodId&privacy&reported` · `GET /admin/groups/:id` | |
| `POST /admin/groups/:id/actions` | `{ action: "archive" \| "restore" \| "transfer", toUid?, reason }` |
| `GET /admin/listings?q&hoodId&status=active\|sold\|removed&reported` · `GET /admin/listings/:id` | |
| `POST /admin/listings/:id/actions` | `{ action: "remove" \| "restore", reason }` |

### 13.7 Businesses

| Method & path | Notes |
| --- | --- |
| `GET /admin/businesses?tab=applications\|verified\|reported&q&category&area` | Applications come from `POST /business-pages/applications` (§11) |
| `GET /admin/businesses/:id` | Application or page, phone OTP status, CAC check result, reports, timeline |
| `POST /admin/businesses/:id/actions` **A** | `{ action: "approve" \| "request_info" \| "reject" \| "suspend" \| "reinstate", reason?, message? }`. `approve` creates the page and emails the claim link |

### 13.8 Support inbox & broadcasts

```ts
interface InboxThread {
  id: string; source: "in_app" | "contact_form" | "feedback";
  topic: string; subject: string; from: { uid?: string; name: string; email: string };
  status: "open" | "waiting" | "resolved"; priority: "low" | "normal" | "high";
  assignee?: { uid: string; displayName: string };
  messages: { from: "user" | "staff"; body: string; at: string; by?: string }[];
  createdAt: string; updatedAt: string;
}
```

| Method & path | Notes |
| --- | --- |
| `GET /admin/inbox?status&source&topic&q` · `GET /admin/inbox/:id` | Merges today's support queries, `/contact` messages (§11c) and feedback |
| `POST /admin/inbox/:id/reply` | `{ body }` → emails / notifies the neighbour |
| `PATCH /admin/inbox/:id` | `{ status?, assigneeUid?, priority? }` |
| `GET /admin/broadcasts` · `POST /admin/broadcasts` | `{ title, body, audience: { type: "all" } \| { type: "hood", hoodIds } \| { type: "user", uids }, scheduleAt? }`. `audience.all` is **A**. Returns `{ id, estimatedReach }` |
| `POST /admin/broadcasts/estimate` | Same body → `{ estimatedReach }` (for the live reach counter) |

### 13.9 Insights, team & settings

| Method & path | Notes |
| --- | --- |
| `GET /admin/insights?from&to&hoodId` | `{ signups[], verifiedFunnel{started,verified,failed}, activeByHood[], reportsByReason[], medianResolveHours[], kindnessPrompts }` (daily series) |
| `GET /admin/team` · `PATCH /admin/team/:uid` **A** | Staff list; `{ role: "member" \| "moderator" \| "admin" \| "owner" }`. Granting or revoking admin/owner needs an **owner** (`team.manage.admins`). The last owner can't step down (409). You can't change your own role (400) |
| `GET /admin/settings` · `PATCH /admin/settings` **A** | `{ reportReasons[], alertWindows{category: hours}, coverageCities[] }` (`coverageCities`: `{ state, city, hoods }[]`). `coverageCities` is derived from open Hoods (read-only; ignored on PATCH), and so are reason `label`s. `alertWindows` are 1 h–30 days and apply to new alerts |
| `GET /admin/signups?type=ai_pilot\|talent\|business_ads` | Read-only lists from §11b and §11c |

## 14. Pass-1 additions and changes (2026-09-29)

Changes the backend made while implementing this contract. The web is already updated for them.

**Roles and account state (§13.0)**
- `role`: `member < moderator < admin < owner`. Owners have every admin power plus `team.manage.admins` and `rewards.unlock` (§57). `GET /admin/me` includes it in `can`.
- `verificationStatus` (`unverified | pending_review | verified | rejected`) is separate from `accountStatus` (`active | restricted | suspended`), plus `restrictedUntil`. The old `banned` value was migrated to `accountStatus: suspended` (migration 001).
- **Suspended** accounts get `403 "This account is suspended."` on everything except `GET /users/me`, `POST /auth/session` and `POST /auth/logout-everywhere` (§24), so the app can explain what happened. **Restricted** (until `restrictedUntil`) and **unverified** neighbours can read but get 403 on posting and reacting. Unverified neighbours can still report.

**`GET /users/me`** adds `emailVerified`, `bio`, `accountStatus`, `restrictedUntil` and `createdAt`. **One account per email address** (2026-11-16, unique index on `users.email`): a first `GET /users/me` from a new Firebase uid whose address already has an account takes that account over (profile, Hood, role and settings move to the new uid; content stays under the old one; audited as `account_relink`) only when the address is confirmed for the new sign-in and the old uid no longer exists in Firebase. Otherwise `409` (unconfirmed address, or both sign-ins alive) or `503` (Firebase unreachable), and nothing changes. **`PATCH /users/me`** accepts only `displayName`, `bio` (≤ 160) and `photoURL` (https). Sending `neighborhoodId` (or any other field) is a **400**: your Hood only changes through location verification or staff.

**Neighbourhoods:** `POST /neighborhoods` and `DELETE /neighborhoods/:id` now need `hoods.manage` (admin). They were previously open to any signed-in user. `DELETE` **archives** (204); it no longer deletes. New Hoods placed over another Hood's centre get a 409 (§28; overlapping was refused until 2026-10-10).

**Email verification** (`auth.emailVerification`)
- On first sign-in (account creation) we send **one** welcome email. Password sign-ups get a verification link; Google and Apple sign-ups are marked verified immediately. No email is sent on later sign-ins.
- The link is `${APP_URL}/verify-email?token=…`. The token is 32 random bytes, stored only as a SHA-256 hash, valid 24 h and single use. Any newer link invalidates older ones.
- `POST /auth/email-verification/confirm` `{ token }` → 204. Public and throttled. Invalid, used and expired tokens all get the **same** generic 400. On success we also mark the Firebase user `emailVerified` (best-effort).
- `POST /auth/email-verification/resend` → 202. **429** after 3 links in an hour.
- The web page `/verify-email` strips the token from the address bar, sends `Referrer-Policy: no-referrer` and never sends a token twice. Email verification was a nudge (banner), not a gate, until 2026-10-07: posting and messaging now need it as well as address verification (§27).

**Webhooks:** `POST /api/webhooks/resend` receives Resend delivery events (Svix/Standard Webhooks signature on the raw body, 5-minute replay window, idempotent per `svix-id`, status never moves backwards). It returns 503 until `RESEND_WEBHOOK_SECRET` is set. It isn't used by the web.

**Rate limits (429):** urgent alerts are limited to 1 per 6 h per neighbour; reports to 10/min and 50/h; verification resends to 3/h. There's also a global throttle: per person once signed in, per IP on public routes (§26; it was per IP for everyone until 2026-10-06).

**Notifications:** new `type`s `moderation` (staff decisions about you or your content; never includes the staff note) and `system` (broadcasts). `GET /notifications/unread-count` → `{ count }`.

**Reports** are idempotent per reporter and item (repeat → 204, no double count). You can't report your own content (400). Reports group into one case per item, and a new report reopens a dismissed case.

---

## 15. Pass-2 additions (2026-09-29)

**Shapes the API adds** (all optional to the web types, so old clients are unaffected):
- `Listing.seller`, `GroupPost.author` and `Conversation.participants[]` embed `{ uid, displayName, photoURL? }`, so names show without extra lookups.
- `GET /groups/:id?invite=<token>`: an invite link lets someone outside the group's boundary see it before joining.
- `POST /groups/:id/invite-link` accepts `{ reset: true }` (admins) to revoke old links.

**Rules the API enforces**
- *Listings:* your Hood only; 10 new listings a day; free items (`priceNaira: null`) are never negotiable; photos must be https URLs; sold items are hidden except from the seller; blocked sellers are hidden.
- *Groups:*
  - `boundary` works as follows. `neighbourhood` means your Hood. `nearby` means Hoods whose centres are within 5 km. `city` means the same city. Groups you've joined are always visible.
  - Creating a group needs a verified neighbour; 3 new groups a day.
  - Names are unique per Hood, case-insensitive (409).
  - Private posts and members are members-only (403).
  - A group can't lose its last admin (409), and can't be deleted once others have posted (409).
- *Chat:*
  - One thread per pair + listing. `POST` is idempotent, and the server fills in the listing details itself.
  - The recipient's `privacy.messaging` preference is respected: `nobody` or `contacts` blocks new threads (403); `neighbourhood` blocks other Hoods unless the thread is about a listing.
  - Blocks work both ways.
  - 20 new threads a day.
  - Restricted neighbours can still message.
- *Business Pages:*
  - The phone number must be Nigerian E.164; the CAC number `RC…`/`BN…`.
  - 3 applications per phone per day.
  - Approval emails a single-use claim link (`/business/claim?token=…`, 7 days) that links the page to the signed-in account.
- *Public forms:* rate-limited per IP and per email. The AI pilot waitlist is de-duplicated on email + institution; talent-network sign-ups update in place. Each sends one acknowledgement email.

**Hood Leads** (volunteer moderators, Nextdoor model)
- Admins appoint Leads per Hood with `GET/PUT /admin/hoods/:id/leads` `{ uids }`. Leads must be verified, active neighbours of that Hood; up to 15.
- Reports go to a Lead vote when all of these hold:
  - the reported item is a post, comment, listing or group;
  - the reason isn't high-risk or staff-only (scam, harassment and misinformation are);
  - the Hood has at least 3 active Leads.

  Everything else goes to staff.
- `GET /moderation/lead/status` → `{ isLead, hoodId, waiting }`.
- `GET /moderation/lead/queue` (Leads only) shows reports in your Hood. Reporters are never shown, and your own content and reports are excluded.
- `POST /moderation/cases/:id/votes` `{ vote: keep | maybe_remove | remove }` → `{ myVote, decided }`.
- Three votes with a two-thirds majority decide the case through the normal decision path, audited as "Hood Leads (consensus)". Without agreement within 48 h, the case escalates to staff. Staff can decide at any time.
- `AdminReport.route` is `"staff" | "leads"`, and `ReportDetail.leadVotes` gives the tally.

**Appeals**
- `GET /moderation/my-decisions` returns decisions about your content, plus outcomes of your reports, from the last 90 days, each with `canAppeal` and `appeal`.
- `POST /moderation/cases/:id/appeals` `{ reason }` (10–1000 chars) is allowed once per decision, within 30 days. Authors can appeal removals, warnings, restrictions and suspensions; reporters can appeal a "keep". A second appeal gets 409.
- Staff use `GET /admin/appeals?status` and `POST /admin/appeals/:id/decide` `{ outcome: upheld | overturned, reason }`.
- The original decider can't review their own decision (403). Reversing a restriction or suspension needs an admin.
- An overturn reverses the enforcement: content is restored, or removed for a reporter's appeal, or the account is reinstated. The person who appealed is notified.
- `AdminOverview.attention.openAppeals` counts appeals waiting.

**Support & telemetry**
- `POST /support` `{ topic: account | verification | safety | bug | other, message }` → `{ id, status: "received" }`. It appears in `/admin/inbox` as `source: "in_app"`; safety requests are high priority.
- Staff replies reach the neighbour by email and by a `system` notification.
- `POST /telemetry/kindness` `{ outcome?: shown | edited | posted_anyway | discarded }` → 204. These are anonymous daily counters; `insights.kindnessPrompts` is the 30-day total of `shown`.

**Admin (§13.6–13.9)**
- `GET /admin/listings`, `GET /admin/groups`, `POST /admin/listings/:id/actions` `{ remove | restore }`, `POST /admin/groups/:id/actions` `{ archive | remove | restore }`.
- `GET /admin/businesses?tab`, `GET /admin/businesses/:id` and `POST /admin/businesses/:id/actions`, which returns the updated detail. Business actions need `businesses.review`.
- `GET/POST/PATCH /admin/inbox…` (`PATCH` accepts `assignToMe` or `assigneeUid`).
- `GET /admin/signups?type=ai_pilot|talent|business_ads` (`settings.manage`).
- `AdminOverview.attention.businessApplications` is now real.

---

## 16. Join a nearby neighbourhood (built, 2026-09-30)

**Why:** someone whose address is just outside every Hood used to hit a dead end ("We're not in your area yet"). Now they're offered the Hoods that are *close* and can **ask to join one**. Staff approve the request from the verification queue. Joining this way never makes someone "verified" by itself, so "verified" keeps meaning geo- or staff-confirmed.

**Status:** built in `apps/api` and live in the web app (`users.hoodRequest: "live"`). "Close" = within the Hood's radius + `NEARBY_BUFFER_M` (default 3000 m). Hoods without a `status` field count as open (same rule as verification). Requests and withdrawals are audited (`hood_request`, `hood_request_cancel`) and emit `queue.changed` to staff.

### (a) `POST /users/me/verify-location`: extended outside-coverage response

```ts
// No Hood contains the point:
{
  verificationStatus: "unverified";          // or "verified" if they already were
  reason: "outside_coverage";
  nearbyHoods: NearbyHood[];                 // 🆕 nearest first, max 3; [] when nothing is close
}

interface NearbyHood {
  id: string;
  name: string;
  city: string;
  distanceMeters: number;                    // point → Hood, rounded
}
```

- **The API decides "close".** Use `HoodsService.nearest()` limited to **open** Hoods, and keep those within `hood.radiusMeters + NEARBY_BUFFER_M` (suggested 3000 m, from config). The client never sends a radius.
- Keep recording the attempt (point, address, `outside_coverage`) as today. (b) validates against it.
- A successful match (`verified`) also **clears any pending request** (`requestedHood = null`).

### (b) `POST /users/me/hood-request` → `Me`

Body: `{ hoodId: string }`. Returns the updated profile (same shape as `GET /users/me`).

| Rule | Response |
| --- | --- |
| `hoodId` must be one of the nearby Hoods for the caller's **last verification attempt point** (recomputed on the server, never trusted from the client) | `400 "That neighbourhood isn't near your address."` |
| Caller is already `verified` | `409 "You're already a verified neighbour."` |
| Caller is `rejected` | `403` |
| Hood not open (paused/archived) | `400` |
| Success | `verificationStatus: "pending_review"`, `requestedHood: { id, name, requestedAt }`, audit entry, appears in the admin queue |

- Re-requesting replaces the previous request (idempotent per user).
- Throttle like `verify-location` (10/min).

### (c) `DELETE /users/me/hood-request` → `Me`

Cancels a pending request: `verificationStatus: "unverified"`, `requestedHood: null`. Returns `409` if nothing is pending.

### (d) `GET /users/me` (`Me`) gains

```ts
requestedHood?: { id: string; name: string; requestedAt: string } | null;   // set while pending_review from a join request
```

### (e) Admin verification queue (§13.4)

```ts
interface VerificationCase {
  // …existing fields
  requestedHood?: { id: string; name: string };   // 🆕 the Hood they asked to join
}
```

- **Approve:** the existing `POST /admin/neighbours/:uid/actions` `{ action: "verify", hoodId }`. The web app pre-fills `hoodId` from `requestedHood`. Also clear `requestedHood` and notify the user ("You've joined {name}").
- **Reject a join request:** the existing `reject_verification`, but for a *request* set the user back to `unverified` (not `rejected`), clear `requestedHood`, and notify them with the reason, so they can fix their address or request again.

### How the web app uses it
- Onboarding step 3 saves the profile first, then checks the location. `nearbyHoods.length > 0` shows a "You're close to a neighbourhood" picker, then "Request sent".
- While `pending_review`, the app banner, locked areas, the feed card and Settings → Neighbourhood show "waiting for approval to join {name}". Settings has **Cancel request**.
- Reference implementation: the mock branch of `verifyLocationApi` / `requestHoodApi` / `cancelHoodRequestApi` in `apps/web/src/lib/firebase/auth.ts`.

---

## 17. QA staff accounts (for testing the admin portal)

Three test accounts exist on the development Firebase project and database, one per staff role (`owner`, `admin`, `moderator`), so the admin portal and its permissions can be tested end to end.

- **Credentials are not in this repository.** Locally they are read from `apps/api/.env` (`QA_OWNER_EMAIL` / `QA_OWNER_PASSWORD`, `QA_ADMIN_…`, `QA_MODERATOR_…`); share them through the team's password manager.
- **Signing in:** `/login`, then `/admin`. Staff who aren't onboarded as residents skip onboarding and land on `/admin`; a deep link such as `/admin/verification` survives the login.
- **What each role reaches:** owner, everything including Team; admin, everything except owner-only actions; moderator, moderation, verification and content (Team, Settings and Broadcasts return 403).
- **Who sees what at `/admin`:** signed out → `/login`; signed-in non-staff → the ordinary 404 page (the server asks `GET /auth/session/staff` before sending any admin code); staff → the admin, served `noindex`. Every admin API call is authorised again by the API from the database role.
- The browser test suite (`apps/web/e2e/auth.spec.ts`) signs in as the moderator and ends by signing that account out everywhere, so it needs a fresh login afterwards.
- **Before launch:** disable or delete these accounts (Firebase console → disable user; set `role: "member"` or remove the user record). They are full-access logins.

---

## 18. Support conversations (2026-09-30)

Support is a conversation, not a one-off form. A neighbour's requests (and any conversation staff start with them) live in **Messages → myHoodora Support** (`/inbox/support`), and replies arrive live (§19). Staff work them from Admin → Support → Inbox as before.

| Method & path | Who | Notes |
| --- | --- | --- |
| `POST /support { topic, message }` | neighbour | Unchanged: opens a thread → `{ id, status: "received" }`. The app then opens `/inbox/support/<id>` |
| `GET /support/threads` | neighbour | Their threads (`source` `in_app` or `staff`), newest first → `SupportThreadSummary[]` |
| `GET /support/threads/unread-count` | neighbour | `{ count }`: threads with a team message newer than `userReadAt` |
| `GET /support/threads/:id` | neighbour | `SupportThread`; marks it read. **Someone else's thread → 404** |
| `POST /support/threads/:id/messages { body }` | neighbour | 1–2000 chars, 60/hour. Sets `status: "open"` (back in "Needs a reply"; reopens a resolved thread) |
| `POST /admin/inbox { uid, subject, body }` | staff | Starts a thread (`source: "staff"`, `status: "waiting"`, assigned to the sender). Audited as `inbox_start` |

```ts
interface SupportThread {
  id: string; subject: string; topic: string;
  status: "open" | "waiting" | "resolved";   // open = the team owes a reply
  startedBy: "user" | "staff";
  messages: { from: "user" | "staff"; body: string; at: string; by?: string }[];  // by = staff name
  unread: boolean;                          // a team message the neighbour hasn't opened
  createdAt: string; updatedAt: string;
}
type SupportThreadSummary = Omit<SupportThread, "messages"> & { lastMessage?: SupportThread["messages"][number] };
```

- Never exposed to the neighbour: priority, assignee, their stored email.
- **Reaching the neighbour** (staff reply or start, one helper): `support.message` live event, an in-app notification linking to `/inbox/support/<id>`, and an email whose button opens the conversation ("Reply in the app…"). Email replies aren't read by the system, so app users are pointed back to the app. Public contact-form threads (no account) keep plain email replies.
- `inbound_messages` gains `userReadAt` and the `staff` source; indexed by `{ uid, updatedAt }`.

### Attachments (2026-10-28)

Support messages carry photos and PDFs both ways, so the team can ask for a document (a utility bill to confirm an address) and send one back (a form).

- Upload with `POST /media` and `purpose: "support"` (any signed-in person, and staff). This is the only purpose that takes PDFs (`resourceType: "document"`, up to 10 MB, recognised by its first bytes `%PDF-`; Office files are refused).
- `POST /support/threads/:id/messages` and `POST /admin/inbox/:id/reply` accept `attachments: { url, name? }[]` (up to 4) beside `body`, which may then be empty. Each file must be one the sender uploaded for support, else `400`.
- Messages return `attachments?: { url, kind: "image" | "document", name?, bytes? }[]`. A message that is only files previews as "📷 Photo", "📎 <name>" or "📎 N files".
- The unused-file sweep keeps any file a support message carries (reference source `support`).

### The team's welcome (2026-10-29)

Every new neighbour gets a welcome from the team in **myHoodora Support**, with an in-app notification and a push.

- **When:** the first time `PATCH /users/me/onboarding` finishes someone's onboarding, the API queues the job `support.welcome`, due `SUPPORT_WELCOME_DELAY_MINUTES` later (default 3). That leaves time for the app to register the phone (§30), so the welcome also arrives as a push. Onboarding again queues nothing.
- **What:** a thread with `source: "staff"`, `kind`/`topic: "welcome"`, subject "Welcome to myHoodora", one message `by: "myHoodora team"`. The message greets them by first name, says the conversation reaches the team, and lists first steps. "Confirm your address" is only included when they aren't verified yet.
- **Reaching them:** the `support.message` live event and a `system` notification ("Welcome to myHoodora", linking to `/inbox/support/<id>`). That notification has no category, so it's always pushed. There's no email, because sign-up already sent one.
- **The team's inbox:** the thread starts `resolved`, so welcomes don't pile up there. A reply from the neighbour sets it `open`, like any conversation.
- **Once per person, ever:** the job's dedupe key and a check for an existing `welcome` thread make it safe to run again. Nothing is sent to someone who deactivated or was deleted before it was due. `SUPPORT_WELCOME=off` turns it off.

---

## 19. Real-time (2026-09-30)

One Server-Sent Events stream per signed-in tab carries every live update.

**`GET /realtime/stream`** (Bearer token, `text/event-stream`, not throttled):
- Sends `event: ready` on connect, `event: ping` every 25 s, and events named by `type` with the JSON below as `data`.
- The caller hears three channels, resolved from their account when they connect: their own (`user:<uid>`), their Hood's (`hood:<hoodId>`), and `staff` (staff only).
- `EventSource` can't send an `Authorization` header, so the web app reads the stream with `fetch`.

```ts
interface RealtimeEvent {
  type: "post.created" | "post.updated" | "post.deleted" | "comment.created" | "comment.deleted"
      | "notification.created" | "unread.changed" | "chat.message" | "chat.read" | "group.post"
      | "listing.created" | "listing.updated" | "support.message" | "inbox.updated" | "queue.changed"
      | "session.changed";
  id?: string; postId?: string; conversationId?: string; threadId?: string; groupId?: string;
  at: string;
}
```

**Events are hints, never data.** They carry ids only; clients refetch through the normal endpoints, which apply blocks, removals, private groups and the viewer's own state. A new field never needs adding here to keep screens correct.

| Event | Channel | Sent when |
| --- | --- | --- |
| `post.created` / `post.deleted` | hood | A post is created / deleted, or removed by staff |
| `post.updated` | hood | Reactions, poll votes, RSVPs, comment count, alert resolved or downgraded. **Coalesced: at most one per post per second** |
| `comment.created` / `comment.deleted` | hood | Comment added / deleted / removed or restored by moderation |
| `notification.created` | user | Any `NotificationsService.notify()` (so every notification is live) |
| `unread.changed` | user | Notifications or a support thread marked read |
| `chat.message` / `chat.read` | each member | Message sent / someone read the thread (only when something was unread) |
| `group.post` | each group member | Group post created or deleted (never the Hood channel: groups can be private or span Hoods) |
| `listing.created` / `listing.updated` | hood | Listed / sold / deleted / removed |
| `support.message` | the neighbour | Staff reply or start, status change, or their own reply from another tab |
| `inbox.updated` / `queue.changed` | staff | Support thread activity / report filed, claimed, released or decided |
| `session.changed` | user | Hood move, verification, email confirmed, restriction, suspension, reinstatement or role change. **The client reconnects** (new channels) and refreshes the profile |

**Client rules**:
- Reconnect with jittered backoff (1 s → 30 s), and use a fresh ID token each time.
- **Resync after every reconnect**: refetch whatever is on screen.
- If the stream fails 3 times in a row, poll those queries every 15 s until it recovers.
- Close the stream after 5 minutes in a background tab, and resync on return.
- Feed: new posts wait behind a "N new posts" pill (the feed never jumps); your own posts appear instantly.

**Scale (multiple API instances)**: the bus is an adapter (`REALTIME_BUS`), like email's `EMAIL_PROVIDER`, chosen once at startup in `apps/api/src/realtime/realtime.module.ts`. The log line `Realtime bus: …` names the one in use.

| Adapter | Used when | Cost per event | Notes |
| --- | --- | --- | --- |
| **Redis pub/sub** (Upstash) | `REDIS_URL` is set and reachable | 1 `PUBLISH` | Two connections per instance (publish + subscribe); auto-reconnect and re-subscribe. The URL needs publish rights (Upstash's `default` user, not `default_ro`) |
| **MongoDB change streams** | Redis missing or down at startup | 1 insert into `realtime_events` (TTL 60 s) | One change stream per instance; resumes from its last token after errors |
| In-memory | Neither works | none | **Correct for one instance only**; logs a warning |

- `REALTIME_BUS=auto` (default) is `redis → mongo → memory`. `redis`, `mongo` and `memory` force one.
- **Environments stay apart** even when they share Redis and Mongo: channel `myhoodora:realtime:<REALTIME_ENV or NODE_ENV>`, and Mongo filters on `env`.
- If Redis drops mid-run, the publishing instance delivers to its own users and warns; everyone else catches up through client resync on reconnect.
- **Render**: set `REDIS_URL` (and optionally `REALTIME_ENV=production`) on the API service before scaling beyond one instance.
- Verified 2026-09-30 with two local instances: actions on one reached streams on the other with Redis and with Mongo, and the in-memory control lost them, as expected.
- Upstash bills per command (free tier 500K a month): each event is one `PUBLISH`, coalescing merges bursts, and each instance subscribes once however many browsers are connected.

---

## 31. Email changes, secondary neighbourhoods and move requests (2026-10-22)

### Changing an unconfirmed email: `POST /users/me/email { email }` → `Me`
- Only while the address is **unconfirmed**, and only for **email-and-password** accounts. A confirmed address (or a Google sign-in, which is confirmed from the start) can't be changed: `409` / `400`.
- Needs a **sign-in from the last 5 minutes** (the app asks for the password again first): `403 "For your security, enter your password again…"` otherwise.
- `409` when another account uses the address (ours or Firebase's). The address is trimmed and lower-cased.
- Firebase (sign-in) and our record change together; if ours fails, Firebase is put back. Every link sent to the old address is **deleted**, and the new address gets a fresh one. Audited as `email_change`. 5 an hour.

### Neighbourhoods: home, secondary, and requests
- **Home** (`neighborhoodId`) is where a neighbour posts, sells and messages. Since this change **a verified neighbour never moves themselves**: `POST /users/me/verify-location` with a point in another Hood is `409` and points them to a move request (it used to allow one move every 90 days; `HOOD_CHANGE_COOLDOWN_DAYS` is gone).
- **Secondary Hoods** (`secondaryHoods` on `Me`): up to **2**, any open Hood in any city, added only by staff. They grant **read and alerts only**: the feed, posts and comments of that Hood, its live updates, and its alert notifications. Posting, commenting, reacting, polls, RSVPs, selling and messaging stay at home (they use `hoodId`; reads use `readableHoodIds`).

| Method & path | Who | Notes |
| --- | --- | --- |
| `GET /users/me/hoods` | verified neighbour | `{ home, secondary[], requests[] (pending, then the last 5 decided), maxSecondary }` |
| `POST /users/me/hood-requests` | verified neighbour | `{ kind: "secondary", hoodId, reason }` or `{ kind: "move", address, lat, lng, reason }`. Reason 10–500 chars. Secondary: open Hood, not home, not already followed or asked for, and followed + pending ≤ 2 (`409`). Move: one pending at a time; the server works out which Hood the address is in. `403` unless verified. 10 an hour |
| `DELETE /users/me/hood-requests/:id` | neighbour | Withdraw a pending request (`404` otherwise) |
| `DELETE /users/me/secondary-hoods/:hoodId` | neighbour | Stop following one |
| `GET /admin/hood-requests?status&kind&page` | `verification.review` | Pending oldest first; decided newest first. `address`/`point` only with `neighbours.address` |
| `POST /admin/hood-requests/:id/approve { hoodId?, note? }` | `verification.review` | Secondary: added (re-checked in the write: never more than 2, never twice, never home). Move: the staff `change_hood` (audited) plus the new address, to `hoodId` if staff chose another Hood. `note` is staff-only |
| `POST /admin/hood-requests/:id/decline { reason, note? }` | `verification.review` | `reason` is shown to the neighbour |
| `POST /admin/hood-requests/:id/chat { body }` | `verification.review` | Opens a support conversation about the request (§18) the first time, replies to it after; `threadId` is stored on the request and shown to the neighbour |
| `POST /admin/neighbours/:uid/secondary-hoods/:hoodId/remove { reason, note? }` | `verification.review` | Takes one away; the neighbour is told why |

- Every decision notifies the neighbour (link: `/settings/neighbourhoods`) and, where access changes, sends `session.changed` so the app reconnects with the right channels. Requests emit `queue.changed` to staff. Audit actions: `hood_request_secondary`, `hood_request_move`, `hood_request_decline`, `secondary_hood_add`, `secondary_hood_remove`, `change_hood`.
- `GET /admin/neighbours/:uid` adds `secondaryHoods`; the overview's `attention` adds `pendingHoodRequests`.
- Shared types: `MyHoods`, `HoodRequestView`, `AdminHoodRequest` in `@myhoodora/api-contract/types`; support conversations' types moved to `@myhoodora/api-contract/support`.

## 12. Post-MVP (not built, not scheduled)

Search and the kindness check moved out of this list: see §21 and §22. These are deferred until after launch (see `docs/roadmap.md`); nothing in the web app or API depends on them.

| Need | Endpoint idea |
| --- | --- |
| Public neighbourhood pages (`/neighbourhood/[slug]`) | `GET /public/neighbourhoods/:slug` (no auth; summary + "anyone" posts) |
| Alternative verification (phone OTP, estate code, neighbour invite) | `POST /users/me/verify-{phone,code,invite}` |
| SMS (phone numbers on accounts, business phone confirmation) | An `SmsProvider` adapter; the port exists, nothing implements it |

---

## 20. File storage: photos and videos (2026-09-30)

Uploads go **through the API**, never straight from the browser to a vendor. Business modules depend on `StorageService`; the vendor sits behind the `StorageProvider` port (`apps/api/src/storage/`). Content keeps plain HTTPS URLs (`mediaUrls`, `photos`, `photoURL`), so switching providers never touches posts, listings or profiles.

### `POST /media` (multipart) → 201

| Field | |
| --- | --- |
| `file` | Photo: JPG, PNG, WebP, GIF, HEIC, up to 10 MB. Video: MP4, MOV, WebM, up to 50 MB (**posts only**). |
| `purpose` | `post` \| `listing` \| `group` \| `avatar` \| `ad` \| `message` \| `support` (decides the folder and whether video or PDF is allowed: video for `post` and `ad`, PDF for `support` only, §18) |

```ts
{ id: string; url: string; resourceType: "image" | "video"; format?: string; bytes: number; width?: number; height?: number; durationSeconds?: number }
```

- Put `url` in `mediaUrls` (up to 10 photos or 1 video per post), `photos` (up to 10 per listing), a group cover or `photoURL`.
- Profile photos save immediately. `PATCH /users/me { photoURL: null }` removes the photo, and a replaced or removed photo we stored is deleted from storage.
- `400` wrong type or unreadable file · `413` too big · `429` over 30 uploads/min · `503` uploads switched off or the provider is down.
- Photos are stored at most 2560 px on the long edge. Delivery URLs are `f_auto,q_auto` (right format and size per browser), and delivered images carry no camera metadata (GPS).

### How uploads travel (2026-09-30)

**Default: through the API, streamed.** `POST /media` writes the upload to a temp file on disk (multer `dest`), reads the real type from the file's first bytes, and the adapter streams it from disk to Cloudinary in one request. It never holds the whole file in memory. Measured on the real account: a 65.8 MB video took 18.8 s, and repeated uploads added about 1–5 MB to API memory (the first one after a restart carries a one-off ~65 MB warm-up). The temp file is always deleted, and leftovers from a crashed process are swept at startup and hourly.

- **Real type, not the label:** a PDF renamed `.jpg` → 400; a video labelled as a photo is stored as the video it is.
- **Concurrency gate:** at most `STORAGE_MAX_CONCURRENT_UPLOADS` (default 4) files go to storage at once per instance; up to 20 more wait; beyond that, `503 "Lots of uploads right now…"`.
- **Long uploads:** the API allows a request 20 minutes (Node's default is 5), so a 100 MB clip on slow mobile data can finish; headers must still arrive quickly.
- **Not used:** Cloudinary's chunked `upload_large`. It returned a stream (not a promise), read the file on its own, and in our measurement took 231 s with +365 MB memory. One streamed request covers the 100 MB cap.

**Optional: direct upload (off; `STORAGE_DIRECT_UPLOADS=true` to enable, e.g. on a paid plan).** Each completion costs one Cloudinary Admin API call, and the free plan limits those per hour. The web app's `media.direct` key must be `"live"` too.

### Direct upload (videos, when enabled): `POST /media/direct` → upload to storage → `POST /media/:id/complete`

Large files never pass through the API:

1. `POST /media/direct { purpose, mimetype, size }` → `{ id, upload: { url, fields, fileField, expiresAt } }`. The API checks the type, purpose and size (videos ≤ **100 MB**, posts only) and signs a ticket for **one new file id**. The ticket holds no secret (the API secret only signs), and changing any signed field is refused by storage. `{ id: null, upload: null }` for photos (they keep `POST /media`, which resizes them and strips metadata) or when the provider has no direct upload.
2. The browser POSTs a multipart form to `upload.url`: every `fields` entry, then the file under `fileField`. There's no API token; the signature is the permission. Cloudinary allows browser origins (CORS), checked for `localhost:3000` and `myhoodora.com`.
3. `POST /media/:id/complete` → the normal media shape. The API reads back **what storage actually holds** (Cloudinary Admin API with `media_metadata`: real bytes and duration) and enforces ≤ 100 MB and ≤ 60 s; otherwise the file is deleted and 413/400 is returned. Idempotent. `400 "We didn't receive your video…"` if nothing arrived.

Unfinished tickets are `pending` rows in `media_assets` that expire after 2 h (TTL index). A file uploaded but never completed stays in storage. It's rare, and a periodic sweep of old `pending` folders can remove them. Each completion is one Cloudinary Admin API call (the free plan has an hourly Admin API quota; the response reports `rate_limit_remaining`).

### `POST /media/import { url, purpose }` → 201 ("Add from link")

The API downloads a photo/video someone linked and stores it exactly like an upload (same response, type, size and length rules), so a post never depends on the other site. `https` only, up to 3 redirects each re-checked, hosts on private/loopback/link-local networks refused (SSRF), 50 MB / 30 s cap. A web page instead of a file → 400 "That link isn't a photo or video file…". Example: `https://www.pexels.com/download/video/18156302/` imports as a 10 s MP4.

### Video rules

- **Posts only**, and a post has **up to 10 photos or one video** (`400 "Add photos or a video, not both."`).
- **≤ 60 seconds** (checked on the stored file; longer ones are deleted and rejected) and **≤ 100 MB**. Phones record 1080p at about 2 MB/s, so 4K clips can go over, and the web app says so.
- Delivered as **MP4, at most 1280 px** (prepared at upload time), so any provider's video URL ends in a video extension. The web app shows a poster frame, plays inline with native controls (no autoplay), and pauses when scrolled away.

### Displaying media (web)

`apps/web/src/lib/media/media-url.ts` is the delivery loader (like a Next.js image loader). For Cloudinary URLs it requests the size needed plus `srcset`; with an aspect ratio it smart-crops with `c_fill,g_auto`, which keeps faces and subjects in frame. Other hosts pass through unchanged. Feed photos keep their own shape within **4:5 to 1.91:1** (the Instagram and Facebook range). Grids are 4:3; avatars are square face-crops at the displayed size. On phones the picker also offers **Camera** and **Record video** (`capture`).

### `DELETE /media/:id` → 204

Deletes a file **you** uploaded (e.g. removed from a draft before posting). `404` if it isn't yours. Best effort from the web app.

### Configuration

| Variable | |
| --- | --- |
| `STORAGE_PROVIDER` | `cloudinary` (default). An unknown value stops the API at startup with a clear message. |
| `STORAGE_MAX_CONCURRENT_UPLOADS` | Default `4`: files one instance sends to storage at once. |
| `STORAGE_DIRECT_UPLOADS` | Default off. `true` enables browser → storage uploads for videos (Admin API quota applies). |
| `CLOUDINARY_URL` | `cloudinary://<api_key>:<api_secret>@<cloud_name>`. **Server-side only.** The shape is validated at startup and the value is never logged. Without it, `POST /media` answers 503 (production logs a warning). |

Files go under `myhoodora/<NODE_ENV>/<purpose>/`, so local test uploads never mix with production. Each upload is recorded in `media_assets` (owner, provider, provider id, url) so it can be deleted by our id, through the provider that stored it.

### Adding Supabase Storage or Firebase Storage

1. Implement `StorageProvider` (`upload`, `delete`, `url`) in `apps/api/src/storage/providers/<name>-storage.adapter.ts`. It's the only file that imports that SDK.
2. Add a `case "<name>"` in `createStorageProvider()` (`storage.module.ts`) reading its own env vars.
3. Set `STORAGE_PROVIDER=<name>`. Controllers, services and the web app don't change. Files already stored keep their old URLs; deletes of them answer 503 until moved.

---

## 21. Search (2026-09-30)

### `GET /search?q&type&limit` → 200

- `q`: 2–100 characters, case-insensitive. `type`: `posts` | `listings` | `people`; omit it for up to 5 of each. `limit`: 1–50 for one type (default 20).
- **Your own Hood only**, with exactly the visibility of the lists results come from: the feed (blocks, removed, deleted), For Sale & Free (sold hidden except your own) and neighbour search (verified, active). Empty arrays before you've joined a Hood.
- Also available on the lists themselves: `GET /posts/neighborhood/:id?q=` and `GET /listings?q=`.

```ts
{ q: string; posts?: Post[]; listings?: Listing[]; people?: PublicProfile[] }   // only the requested types are present
```

Web: the header search box → `/search?q=` with tabs All · Posts · For Sale & Free · Neighbours. On mobile, a search icon in the header.

Scale note: matching is a case-insensitive regex inside one Hood, which is fine at Hood size. Move to Atlas Search when Hoods grow into many thousands of posts.

---

## 22. Kindness Reminder check (2026-09-30)

### `POST /moderation/check { text }` → `{ flagged: boolean; reasons: ("insult" | "threat" | "shouting")[] }`

- A nudge before posting or commenting, **not moderation**: nothing is stored or reported (the anonymous shown/edited/posted-anyway counts stay on `POST /telemetry/kindness`).
- `insult`: name-calling, English plus common Pidgin, Yoruba and Igbo terms, and the admins' nudge words (§36), on word boundaries (so "Odeyemi" and "foolproof" pass). `threat`: first-person threats ("I will deal with you"), not reports of crime. `shouting`: mostly capitals over 20+ letters.
- The web app shows the reason in the reminder and lets people edit or post anyway. It fails open: if the check is slow (3 s) or down, posting goes ahead. Throttled to 60/min.

---

## 23. Event reminders, after the event, and date rules (2026-10-01)

### Dates
- `POST /posts` with `category: "event"`: `eventDate` must be **≥ now − 1 h** (an event starting right now is fine) and **≤ 12 months ahead**, otherwise `400 "That date has already passed."` / `"Events can be up to a year ahead."`. The web composer applies the same rule. Recaps of past happenings are normal posts with photos.
- An event has no end-time field, so it's treated as lasting **3 hours**. It's "Happening now" from the start until start + 3 h, then "Ended".

### RSVP after the event
- `PUT /posts/:id/rsvp` after the event ended → `409 "This event has ended."`. Cancelling (`DELETE`) still works. `GET /posts/:id/rsvp` includes `ended: boolean`.
- Web: RSVP buttons become "This event has ended · N went"; the event moves to the **Past** tab when it ends (not when it starts); chips show **Today**, **Happening now** or **Ended**.

### Reminders (scheduler in the API, every 5 minutes)
| Who | When | Message |
| --- | --- | --- |
| Going | 2 days before (if RSVP'd 30+ min earlier) | "Reminder: {event} is on Sat 4 Oct, 4:00 pm", plus the place |
| Going | 3 hours before | "Starting in 3 hours: {event}". `kind: "event_reminder_final"` → the web app's **pop-up** |
| Interested | the day before | "{event} is tomorrow. Still interested?", inviting them to tap Going |
| Host | 2 days before | "Your event is in 2 days: n going, m interested" |
| Host | 9–48 h after it ended | "How did {event} go?" Share photos or a thank-you. `kind: "event_followup"` |
| Going | 9–48 h after it ended | "Hope you enjoyed {event}". Say thanks to the host. `kind: "event_followup"` |
| Going | when it's removed before it ends (by staff, or deleted by its host) | "Cancelled: {event}" if staff gave that reason, otherwise "Taken down: {event}". Opens `/events`. `kind: "event_taken_down"`. Once per person; sent by the `events.taken-down` job, also to people who have moved Hood |

- **Exactly once, even with several API instances:** each reminder is claimed with an atomic `$addToSet` on the RSVP (`remindersSent`) or the post (`hostNotices`) before it's sent. A missed window (API down) is skipped, never sent late.
- Only people still in the event's Hood are reminded; people who blocked the host aren't; deactivated accounts are skipped.
- Channels: in-app always; email only if the person turned on event emails (Settings → Notifications), via the usual template with a "View event" button.
- `EVENT_REMINDERS_ENABLED=false` turns the scheduler off (default on).

### Notifications gain `kind` and `subjectId`
`AppNotification` now has optional `kind` (`event_reminder` | `event_reminder_final` | `event_followup` | `event_taken_down`) and `subjectId` (the event's post id). The web pop-up shows an **unread** `event_reminder_final` once:
- buttons: View event, Add to calendar (an `.ics` file built in the browser, with its own 1-hour alarm), Can't go anymore (cancels the RSVP), Got it;
- every choice marks it read; outside clicks don't dismiss it.

---

## 24. Web session cookie and logout (2026-10-01)

The browser still authenticates every API call with a **Firebase ID token** (`Authorization: Bearer <idToken>`). That hasn't changed. What changed is the cookie the web server (`src/proxy.ts`) uses to decide which *pages* to serve: it is now a **Firebase session cookie** minted by the Admin SDK, not the raw ID token.

| Route | Credential | Who calls it | Result |
| --- | --- | --- | --- |
| `POST /auth/session` | Bearer **ID token** (revocation checked) | The Next.js server, from `POST /api/auth/session` | `200 { sessionCookie, expiresIn }` (`expiresIn` in seconds). `401` if the token is invalid, expired or revoked. Suspended accounts are allowed. |
| `GET /auth/session` | Bearer **session cookie** (revocation checked) | The Next.js server, from the page gate for every signed-in page | `204` live · `401` invalid, expired or revoked. Suspended accounts are allowed. |
| `GET /auth/session/staff` | Bearer **session cookie** (revocation checked) | The Next.js server, from the `/admin` page gate | `204` staff · `403` not staff (or suspended) · `401` invalid, expired or revoked |
| `POST /auth/logout-everywhere` | Bearer ID token | The browser, from Settings → Account → **Sign out everywhere** | `204`. Revokes every refresh token: all ID tokens and session cookies for the account stop working. Replaces `POST /auth/logout`. |

- **The two credentials never stand in for each other.** `GET /auth/session` and `GET /auth/session/staff` are the only routes that take a session cookie; every other route takes ID tokens only. Firebase signs them with different issuers, so each verifier rejects the other kind.
- **Lifetime:** 7 days (`SESSION_COOKIE_TTL_DAYS`, 5 minutes to 14 days). The web renews the cookie once it is past half its life, as long as the Firebase session is alive, so someone who visits weekly never meets the login page.
- **What the cookie is worth:** page routing only. It returns no data: every data call needs an ID token and is revocation-checked.
- **Revocation at the page gate.** A cookie is never enough by having it. The proxy checks signature and expiry itself, then asks `GET /auth/session` whether the session is still live, and remembers "live" for 60 seconds per server instance (simultaneous requests share one call). This runs on every page, public ones included, whenever a cookie is present, so a rejected cookie is deleted wherever the visitor lands; visitors without a cookie cost nothing. So after a "sign out everywhere", a password change or a disabled account, signed-in pages stop being served within a minute (at once for a cookie the server hasn't seen in the last minute); the cookie is deleted and the visitor lands on `/login`. If the API can't be reached the page is served and shows the app's own "can't reach myHoodora" state, rather than signing everyone out.
- **A new sign-in always gets a new cookie** (the web compares `auth_time`), so a cookie from before a revocation is never carried over.
- **Rate limits** on the two session routes are per credential (hashed), not per IP: the web server calls them on everyone's behalf.
- **Logout is local.** The web's logout signs Firebase out in that browser and clears its cookie (`POST /api/auth/logout` on the web origin). Other browsers and devices stay signed in. `POST /auth/logout-everywhere` is the separate "sign out everywhere" action.

### Web routes (same origin, not this API)
- `POST /api/auth/session` `{ idToken }` → sets the HttpOnly cookie. `200` in place · `401` sign-in not valid (cookie cleared) · `503` API unreachable · `403` not a same-origin request. Idempotent: a cookie that already belongs to that person and is under half its life is kept without calling this API.
- `POST /api/auth/logout` → clears the cookie. Safe to repeat. `403` if not same-origin.
- Cookie: `__Host-session` in production (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`); `__session` without `Secure` on plain-HTTP localhost.
- **Mock mode (`NEXT_PUBLIC_USE_MOCKS=true`) has no server session.** There is no API to mint or check a cookie, so the proxy gates nothing, `POST /api/auth/session` answers `200` without setting a cookie, and signed-out visitors are turned away by the pages themselves (AppShell, AdminShell, onboarding). `sessionReady` and the rest of `AuthContext` behave the same. Never deploy a mock build as the real site: it has no server-side page gate.
- **Cookie name and hosting.** `__Host-` needs HTTPS, `Path=/` and no `Domain`, all true when the app is served from its own origin (how it is deployed; there is no Firebase Hosting config in the repo). If the web is ever put behind **Firebase Hosting rewrites**, switch production to `__session` in `apps/web/src/lib/auth/session-cookie.ts`: Firebase Hosting forwards only that cookie name.
- **How the three states stay in step.** Firebase in the browser is the source of truth for *who is signed in*; the cookie follows it. Signed in with no (or a stale) cookie → the client re-creates it before navigating into the app. Signed out with a cookie → the client deletes it (only when it has reason to think one exists: someone was signed in in that tab, or the proxy just served a signed-in page). Revoked → the API refuses data at once, the open tab signs out on its first 401, and the page gate refuses within a minute.
- **QA accounts:** after `POST /auth/logout-everywhere` (used in testing), every session of that account is dead by design; just log in again.

### Media shapes on posts (2026-10-02)
Every post response (`POST /posts`, the feed, `GET /posts/:id`) now includes `mediaAspects: (number | null)[]`: width ÷ height of each `mediaUrls` entry, in the same order, from the dimensions recorded at upload. `null` means the API didn't store that file (a pasted link). The web frames photos and videos with it before they load, so a post no longer starts small and grows; for `null` it measures on load as before.

---

## 25. Batched broadcasts, listing photo shapes, upload cleanup (2026-10-02)

### Admin broadcasts are delivered after the request, in batches
- `POST /admin/broadcasts` now answers at once with `{ id, estimatedReach, status: "sending" }`. Delivery runs afterwards in batches of 1,000 notifications, so a message to every neighbour never holds a request open.
- `GET /admin/broadcasts` rows gain `status` (`sending` | `sent` | `failed`) and `delivered` (notifications written so far). Rows from before this change report `sent`.
- **No duplicates:** each notification carries a unique key per broadcast and person. Delivery can be re-run (after a restart, or by retry) and people who already have it are skipped. A broadcast still `sending` when the API starts is resumed automatically.
- **Double-click guard:** the same title, body and audience from the same sender within 5 minutes is `409 "You sent this exact message a moment ago…"`.
- `POST /admin/broadcasts/:id/retry` (needs `broadcasts.send`) finishes a `failed` broadcast → `{ id, status: "sending" }`; `409` unless it is `failed`, `404` if unknown.
- Authorisation is unchanged: `broadcasts.send` (admins and owners; moderators get 403). Suspended and deactivated accounts are never recipients. Broadcasts are in-app notifications only (no email).

### Listings carry photo shapes
`GET /listings`, `GET /listings/:id` and `POST /listings` responses include `photoAspects: (number | null)[]`, the same idea as `mediaAspects` on posts (§24): width ÷ height per photo, `null` for links the API didn't store.

### Abandoned direct uploads are cleaned up
With `STORAGE_DIRECT_UPLOADS=true`, a ticket nobody completes within an hour is swept: the stored file (if any) is deleted from the storage provider, then the pending record. Runs hourly. Direct uploads remain **off by default**; the standard path is `POST /media` through the API.

### Revocation check (2026-10-02)
The API no longer calls Firebase on every request to ask whether a session was revoked. It verifies the token locally and compares its sign-in time with (a) `sessionsRevokedAt` on our user record, set by `POST /auth/logout-everywhere` and read on every request, and (b) Firebase's own revocation state, re-read at most once per user every `AUTH_REVOCATION_CACHE_SECONDS` (default 30). Responses are unchanged: a revoked token is still `401`.


## 26. Changes from the October 2026 audit (2026-10-06)

Each of these implements an item in [`codebase-audit.md`](./codebase-audit.md). All are compatible with the web build that was live before them, unless marked **breaking**.

### A Firebase outage is 503, not 401 (B2)
Any authenticated route can answer `503 { message: "We can't check your sign-in right now. Please try again in a moment." }` when the API cannot reach Google: either to download its signing keys or to read a user's revocation state. It used to answer 401, which the web treats as a dead session and signs the person out. While Google is unreachable, the last known revocation state of a user is reused for up to 5 minutes after it was fetched. "Sign out everywhere" and suspensions are unaffected: they come from our own records.

The web server's own checks follow the same rule: `POST /api/auth/session` answers 503 (cookie kept) and the page gate lets the page load when it cannot download Google's keys.

### Who may read a Hood (B3, B4)
- **A Hood counts only for a verified neighbour.** An account that is unverified, pending or rejected gets 404 (or an empty list) from every Hood-scoped route, whatever `neighborhoodId` is on its record.
- **`reject_verification` removes the Hood.** The neighbour's `neighborhoodId` is cleared (kept as `lastNeighborhoodId` for staff). `verify` gives one back.
- **`change_hood` needs a verified neighbour**, otherwise `400 "This neighbour isn't verified yet. Verify them to place them in a Hood."` The admin page only offered it for verified neighbours already.
- **`POST /users/me/verify-location` never moves a verified neighbour to a different Hood** (changed 2026-10-22, §31; it used to allow one move every 90 days). It answers `409` with a message naming their Hood and pointing to a move request, and they stay where they are. The attempt is recorded with `result: "mismatch"`.
- **`GET /neighborhoods`, `/neighborhoods/nearby`, `/neighborhoods/:id`** return the full record (centre, radius) only to staff and to a Hood's own verified members. Everyone else gets `{ _id, name, city, country }`. **Breaking** for a client that drew other Hoods' circles; the web never did.
- `HOOD_ACCESS_STRICT=false` turns all five off (a temporary rollback switch).

### Neighbour detail: address for admins (B15)
`GET /admin/neighbours/:uid` (and the same view returned by `POST …/actions`) includes `location` only for admins and owners, as §13.3 always said. Moderators get the rest unchanged, including `verificationAttempts`. (Confirmed on 2026-10-07: moderators may see the addresses in verification attempts and in the verification queue; they need them to review address checks.)

### `POST /posts`: `clientId`, and alerts announced afterwards (B6)
- New optional field `clientId` (8 to 64 letters, digits, `-` or `_`; a UUID is ideal). Send the same value when repeating a request (after a timeout): the response is the post created the first time, `201` again, and nothing is created or announced twice. Scoped to the author. Never returned.
- For `category: "alert"` the response no longer waits for neighbours to be notified. Notifications follow within seconds, written in batches by a background job, each neighbour once. Hoods of any size are covered (there was a 5,000 limit).

### Event posts carry their RSVPs (B7)
Every post with `category: "event"` includes `rsvp: { postId, goingCount, interestedCount, myStatus, ended }`, the same object `GET /posts/:id/rsvp` returns. A page of events needs no request per card.

### Rate limits are per person (B7)
- Signed in: counted per person. On public routes: per IP, as before. Numbers unchanged (10/s, 60/min, 500/h, stricter per route).
- Before sign-in is checked there is one generous per-IP ceiling against floods (1,000 requests per 10 s). The web server's session routes are exempt, as they all come from one address.
- A `429` from the rate limiter has `message: "Too many requests. Please wait a moment and try again."` and a `Retry-After` header in seconds, exposed to browsers through CORS.

### Uploads: who, and how much (B12)
- `POST /media`, `/media/import` and `/media/direct` with `purpose` `post`, `listing` or `group` need the same standing as posting (a verified, active neighbour): otherwise `403` with the usual "Verify your address…" or "Your account is restricted…" message. `purpose: "avatar"` stays open to any account.
- Each person may keep up to 200 files and 1 GB uploaded in any 24 hours (`STORAGE_DAILY_UPLOADS`, `STORAGE_DAILY_UPLOAD_MB`). Past that: `429 "You've reached today's upload limit. Try again tomorrow."`

### Deactivation hides content (B5, first step)
See §10. `author` / `seller` / `participants[]` cards for someone who has deactivated are `{ uid, displayName: "Former neighbour" }` with no `photoURL`.

### Moderation (B8, B9, B11, B20)
- **A new report reopens a decided case** when the content is still up (the author was warned, or it was removed and later restored). The case goes to staff with `status: "open"`, a new `reopenedAt`, and `resolution` still holding the earlier decision, which stays appealable.
- **Suspended accounts can call** `GET /moderation/my-decisions`, `POST /moderation/cases/:id/appeals`, `GET /notifications` and `GET /notifications/unread-count`.
- **A conversation can be reported only by the two people in it** (anyone else: `404`), and the report is about the other person. Each report records `reportedUid`; `GET /admin/reports/:id` shows it as `reports[].reported`.
- **Overturning a "keep" on a reporter's appeal** sets the case's `resolution` to `remove_content` (by the reviewer) and sends the author the usual "Your post was removed… You can appeal within 30 days" notification.

### Long threads (B10)
`GET /conversations/:id/messages` and `GET /posts/:id/comments` return the **newest** page (they returned the oldest 500 and nothing after). Query: `limit` (1 to 500, default 500) and `before` (the id of the oldest item you have). Items are oldest-first within a page. A full page means there may be earlier ones.

### Web server lookup routes (B14)
`/api/geocode`, `/api/geocode/place` (`?q=Abuja` → `{ lat, lng }`: admins finding a new city on the map when creating its first Hood), `/api/reverse-geocode` and `/api/ip-location` need a valid session cookie (`401` without), allow 20 calls a minute per person (`429` with `Retry-After`), and answer `504` when the third party is too slow.

**Mobile (2026-10-20):** they also accept `Authorization: Bearer <Firebase ID token>`, which is how the mobile app calls them (it has no cookie). The token is checked locally, as the cookie is, and both count against the same per-person allowance. A Bearer header takes precedence over a cookie.

### Staff actions (B19, B21, B22, B24)
- A group whose last member leaves is archived.
- `POST /admin/neighbours/bulk` handles each neighbour on their own and returns `{ updated, results: [{ uid, ok, message? }] }` in the order sent. `403` only when the caller may not take that action on anyone.
- `PATCH /admin/hoods/:id` answers `409` when a larger `radiusMeters` would overlap another Hood (since §28: only when it would cover another Hood's centre). `POST /neighborhoods` and `DELETE /neighborhoods/:id` now write the same audit records as the `/admin/hoods` routes.
- Removing or restoring content, alert actions, Hood changes and Hood Lead appointments commit together with their audit record, or not at all.

### Notifications
A `title` over 140 characters or a `body` over 280 is shortened with "…", never refused (B18).

## 27. Decisions of 7 October 2026

The questions the audit left open, as the owner answered them, and what the API now does.

### Posting and messaging need a confirmed email (audit B3)
- `content.create` (posts, comments, listings, groups, group posts, media for any of them) and `messages.send` (starting a conversation, sending a message) need a confirmed email address as well as a verified address. Confirmed means our emailed link was followed, or the person signs in with a provider that has proved the address (Google).
- Without it: `403 "Confirm your email address first. We sent you a link when you signed up; you can ask for a new one at the top of the app."` `GET /users/me` already reports `emailVerified`.
- Unaffected: reading, reactions, RSVPs, reports, a profile photo, preferences, `POST /auth/email-verification/resend`. Staff capabilities do not depend on it.
- `EMAIL_CONFIRMATION_REQUIRED=false` turns it off. **Needed wherever verification emails cannot be delivered yet.**

### Privacy settings take effect (audit B23)
- `privacy.profileVisibility: "nearby"` opens `GET /users/:uid/public` to verified neighbours of Hoods whose centre is within 5 km of the profile owner's, as well as their own Hood. `"neighbourhood"` (the default) is unchanged. Blocks still apply. It is the profile owner's setting that counts, not the viewer's.
- `privacy.messaging: "contacts"` ("Only people I've messaged") lets someone start a new conversation only if the recipient has sent them a message before, in any conversation between the two. It used to refuse everyone, like `"nobody"`. Existing conversations carry on under every setting, as before.

### Account deletion, 30 days after deactivation (audit B5)
Runs as a background job per account, only when `DATA_DELETION_MODE=live` (`dry-run`, the default, logs what would go and changes nothing).

| What | What happens to it |
| --- | --- |
| Posts, listings, comments, group posts | Deleted (comment counts adjusted) |
| Uploaded files | Deleted from storage |
| Group memberships and join requests | Removed. A group they alone ran passes to its longest-standing member, or is archived if nobody is left |
| Hood Lead role, notifications, email-confirmation links, other people's blocks on them | Removed |
| Firebase sign-in | Deleted |
| The user record | Emptied of everything personal and marked `purgedAt`. The uid remains |
| Conversations | **Kept for the other person, both sides.** The deleted person's uid is replaced, in `participantUids`, `members`, `startedBy`, `lastMessage` and every message's `senderUid`, by the stand-in `"deleted-user"`, whose card is `{ uid: "deleted-user", displayName: "Deleted User" }`. `POST /conversations/:id/messages` to such a conversation is `403 "This person has deleted their account, so they can't receive messages."` |
| Moderation cases, reports, audit events | Kept, with the bare uid |

- `GET /users/me` for a deleted account: `410 "This account has been deleted."` For an account deactivated more than 30 days ago while deletion is live: `410 "This account was deactivated more than 30 days ago and can no longer be restored."` In `dry-run` and `off`, signing in still restores the account however long it has been.
- Author cards for a deleted account are `{ uid, displayName: "Deleted User" }`.
- The only owner is never deleted: an error is logged until the role is handed on.

### Media is deleted with its content (audit B13)
An hourly sweep deletes stored files that nothing uses, in the same `DATA_DELETION_MODE`. A file counts as in use while a live post, listing or group, or someone's profile, has its URL; for one hour after its post or listing is deleted by its author; and for 31 days after staff remove the content (the appeal window). An upload never attached to anything is kept for 24 hours. Content restored after its window comes back without its media.

### Left as they are
- **Rate limits** keep the numbers in §26 (10/s, 60/min, 500/h), per person.
- **The IP lookup** behind `/api/ip-location` (ip-api.com) stays.
- **Moderators** may see the addresses in verification attempts and the verification queue. The profile `location` on `GET /admin/neighbours/:uid` remains admins-only, as §13.3 says.


## 28. Hoods may overlap (2026-10-10)

**Why:** Hoods are circles, and circles that may not overlap leave gaps between neighbouring areas where people live. Everyone in a gap had to ask to join a Hood and wait for staff (§16). Allowing overlap closes most gaps while every address still belongs to one Hood.

### Which Hood an address belongs to
Of the open Hoods whose radius covers the point, the one with the lowest **d² − r²** (d: distance from the point to the Hood's centre, r: the Hood's radius). Where two circles overlap, this splits the shared ground along the straight line through the two points where the circles cross, so a bigger Hood keeps proportionally more of it. It is not the nearest centre: a point can belong to a big Hood while being nearer a small one's centre. Ties go to the older Hood (lower id). `POST /users/me/verify-location` uses this; its responses are unchanged.

### What staff may not do
Hoods may overlap, but not over another Hood's centre. Archived Hoods don't count; paused ones do, as they may reopen.

| Request | `409` when |
| --- | --- |
| `POST /admin/hoods`, `POST /neighborhoods` | The new centre is inside another Hood: `"This centre is inside {names}. Hoods can overlap, but not over another Hood's centre: move it."` |
| | The new radius covers another Hood's centre: `"This radius would cover the centre of {names}. Hoods can overlap, but not over another Hood's centre: shrink it or move the centre."` |
| `PATCH /admin/hoods/:id` with a larger `radiusMeters` | It would cover another Hood's centre: `"That radius would cover the centre of {names}. Hoods can overlap, but not over another Hood's centre: choose a smaller one."` |
| `PATCH /admin/hoods/:id` with a new `center` (since 2026-10-13) | The same checks and messages as a new Hood, with the new centre and the new (or current) radius, leaving out the Hood itself. A `center` equal to the current one is not a move. |

With that rule, every Hood keeps its own centre and the ground around it.

### Unchanged
- **Members stay where they are.** Creating, moving or resizing a Hood moves the boundary for address checks from then on; nobody already verified is moved. The 90-day cooldown on moving yourself (§26) applies as before.
- **Ask to join** (§16) still serves addresses outside every Hood.

### Web
`/admin/hoods/new` and the Boundary map on `/admin/hoods/:id` draw the Hoods around the centre (from `GET /admin/hoods/near`, so not limited to one city or one page) and a dashed line where circles cross. Archived Hoods appear as a faint dotted outline marked "(archived)", with no dividing line, and don't count towards the form's checks. The new-Hood form and the "Edit boundary" dialog on `/admin/hoods/:id` show the same 409 messages before submitting, and list the Hoods the circle shares ground with. On both, the admin sets the centre by clicking the map or dragging its pin (to 6 decimal places), by typing it, or by pasting "lat, lng" into either box; typed points move the pin. The mock store applies the same rules (`apps/web/src/lib/hood-placement.ts`).

## 29. Seeing your Hood before joining it (2026-10-14)

**Why:** neighbours were verified into the wrong Hood with no chance to stop it. A typed address was looked up with fallbacks that could drop the street (matching the middle of the city, or a street of the same name elsewhere), a failed GPS fell back to the network's location (a city at best), and verification put them in whichever Hood the point landed in, without saying which.

### API
| Request | Response |
| --- | --- |
| `POST /users/me/verify-location/preview` `{ lat, lng }` | Changes and records nothing. Inside a Hood: `{ hood: { id, name, city }, distanceMeters, nearbyHoods: [] }`, plus `cannotJoin` (the §26 message) when a verified neighbour may not move Hood yet. Outside every Hood: `{ hood: null, nearbyHoods }` as in §16. `400` for an invalid point. 30 a minute. |
| `POST /users/me/verify-location` with `neighborhoodId` | Optional: the Hood the neighbour confirmed from the preview. When the point isn't in it, `409` and nothing changes or is recorded: `"That pin is in {actual}, not {chosen}. Check it and confirm again."`, or `"That pin isn't in {chosen} any more. Check it and confirm again."` outside every Hood. Without it, unchanged. |

### Web onboarding
- **Location first.** `/onboarding` asks for the device's GPS location on arrival (high accuracy), unless there's already an address from a draft or an earlier attempt. The address found there fills the fields, which stay editable; editing them keeps the GPS pin ("Find the address above instead" looks up the typed address instead, for someone not at home). There is no network (IP) fallback any more: `/api/ip-location` is no longer used by onboarding.
- **Street, area and city, all required.** `GET /api/geocode?street&area&city` (each up to 100 characters; `400` without all three) returns `{ lat, lng, precision }`. A street counts only within 3 km of the area's middle; otherwise `precision: "area"` and the pin is the area's middle, which the neighbour must move onto their home before going on. `404` when neither the address nor the area is found. `GET /api/reverse-geocode` now returns `{ address, parts: { street, area, city } }`.
- **Confirm on the map.** The pin can be dragged, or the map tapped to move it. Each time it settles, the page asks the preview and shows the Hood ("This pin is in Bodija"), and the button reads "Yes, join Bodija". It passes that Hood as `neighborhoodId`; a `409` brings them back to the map with the message.

## 30. Push to the mobile app (2026-10-20)

The mobile app (`apps/mobile`) registers each phone for push. Every notification already goes through `NotificationsService.notify()` (and `notifyBulk()` for broadcasts); both now also push, after the notification is stored.

### Endpoints (signed in; open to suspended accounts, whose notices are notifications too)
| Request | Response |
| --- | --- |
| `PUT /push/devices` `{ token, platform: "ios" \| "android" }` | `204`. Idempotent: the app calls it on each launch. The token moves to the caller if another account had it (a shared phone). At most 10 phones per person; the one unused longest is dropped. `400` for a token the push provider can't use (Expo: `ExponentPushToken[…]`). 10 a minute |
| `DELETE /push/devices/:token` (URL-encoded) | `204`. Logout on this phone. Removes it only if it is the caller's; otherwise does nothing |

`POST /auth/logout-everywhere` also removes every phone. Account deletion removes them (`AccountLifecycle`, counted as `pushDevices` in the dry run).

### What is pushed
- **Who:** the recipients `notify()` already chose (not the actor, not people who blocked them, no deactivated accounts).
- **Preferences:** a notification with a `category` is pushed only if the person's `preferences.notifications[category].push` is on, using the defaults (contract §10) when they never changed it. Urgent alerts can't be turned off (§10). Notifications without a category (account and safety notices) and broadcasts are always pushed.
- **Payload:** `title` and `body` as stored; `data: { href, type, kind?, subjectId? }`. `href` is the web route (`/p/<id>`); the app opens the same path, or its notifications list for a screen it doesn't have yet.
- **Delivery:** in the background, never holding up the request. A failure is logged and dropped (the notification is already in the app). Tokens the provider reports as unregistered (`DeviceNotRegistered`) are deleted.

### Provider
`PUSH_PROVIDER` picks the adapter, like `EMAIL_PROVIDER`: `expo` (default, Expo's push service, which reaches both FCM and APNs with the credentials stored in the app's EAS project) or `log` (tests). `EXPO_ACCESS_TOKEN` is only needed when "enhanced push security" is on for the Expo project. Only push tickets are read; receipts are not fetched yet.

## 32. Sponsored items in the feed (2026-10-27)
Ads admins run in neighbourhood feeds (spec: `docs/feed-redesign-spec.md` §5). Types: `@myhoodora/api-contract/ads`.

### The feed with ads: `GET /feed/hood/:id`
Query: `session` (required: an id the app makes up whenever the feed opens or is refreshed, 8–64 of `A–Z a–z 0–9 - _`), `limit` (1–30, default 10), `cursor` (the previous page's `nextCursor`, as given), `category`, `supports` (newer formats the app can show, comma-separated: `listings`; without it, those ads are never sent, so older app builds don't get a card they can't show).

Returns `{ items, nextCursor }`. Each item is `{ type: "post", data: Post }` or `{ type: "ad", slotId, data: FeedAd }`; `nextCursor` is null at the end. The posts, their order and the access rules are exactly those of `GET /posts/neighborhood/:id`, **which is unchanged**, so older app builds keep working.

- **Placement** (defaults, admin-tunable): no ad before the 4th item; then one every 6–8 posts; never two in a row; never the last item of the feed; none on a page with fewer than 3 posts; none in a filtered feed (`category`). The cursor carries the placement, so pages continue as one feed: slots never move or repeat, and the same page asked for again has the same ads. A cursor that doesn't decode answers `400` ("refresh").
- **Which ad:** live now (`active`, between `startsAt` and `endsAt`, not deleted), aimed at this neighbourhood (everyone, these neighbourhoods, or every neighbourhood in these cities), not hidden by this neighbour, and seen fewer times today (Lagos time) than its daily cap, counting this session's placements. Chosen by priority (1–10), avoiding the previous ad's format when another is eligible.
- **`FeedAd`** has only what's shown: `advertiser { name, logoUrl }`, `primaryText`, `headline`, `cta { type, label, url | phone } | null`, `media[]` (`url`, `kind`, `posterUrl` for videos), `cards[]` (carousel: `imageUrl`, `headline`, `url`), `background` (announcements: a colour name), `why` (for "Why am I seeing this?"); for `listings` ads also `seller { uid, name, photoURL }` (the advertiser is the seller) and `listings[]` (`_id`, `title`, `priceNaira` (null = free), `negotiable`, `photoUrl`: their newest available items, at most 4 (`PROMOTED_ITEMS_SHOWN`)) and `listingsTotal` (how many they have available in all), with `cta { type: "shop", label: "See all from Ada" }` and no url. Never its targeting, stats or internal title. Label it **Sponsored**.

### What neighbours do
- `POST /ads/events` body `{ events: [{ adId, type, sessionId }] }` (1–50) → `{ recorded }`. `type`: `impression`, `click`, `video_play` (a video started playing), `unmute` (sound turned on), `swipe` (a carousel swiped), `why` ("Why am I seeing this?" opened). Send an impression once an ad has been at least half on screen for a second, once per feed session; a click when the button, media or advertiser is tapped. Each counts **once per neighbour, ad, feed session and kind** (a unique key), so resending is safe. Unknown ads are ignored. Fire and forget: never hold up the screen.
- `POST /ads/:id/hide` body `{ sessionId? }` → `{ hidden: true }`. Never shown to them again. Repeat-safe.
- `POST /ads/:id/report` body `{ reason, sessionId? }` (`reason` as for other reports) → `{ reported: true }`. Counted once per neighbour (in the ad's stats) and hides it for them.

### Managing ads (admins and the owner: capability `ads.manage`)
Every change below is in the audit log (`ad_create`, `ad_update`, `ad_activate`, `ad_pause`, `ad_end`, `ad_to_draft`, `ad_delete`, `ad_settings`). Others get `403`.

- `GET /admin/ads?status&q` → `AdminAd[]` with quick `stats`. `GET /admin/ads/:id` → one.
- `POST /admin/ads` → a draft. `PATCH /admin/ads/:id` → edit (send what changes). `PUT /admin/ads/:id/status` body `{ status: "active" | "paused" | "ended" | "draft" }`.
- `DELETE /admin/ads/:id` → `204`. Soft: it leaves the feed and the list; its stats stay (`GET /admin/ads/:id/stats` still answers).
- `GET /admin/ads/:id/stats?from&to` (default the last 30 days) → `{ impressions, reach, clicks, ctr, hides, reports, videoPlays, unmutes, swipes, whyOpens, from, to, daily: [{ day, impressions, clicks }] }`. `ctr` is clicks per 100 impressions.
- `GET /admin/ads/settings` · `PATCH /admin/ads/settings` → `{ enabled, firstAfter, minGap, maxGap, minOrganic }`.

**Media:** upload with `purpose: "ad"` (`POST /media`, `/media/direct`; admins only; photos and videos, the usual type and size checks). An ad may only use files uploaded through myHoodora; images must be at least 600 px wide. The storage sweep keeps an ad's files while the ad exists.

**Formats and what going live needs** (a draft may be unfinished):

| Format | Needs |
|---|---|
| `image` | text, one image, a button |
| `video` | text, one video with its poster image, a button |
| `carousel` | 2–10 cards (image, headline, link) |
| `announcement` | text; no media; optional `background` and button |
| `business` | text, the business's logo, one image, a button |
| `listings` | `sellerUid` (a neighbour with an account); text optional; no media, cards or button (the seller's own photos and "See all from …") |

A `call` button needs `ctaPhone`; any other needs `ctaUrl` (https). The end date must be after the start date.

**A seller's listings (`listings`, 2026-10-29).** An admin promotes a neighbour's For Sale items by making a `listings` ad with their `sellerUid` (`AdminAd.seller` gives staff their name). The feed fills the card from the seller's available listings at that moment; with none available, or for a neighbour who has blocked the seller, the ad isn't placed. While the ad is live, neighbours in the places it reaches may open the seller's listings (`GET /listings/:id`) and see all of them (`GET /listings?seller=<uid>`), even from another neighbourhood, and so message the seller about one; when it ends or is paused, that access ends with it. Nothing else of the seller's is opened up. Taps on an item or the button count as clicks. The app shows a single item centred over a blurred copy of its photo, and several as a slider with dots that ends in "See all N items" when there are more than 4.

## 33. Feedback prompts and store reviews (2026-10-27)
Questions admins ask neighbours in the app, and when the app asks for an App Store / Play Store review. Types: `@myhoodora/api-contract/prompts`.

### Kinds and layouts
- **Kinds:** `stars` (1–5), `thumbs` (1 up, 0 down), `poll` (2–6 options, each `{ id, label, emoji? }`), `nps` (0–10, "how likely are you to recommend…"), `open` (a written answer). Each may take a comment: `commentMode` `off`, `optional` or `required` (`open` always requires it).
- **Layouts:** `sheet` (from the bottom), `dialog` (a card in the middle), `feed` (a card at the top of the feed). `accent` names a colour; `emoji` heads it.

### When a prompt shows
The app reports what the neighbour does: `POST /engagement/signal` body `{ key, subjectId? }` → `{ prompt | null, storeReview }`. Keys: `app_open`; actions `post_created`, `comment_created`, `listing_created`, `listing_sold`, `event_rsvp`, `message_sent`, `address_verified`, `recommendation_posted`; features `search`, `for_sale`, `events`, `groups`, `messages`, `notifications`, `saved`, `profile`. Fire and forget; counts each one.

A prompt is returned when it is live (active, within its dates), its trigger matches (`action`/`feature` from the `triggerCount`th time; `open` on app open; `manual` on app open once sent), the neighbour is in its audience (neighbourhoods, cities, days since joining), hasn't answered it, hasn't been shown it `maxShows` times, and wasn't shown any prompt within the cooldown (default 14 days; manual prompts skip it). Highest `priority` first. Show it after `delaySeconds`.

- `POST /prompts/:id/shown` when it appears (counts toward its limit, starts the cooldown). `POST /prompts/:id/dismiss` when closed unanswered.
- `POST /prompts/:id/respond` body `{ value?, optionId?, comment?, contextKey?, subjectId?, platform? }` → `{ thanks }`. Once per neighbour (`409` after). Checked against the kind.
- `GET /prompts/:id` (opened from a notification): `404` once closed, `409` if already answered.

**Store review:** `storeReview: true` means call the platform's review prompt now (`expo-store-review`). It's true exactly at a milestone (default: 5th post, 1st sale, 3rd RSVP), once they've been here 7 days, and at most every 120 days; the stores cap it further. No question is asked first (Google Play forbids asking "do you like us?" before its card), and never both a prompt and a review at once.

### Managing (admins and the owner: `feedback.manage`; audited)
- `GET /admin/prompts?status&q` (with `shown` and `responses`), `GET /admin/prompts/:id`, `POST /admin/prompts` (a draft), `PATCH /admin/prompts/:id` (once answered, the kind, question and options are fixed: `409`), `PUT /admin/prompts/:id/status`, `DELETE /admin/prompts/:id` (soft).
- `POST /admin/prompts/:id/send`: manual prompts only, once. Live from then; with `push: true` its audience also gets a notification opening `/feedback/<id>`.
- `GET /admin/prompts/:id/results` → `{ shown, dismissed, responses, responseRate, average, distribution, nps?, comments[] }` (comments carry the neighbour's name and Hood: staff only). `GET /admin/prompts/:id/export.csv`: every answer, formulas defused.
- `GET /admin/prompts/settings` → `{ cooldownDays, storeReview: { enabled, milestones, minDaysSinceJoin, cooldownDays } }`; `PATCH` takes `cooldownDays`, `storeReviewEnabled`, `storeReviewMilestones`, `storeReviewMinDaysSinceJoin`, `storeReviewCooldownDays`.

## 34. App config and the analytics question (2026-11-07)

App usage analytics (Firebase Analytics, mobile, production builds) is opt-in: the feed asks once, and Settings → Privacy changes it. The choice is kept on the phone (`apps/mobile/src/core/analytics`).

- `GET /app-config` (public, since 2026-11-10) → `{ analytics: { reaskDays }, links: { hoodoraAiStudio } }`: days before the app asks again someone who said no (`0` never asks again), and the AI Studio address while myHoodora AI links go there (`null`: the website's `/ai` page).
- Admins set it in Admin → Settings → Platform: `GET /admin/settings` includes `analyticsReaskDays` (default `180`); `PATCH /admin/settings` takes it, an integer from 0 to 730 (`settings.manage`; audited as `settings_update`).
- myHoodora AI link (2026-11-10): `GET /admin/settings` includes `hoodoraAi: { target: "page" | "studio", studioUrl }` (default `studio`, `https://studio.myhoodora.com/`); `PATCH /admin/settings` takes it (`studioUrl` must be https and is kept while `page` is chosen). The website's `/ai` redirects to the studio while it's chosen (`apps/web/src/proxy.ts`), and the app's Menu opens it in the browser.
- When to ask is decided by `shouldAskAnalytics` (`packages/api-contract/src/app-config.ts`): never answered; or answered under an older analytics policy (`ANALYTICS_POLICY_VERSION`); or a no older than `reaskDays`. A yes is never asked again for time alone. Until `/app-config` has loaded, a no stays a no.
- App updates (2026-11-16): `/app-config` also returns `updates: { android, ios }`, each `{ latest, minimum, storeUrl }` (`storeUrl` `null` while the app isn't in that store). `GET /admin/settings` includes `appUpdates` (same shape, `storeUrl` `""` for none; default `1.0.0`/`1.0.0`, the Play page for Android, none for iOS); `PATCH /admin/settings` takes it: versions are `major.minor.patch`, `minimum` no newer than `latest`, `storeUrl` https or empty. The app compares its store version (`expo-application` `nativeApplicationVersion`) with `storeUpdateStatus`: below `minimum`, a blocking "Time to update" screen that only opens the store; below `latest`, a "New version available" sheet that can be skipped (it comes back after 3 days, or straight away for a newer `latest`). Separately, a downloaded over-the-air update (EAS Update) shows a "Restart to update" banner (`apps/mobile/src/features/updates`).
- Automatic app versions (2026-11-16): `GET /admin/settings` also includes `appUpdatesAuto: { fromStores, requireAfterDays }` (default `true`, `30`; `PATCH` takes it, days 0 to 365) and the read-only `appStoreStatus.{android,ios}: { version, url, checkedAt, problem }`; each `appUpdates` rule carries a read-only `latestSince`. Every 6 hours (`APP_UPDATES_WATCH`, on by default) the API reads each store: the App Store through Apple's public lookup (`IOS_BUNDLE_ID`, `APP_STORE_COUNTRY` `ng`), Google Play through the Play Developer API's production track (only fully rolled-out releases; the version is read from the release name; needs `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`). With `fromStores`, Latest rises to the live version (never down) and `latestSince` is set; a Latest changed by hand sets it too. Once `requireAfterDays` have passed since `latestSince`, Minimum rises to Latest, but never above the store's version. An empty store page is filled in from the store. Changes are audited as `settings_update` by "Store check" (`system:store-check`). `POST /admin/settings/app-updates/check` (`settings.manage`) runs a check at once and returns the settings (`apps/api/src/platform/app-version-rules.ts`, `app-version-watcher.service.ts`).

## 35. Signing in to myHoodora AI (2026-11-12)

Off unless `AI_INTEGRATION_ENABLED=true` (404 otherwise). The full interface, including the token endpoint myHoodora AI's server calls, is [integrations/myhoodora-ai.md](./integrations/myhoodora-ai.md); the flow is in [authentication.md](./authentication.md#signing-in-to-myhoodora-ai). The one route the web relies on:

### `POST /oauth/authorize` (Bearer ID token; works for suspended and closed accounts)

Body: the request's `response_type`, `client_id`, `redirect_uri`, `scope`, `state`, `nonce`, `code_challenge`, `code_challenge_method` as received (types in `packages/api-contract/src/oauth.ts`), and optionally `decision: "cancel"`. Throttled to 30 a minute.

- `400`: the app or its return address isn't registered. Show an error; redirect nowhere.
- `200 { kind: "redirect", url }`: go there (a full navigation). It carries a code, or an OAuth error (`access_denied` with `cancelled`, `email_unverified`, `account_suspended`, `account_closed`; `invalid_request`).
- `200 { kind: "step", step }`: `age_check`, `terms` or `reactivate` (send them to that page and return afterwards), or `email` (ask them to confirm it, then call again).

### `GET /integrations/ai/subjects/:sub` (myHoodora AI's server only)

Not for the web or the app. Authenticated by a client assertion (`Authorization: Bearer <assertion>`, audience `<issuer>/api/v1/integrations/ai`); errors are `{ statusCode, message, code }`. Shape and meaning: contract §7.1. Account events to myHoodora AI are outgoing webhooks (contract §8) and have no route here.

## 36. Content filter (2026-11-16)

Objectionable text is refused wherever people write something others see (App Store guideline 1.2). Unlike the kindness reminder (§12, a nudge), this is enforced by the API: `400` with the message "Please rephrase: this contains words that aren't allowed on myHoodora. See the Community Guidelines." The apps show it as written.

- **Where** (`@AllowedText()` in `apps/api/src/moderation/allowed-text.decorator.ts`): posts (`message`, `content`, poll option text, event location, thanked name, alert place label), post edits, comments, chat messages and edits, group chat titles, listings (title, description), groups (name, description), business applications (description), profile `displayName` and `bio` (also in onboarding). Not on text only staff read: reports, appeals, Hood requests, support.
- **What** (`apps/api/src/moderation/content-filter.ts`): a short built-in list (sexual content and solicitation, slurs, the worst swear words) plus first-person threats to kill ("I will kill you", "we go kill am"), plus admins' words. Whole words only, so innocent words that contain a term pass ("Scunthorpe", "Essex", "Nigeria"). Text and terms are folded the same way first: lower case, no accents, look-alikes inside words (`p0rn`, `sh!t`), letters repeated three or more times (`fuuuck`), and spelled-out letters (`f.u.c.k`). Doubled letters are kept, so a slur can't fold into "Niger". `word*` also matches longer words starting with it.
- **Admins** (`settings.manage`): `GET /admin/settings` includes `blockedTerms` (the admins' words; built-ins aren't listed). `PATCH /admin/settings` takes it, up to 500 terms of at most 60 characters, stored trimmed, lower case and without duplicates. They apply at once on the instance that saved them and within a minute on the others. Audited as `settings_update`.
- **Emoji** (2026-12-15): a term with no letters or digits and at least one emoji is matched as written anywhere in the text, whatever the skin tone. Plain punctuation is never a term.
- **Nudge words** (2026-12-15): `nudgeTerms`, with the same limits and folding, feed the Kindness Reminder (§22) instead: the writer is asked to think again and can still post. Two tiers, as Nextdoor (Kindness Reminder), Facebook (keyword blocking) and Instagram (Hidden Words) run them.
- **Blocked sites** (2026-12-17): `blockedSites` on `GET`/`PATCH /admin/settings`, up to 500. Any form is accepted (`https://www.Scam.ng/win`, `*.scam.ng`) and kept as the bare site (`scam.ng`), which also covers everything under it (`win.scam.ng`, never `notscam.ng`); entries that aren't site names are dropped. Wherever `@AllowedText()` applies, text that links there is refused with 400 "Links to {site} aren't allowed on myHoodora. Please remove the link." Such links never get a preview card, cards already on posts disappear as soon as the site is blocked, and a link that redirects to a blocked site gets none.
- **Try a sentence** (2026-12-15): `POST /admin/settings/words/check { text, blockedTerms?, nudgeTerms? }` → `{ verdict: "blocked" | "nudge" | "fine", source: "built_in" | "admin" | "threat" | null, term, nudge: { reasons, term } | null }`, with the saved lists or the unsaved ones sent. Names only the admins' own words, never a built-in one. Nothing is stored.

## 37. Hood Team: official posts, content bank, activation, daily prompts (2026-11-17)

So nobody arrives to an empty Hood (plan: [product/hood-activation-plan.md](./product/hood-activation-plan.md); content: [product/hood-content-bank.md](./product/hood-content-bank.md)). Code: `apps/api/src/hood-content/`, types `packages/api-contract/src/hood-content.ts`.

- **The Hood Team account** (uid `myhoodora-hood-team`, created on start, nobody can sign in). Its posts and comments carry `author.kind: "team"`; apps show "Official · Hood Team". `GET /users/myhoodora-hood-team/public` works from any Hood (`kind: "team"`). Notifications are never written to it.
- **Authors** (posts and comments): `author.kind` (`"team"`, absent for neighbours) and `author.staff: true` for moderators, admins and owners ("Staff" label).
- **Posts**: `source: "team"` and `pinned: true` (Hood Team posts pinned until a date). `GET /feed/hood/:id` and `GET /posts/neighborhood/:id` put up to 2 pinned posts on top of the **first page only** (no cursor/`skip`, `since` or `q`), outside `limit`, and leave them out of every other page. Clients page by the non-pinned posts (`nextCursor` already does; `skip` must count only non-pinned posts).
- **`GET /hood-content/starters`** (any signed-in person): up to 6 `{ code, category, text }` conversation starters filled in for the caller's Hood, "Introduce yourself" (S01) first; `[]` before joining a Hood.
- **Admin** (`/admin/hood-content`, `admin.access` to read; writes need `content.manage`, admins and owner; all audited):
  - `GET items?tag&q&active`, `POST items`, `PATCH items/:id` (text, poll, pin days, `cityVariants: [{ city, body }]`, `active`), `DELETE items/:id`, `POST items/import { markdown, overwrite? }` → `{ added, updated, unchanged, problems }`.
  - `POST compose` `{ hoodIds | cities | allHoods, itemId?, message?, category?, pollOptions?, pollDays?, eventDate?, eventLocation?, mediaUrls?, pinDays?, runAt? }` → `{ batchId, hoods, scheduled, alreadyScheduled, needsLocalDetails }`. `{hood}`/`{city}` are filled per Hood. Text still containing `[FILL: …]` is never posted (the Hood's city version is used when there is one). No alerts.
  - `POST activation` `{ target, startDate?, skipIfPostsAtLeast? (15) }`: the ten-day plan (`domain/schedule.ts`) in Hoods with fewer posts than the threshold; once per Hood and item, however often it is applied.
  - `GET scheduled?status&source&hoodId&batchId&limit`, `POST scheduled/:id/cancel`, `POST batches/:batchId/cancel`.
  - **Events** (Admin → Events, 2026-12-30): posted with `compose` (`category: "event"`; the date rules of §23 are checked at once, and `runAt` must be before the event). `GET events?when=upcoming|past` → `TeamEvent[]`, one per batch, with each Hood's status and the going/interested totals. `POST events/:batchId/take-down { reason, note? }` → `{ cancelled, removed }`: stops the copies still waiting and removes the posted ones in every Hood; people going are told (§23). An event sent to several Hoods (`multiHood` on the post) is left out of the "from nearby" posts in other Hoods, where it would repeat. Neighbours get no new-event notification for Hood Team events; reminders to people who answered work as usual.
  - `GET daily`, `PATCH daily { enabled, hour, minNeighbours }`, `PUT daily/calendar/:date { code | null }`: one prompt a day at `hour` Lagos time in every open Hood (Hoods in their activation plan that day are skipped); chosen days override a Monday-aligned rotation of the `daily` items.
  - `PATCH posts/:id/pin { days }` (0 unpins; Hood Team posts only).
- Every post goes out through the `hood-content.publish` job; a retried job returns the post it already made (`clientId = hc-<scheduled id>`).

## 38. Post audiences and shared links (2026-11-17)

Nextdoor's model ([product/hood-activation-plan.md](./product/hood-activation-plan.md) §8). Rules in one place: `apps/api/src/posts/domain/visibility.ts` (`postAccess`), tested over the whole table.

- **Audience** (`visibility` on `POST /posts`): `neighbourhood` (default; "My neighbourhood"), `nearby` (also verified neighbours of Hoods within 5 km), `anyone`. Alerts are always `neighbourhood`. Since 2026-12-16 the web and app composers start on `nearby` ("Nearby too"; events on `anyone`); a request without `visibility` still gets `neighbourhood`. `PATCH /posts/:id { visibility }` (author) may only **narrow** it (400 otherwise); `message` is now optional on that route.
- **Reading** (`GET /posts/:id`): own and followed Hoods, staff, and anyone in the audience get the post. Outside the audience it comes back with `access: "teaser"`: same shape, but `message`/`content` empty, no media, poll, place, names (`author.displayName` = "A neighbour in {Hood}", `authorUid` empty). An Anyone post read by someone not yet in a Hood has `access: "read_only"`.
- **Taking part** (react, comment, like/delete own comment): the post's Hood, a Hood the person follows (§31; decided 2026-11-17: followers react and reply, they no longer only read), or a verified neighbour in its audience; 404 otherwise. New posts, poll votes and event RSVPs stay with the person's own Hood. Comment threads follow reading.
- **`GET /public/posts/:id`** (no sign-in; 60/min; `Cache-Control: public, max-age=60`): `PublicPostPreview` (`packages/api-contract/src/types.ts`). `mode: "full"` for Anyone posts: text, media, poll results, event, price, first 2 replies, **initials only**. `mode: "teaser"`: Hood, category, counts, time, `author.name: "A neighbour"`. Hood Team posts show the team's name. 404 unknown, 410 deleted/removed/author gone/Hood archived.
- **Web**: `/p/<id>` for someone without a session is rewritten to `/shared/p/<id>` (address unchanged; `lib/routes.ts` `sharedPostRewrite`), `noindex`, with a generated 1200×630 link-preview image (~50 KB, no photos).

## 39. Official notices, "Show first", broadcasts in full (2026-11-17)

- **Ads** (`/admin/ads`, §32): `official: true` = a notice from myHoodora itself. The feed shows `advertiser: { name: "myHoodora", logoUrl: <app icon>, official: true }` and apps label it "Official · myHoodora", never "Sponsored"; "Why am I seeing this?" says it's a team notice. `pinned: true` ("Show first") = the first item of the **first page** of every feed it reaches (`slotId: "<session>:top"`), even when the Hood has no posts; it never takes a slot between posts and doesn't compete on priority (highest priority wins if several). Daily cap still applies. The button is now optional for every format (with one, it still needs its link or phone). `primaryText` up to 1,000 characters; line breaks are kept and shown.
- **Likes and "stop showing it once…"** (any ad): `likeable: true` puts a Like button and count under it; the feed sends `likes: { count, mine }`. `PUT /ads/:id/like` / `DELETE /ads/:id/like` → `{ liked, count }` (400 if the ad doesn't allow likes; repeat-safe). `retireOn: ("like" | "click")[]` stops showing it to a neighbour once they've liked it / tapped its button (sent to the app as `retireOn` so it can thank them; the card stays until the next refresh). `totalCapPerUser` (1–100, null = off) stops it after that many impressions in all, across days. "Got it" (official notices) = Hide. Stats gain `likes`.
- **Broadcasts** (`POST /admin/broadcasts`): `body` up to 1,000 characters, line breaks kept. They link to `/notifications`: apps open such notifications **in place, in full** (no new screen), and a push tap returns to the existing list instead of stacking another.
- **Hood Team** photo: the app icon (`apps/web/public/logo/app-icon.png`).

## 40. Invite codes and referral paths (2026-11-17)

Plan: docs/product/hood-activation-plan.md WP-E. Types: `@myhoodora/api-contract/invites`.

- **Codes.** Every neighbour has a short personal code (`ADA7K`: three letters of their name + characters nobody misreads; made the first time it's asked for; unique). Links: `https://myhoodora.com/i/<code>` (personal), `?src=qr` (printed poster). Every link a neighbour shares carries `?ref=<code>` (posts, listings), so shares count as invites.
- `GET /invites/me` → `InviteSummary { code, link, joined, verified, verifiedInMyHood, people[≤20] { name: "Ada O.", hoodName?, verified, joinedAt }, invitedBy: { name } | null, askWhoInvited }`. **Only invitees who verified their address and passed the age check count** (`verified`).
- `POST /invites/claim { code? | uid?, via }` → 201 `{ invitedBy: { name } }` (first name). `via`: `link | post | badge | group | qr | code | asked`. `uid` (from "Who invited you?") must be a verified neighbour in the claimant's Hood. Rules: the first answer stays (same again: 201; different: 409); own code 400; Hood Team 400; two people can't invite each other (400); unknown code 404; only for accounts made since 17 Nov 2026 and within 30 days of joining (400). Throttled 10/min.
- `POST /invites/me/dismiss` → 204: close "Who invited you?" without answering. `askWhoInvited` is true for people who joined since 17 Nov, haven't answered and haven't closed it.
- `GET /public/invites/:code` (no sign-in, cached 5 min) → `{ code, inviter: { firstName }, hood: { name, city } | null, badge }`; 404 unknown/closed. `badge` is the one their avatar already shows (null while badges are switched off). Never the full name or anything else.
- Staff: `GET /admin/invites?from&to&hoodId&limit` (`admin.access`) → `{ totals, people[] { uid, displayName, code, hood, joined, verified }, hoods[] }`, sorted by verified; `&format=csv` downloads it (formula-safe). `PUT /admin/invites/:uid { code | null, reason }` (`engagement.manage`, admins and owner) reassigns or voids the credit; audited (`invite_reassign`, `invite_void`).
- **Priority verification:** `GET /admin/verification` lists newcomers invited by a then-verified neighbour first, with `invitedBy { uid, displayName, verified, hoodName }`. Their address is still checked.
- Clients keep the code someone arrived with (first wins for 30 days; one typed at sign-up replaces it) and claim it once they're signed in and past the age check.

### 40.1 Flagged invites, staff controls, posters and app links (2026-11-17)

- **Device and network:** `POST /invites/claim` takes an optional `device` (the app's Android ID / iOS vendor id, or the browser's own random id; 8–64 of `A–Z a–z 0–9 _ -`), and `GET /invites/me?device=` records the inviter's own. The API keeps only salted one-way hashes (`INVITE_HASH_SALT`) of the device and the request's IP address, never the values.
- **Flags** (`GET /admin/invites/flags`, `admin.access`) → `InviteFlagGroup[]`: invites from the last 90 days, not yet reviewed, that look like one person: `same_device_as_inviter`, `shared_device` (2+ from one phone), `shared_network` (5+ from one network; an estate's Wi-Fi can be fine). Flagged invites still count until staff remove the credit. The leaderboard and CSV gain `flagged`.
- `GET /admin/invites/people/:uid` (`admin.access`) → `StaffInviteView { code, invitedBy { uid, displayName, code, via, at, vouched, changedByStaff, reviewed } | null, flags, joined, verified }`; shown on the neighbour's admin page with **Credit someone else** / **Remove credit** (`PUT /admin/invites/:uid`) and **It's fine** (`POST /admin/invites/:uid/reviewed { reason }` → 204), all `engagement.manage` and audited (`invite_reviewed`).
- **QR poster:** `/i/<code>/poster` (public, noindex, the same first name and Hood as `/i/<code>`) and `/invite/poster` (your own, signed in): A4, the app icon, a QR to `/i/<code>?src=qr` and the code. The app's Invite screen opens it in the browser to print or save as PDF.
- **Play Store installs:** the invite page's Play link carries `referrer=ref=<code>[&src=qr]`; the Android app reads it once on first launch (`expo-application` `getInstallReferrerAsync`) and keeps the code for sign-up.
- **App links:** `/.well-known/assetlinks.json` (from `ANDROID_SHA256_CERT_FINGERPRINTS`, the Play App Signing key's SHA-256; empty until set) and `/.well-known/apple-app-site-association` (team `P8TFVK9UYF`, override `APPLE_TEAM_ID`) cover `/p/ /i/ /for-sale/ /g/ /profile/`. The app declares the same hosts and paths (`intentFilters` autoVerify, `associatedDomains`); `+native-intent` maps `/profile/<uid>` to `/u/<uid>` and keeps a link's `?ref=`. Takes effect with the next store build.

## 41. Festive seasons (2026-11-17)

Plan WP-D. Types: `@myhoodora/api-contract/seasons`.

- `GET /app-config` gains `season: Season | null`: the season on now, or the next one starting within 24 h (so apps switch on at the minute without asking again); overlaps go to the one that started last. `Season { key, startsAt, endsAt, effect: lights|sparkle|fireworks|none, intensity: subtle|normal|festive, mascot: santa_hat|party_hat|none, accent: red|green|gold|blue, greeting {title, body} | null, image {url, credit?} | null, countdownTo | null }`. Cached a minute on the API.
- Admin (`settings.manage`, audited `season_create|update|delete`): `GET /admin/seasons` (with `live`), `POST /admin/seasons` (key, label, startsAt, endsAt + look), `PATCH /admin/seasons/:id`, `DELETE /admin/seasons/:id`. 400: end before start, longer than two months, countdown outside the season, an image not uploaded through myHoodora; 409: duplicate key. Christmas (15–27 Dec) and New Year (31 Dec 18:00 – 2 Jan, countdown to midnight) are created once a year, Lagos time.
- Apps: lights under the header, sparkles or fireworks for a few seconds after opening (≤ 24 particles), a greeting card at the top of the feed (closed once per season) with the mascot in a hat, the countdown and the admins' illustration/GIF with its licence credit. "Festive effects" can be turned off in settings; "reduce motion" keeps them still. Never blocks a tap. OTA-safe (Reanimated + SVG).

## 42. Streaks, the launch challenge and avatar badges (2026-11-17)

Plan WP-C. Types: `@myhoodora/api-contract/engagement`.

- **Activity** = a post, a reply, a poll vote or an RSVP (reactions don't count), by Lagos day, read from those collections, so it counts back to the challenge start with no backfill. **Streak**: consecutive days; one missed day per Monday–Sunday week is forgiven; today counts until midnight. Tiers bronze 3 / silver 7 / gold 30; after a break the tier shows one level lower for 7 days.
- **Hood Builder** (launch challenge, began 17 Nov 2026 00:00 WAT, open until an admin ends it): `minInvites` (5) verified invites made during the challenge **or** `minActiveDays` (5) active days in it. Earned once, kept after the challenge ends; staff can give or take it (a taken badge never comes back by itself).
- **Feed strip** (web and app): a slim line at the top of the feed from `challengeStrip(summary)` in `@myhoodora/api-contract/engagement` ("Become a Hood Builder · 0 of 5 invites · 1 of 5 days", "You're a Hood Builder · 4-day streak", or just the streak after the challenge); it opens Invite neighbours, and its × hides it until tomorrow (Lagos day).
- **Streak reminder** (18:00–21:00 WAT): one push a day to people with a streak of 3+ days who haven't been active today, recomputed just before sending; category `streaks` (Settings → Notifications → Streak reminders, push only, on by default), kind `streak_reminder`, opens `/news-feed`. At most once a day per person (`users.streakRemindedDay`), never after 21:00, off when `streaksOn` is off. `STREAK_REMINDERS_ENABLED=false` pauses it.
- **Share my badge**: `myhoodora.com/i/<code>/badge` is the same invite as `/i/<code>`, with the badge card (mascot ringed in the tier colour, the badge, the Hood, the code; 1200×630, under 200 KB) as its link preview at `/i/<code>/badge/opengraph-image`. The Invite page (web and app) shares it on WhatsApp; the web also saves the image for a Status. Arrivals count as `via: "badge"` and funnel `badge_view`. In the app, `/i/<code>/badge` and `/i/<code>/poster` open the invite.
- `GET /engagement/me` → `EngagementSummary { streak | null, challenge | null, badge | null }` (worked out fresh, saved on the user). Everyone recently active is refreshed every 6 hours.
- **Badges on avatars**: post, comment and profile authors carry `badge?: { builder?, tier?, streak? }`; apps show the mascot ringed in the tier colour (green for a Builder without one), never like the verified tick.
- Admin: `GET /admin/engagement` (settings, counts), `PATCH /admin/engagement` (`engagement.manage`: name, start, end (null reopens), thresholds, `streaksOn`, `badgesOn` kill switches), `POST /admin/engagement/end-challenge`, `GET /admin/engagement/builders` (`?format=csv`), `GET /admin/engagement/people/:uid`, `PUT /admin/engagement/builders/:uid { on, reason }` (audited `builder_grant|builder_revoke`). Account deletion clears invites and engagement data.

## 43. "Get the app" prompts and the funnel (2026-11-17)

Plan WP-H / WP-F.

- `GET /app-config` gains `appPrompts { banner, sheet, sheetEveryDays }` (Admin → Settings → Platform → App prompts; `PATCH /admin/settings { appPrompts }`, 1–90 days).
- Mobile web: a slim, dismissible "Open in the app" bar (two weeks away once closed) that opens **the same page** in the app on Android (an `intent://` link whose fallback is the Play Store with `referrer=ref=<code>`), and "Get" on iPhone once the App Store link is set; the "Better in the app" sheet only from the second visit, 4 s in, at most every `sheetEveryDays` after closing; desktop: a "Get the app" QR card in the sidebar. iPhone Safari's own Smart App Banner turns on with `NEXT_PUBLIC_IOS_APP_ID`.
- Shared posts: a sign-in sheet that names what the visitor tried (like, reply, vote, more replies), Google in one tap (Apple first on iPhone once enabled), email, log in, open in the app; always closable; returns to the post.
- `POST /public/funnel { event }` (no sign-in, 120/min per address) counts anonymous steps by Lagos day: `shared_view, shared_join_tap, invite_view, poster_view, banner_shown|open|dismiss, sheet_shown|open|dismiss`. Nothing about the person is stored. `GET /admin/funnel?from` (staff) → `{ days, totals, daily }`.

## 44. Nearby fill (2026-11-17)

Plan WP-G. When the first page of someone's **home** Hood feed isn't full (no category, search or later page), it is topped up, newest first, with posts from the Hoods next door (`HoodsService.nearbyHoodIds`) from the last 21 days that their authors opened to **Nearby Hoods** or **Anyone**. Never alerts, never Hood-only posts, never from people who blocked the viewer or whom they blocked. Each carries `nearby: { hoodId, hoodName }` ("From Lekki Phase 1, nearby"). The page stays under the limit and paging ignores these posts (web `datedCount`, app `/feed/hood` cursor), so the Hood's own posts page as before.

## 45. Moderator console (2026-11-17)

Plan WP-B. `admin.access` + `moderation.act` (moderators and up).

- `GET /admin/console/needs-reply?mine=true|false&hoodId` → `{ items[≤100] { postId, hood, author { uid, displayName, newcomer }, firstPost, category, excerpt, createdAt, waitingMinutes, overdue }, waiting, overdue, myHoods }`: active neighbours' posts from the last 3 days with no comment (not the Hood Team's or staff's); a newcomer's (joined < 14 days) first post first, then the longest waiting; `overdue` past 120 minutes. `mine`: the Hoods assigned to the caller.
- `POST /admin/console/reply { postId, content, as: "self" | "team" }` → the comment (as yourself it shows "Staff"; as the Hood Team, "Official"). Audited `console_reply|console_reply_team`.
- `GET /admin/console/stats` → last 7 days: `{ posts, replied, medianMinutesToFirstReply, firstRepliesByStaff[] }`.
- `GET /admin/console/assignments`, `PUT /admin/console/assignments/:uid { hoodIds }` (`team.manage`, audited `hood_assignment`).
- **Live**: a new post, a reply, a deleted or removed post sends `console.changed` on the staff channel (§19), at most one per second for any burst; the web console refetches on it (and still every minute for waiting times and missed events).

## 46. Activation and challenge dashboards (2026-11-17)

Plan WP-F. `admin.access`.

- `GET /admin/dashboards/activation` → `{ rows[] { hood, light: green|amber|red, missing[], neighbours, items (30 d), teamItems, leads, welcome, moderator }, counts }`. Green = 15+ posts in 30 days, 5+ verified neighbours, a Hood Lead, a Hood Team welcome post and an assigned moderator; amber = people and some life; red = nearly empty. Reddest first.
- `GET /admin/dashboards/challenge` → `{ startedAt, weekly[] { week, signups, invited, invitedVerified }, funnel (since the start, §43), builders, hoods (light counts), advice: keep_going|push_harder|consider_ending, why }`. Advice follows the plan: end when ≥ 80% of Hoods are activated or invite sign-ups haven't grown two weeks running; push when ≥ 30% are red; otherwise keep going.

## 47. How a verification point was found (2026-11-28)

Step 1 of the onboarding verification brief: record outcomes and their source, so later changes can be measured. Additive: builds that don't send `source` work as before.

- `POST /users/me/verify-location` takes an optional `source`: `"gps"` (the device's location), `"pin"` (placed on the map), `"street"` (the typed street, found in the typed area), `"area"` (only the typed area's middle) or `"saved"` (a point saved on the account). Any other value is `400` and nothing is recorded. The response is unchanged.
- Each `verificationAttempts` entry keeps `source` when the client sent one. A missing `source` stays missing: it is never defaulted. Attempts from before this change have none.
- `GET /admin/neighbours/:uid` → `verificationAttempts[].source`, present only when recorded. The neighbour page shows it beside the point.
- The shared type is `VerificationSource` (`packages/api-contract/src/types.ts`). The web sends the onboarding page's pin source; the app sends its point's source.
- The web server's `GET /api/geocode` (web and app) logs one line per lookup: `{ "event": "geocode_outcome", "outcome", "city", "area" }`, where `outcome` is `street`, `area`, `not_found`, `timeout` or `error`. The street and house number are never logged. Refused or incomplete requests look nothing up and log nothing.
- **Order:** the API deploys before the clients. Its `ValidationPipe` refuses unknown fields, so a client sending `source` to an older API gets `400`.

## 48. City-middle fallback in the address lookup (2026-11-30)

Step 4 of the onboarding verification brief. Web server only (`GET /api/geocode`); the API is unchanged.

- **When:** onboarding asks for it with `fallback=city` (`CITY_FALLBACK_PARAM` in `packages/api-contract/src/lookups.ts`), the server's `GEOCODE_CITY_FALLBACK` is exactly `on`, the typed city is in the live coverage list (`GET /neighborhoods/coverage`, cached for an hour, compared ignoring case), and neither the street nor the area is found.
- **Then:** instead of `404`, the middle of the city (looked up as "{city}, {state} State", or the city alone when its state isn't known, with the city spelled as the coverage list spells it), as `{ lat, lng, precision: "area", basis: "city" }`. `precision` stays `"area"`: every client, installed builds included, requires that pin to be moved onto the home before joining.
- **`basis`** is a new optional field on every result: `"street"`, `"area"` or `"city"`. Clients use it only for the map's starting zoom (about 12 for `"city"`) and the wording: "We couldn't find {area}. We've started the map in {city}. Move the pin onto your home." Builds that predate it ignore it.
- **Not asked for**, as for an alert's place (whose "area" is the Hood's name), or flag off, or city not live: unchanged, `404`.
- The `geocode_outcome` log line (§47) has `outcome: "city"` for these.
- **Rollout:** turn the flag on only after the mobile update with the home-pin map (Step 3) is live. **Rollback:** set `GEOCODE_CITY_FALLBACK` to anything but `on` and redeploy the web; both platforms go back to `404`, with no app release.

## 49. Address lookup outcomes, counted (2026-11-30)

The `geocode_outcome` log line (§47) only lasts as long as the web host keeps logs (an hour to a day). The same outcomes are now counted by the API, for **Admin → Verification → Address lookups**.

- `POST /internal/lookup-outcomes` `{ outcome, city, area }` (outcome: `street`, `area`, `city`, `not_found`, `timeout` or `error`; city and area up to 100 characters; nothing else is accepted, so never the street). Called only by the web server, after each `/api/geocode` answer has been sent (`after()`), with the header `x-lookup-key`: `LOOKUP_OUTCOMES_KEY`, set to the same value on both hosts. Wrong or missing key: `401`; no key on the API: `503`, nothing counted. `204`. Not rate-limited. Not in the API docs (Swagger).
- Counted per Lagos day, outcome, city and area, ignoring case and spacing (`lookup_outcome_counts`), each day's counts kept 180 days.
- `GET /admin/lookup-outcomes?days=30` (1 to 180; `verification.review`) → `{ days, since, totals { street, area, city, not_found, timeout, error }, notFound[≤50] { city, area, n, hood: { id, name, city } | null }, notFoundHoodNames, streetMissed[≤20] { city, area, n } }`. `hood` is set when a Hood (not archived) has exactly the typed area's name, in any city: the share of not-found lookups that are Hood names says whether suggesting Hood names as people type (Step 6 of the onboarding verification brief) is worth building.

## 50. Where neighbours are: spread across Hoods, cities and states (2026-11-30)

For **Admin → Insights → Where our neighbours are**. A snapshot, not a period.

- `GET /admin/insights/spread` (`admin.access`) → `{ hoods { open, withNeighbours, empty, activated }, activatedAt, neighbours { verified, inClosedHoods, withoutHood }, people { total, verified, pendingReview, failed, neverTried, rejected }, joinRequests { total, byHood[≤20] { id, name, city, requests } }, concentration { top5Share, medianPerHood }, buckets[] { label, hoods }, byState[] { state, hoods, withNeighbours, neighbours }, byCity[] { city, state, hoods, withNeighbours, neighbours }, topHoods[≤15] { id, name, city, neighbours }, emptyHoods[≤100] { id, name, city, state } }`.
- **Hoods** are the open ones (active, and rows from before migration 002 without a status), leaving out the store reviewers' demo Hoods (`reviewDemo`). A missing city or state reads "Not set".
- **Neighbours** are counted as the activation dashboard counts them (§46): verified, not deactivated or purged; system accounts (the Hood Team's) are never people. `activated` uses its bar (`activatedAt`, 5 neighbours). `inClosedHoods`: verified into a Hood that is paused or archived now; `withoutHood`: verified with no Hood at all (staff accounts, for example).
- **`people`** is everyone signed up and not closed (system accounts left out), split by verification: `verified`, `pendingReview` (asked for review or to join a Hood), `failed` (unverified, with at least one attempt), `neverTried` (unverified, no attempt) and `rejected`. They add up to `total`.
- **`joinRequests`**: `pending_review` people with a `requestedHood`, grouped by it, most first.
- `buckets` sorts open Hoods by neighbour count: None, 1, 2 to 4, 5 to 9, 10 to 24, 25 or more. `top5Share`: the 5 biggest Hoods' share of the neighbours in open Hoods (0 to 1); `medianPerHood` over open Hoods, empty ones included. `byState` and `byCity`: most neighbours first.

## 51. Activity and push figures (2026-12-14)

For **Admin → Insights → Engagement**: are neighbours coming back, and is it them posting or us?

- **Activity.** Every signed-in request that shows someone is there writes one `daily_activity` row per person per Lagos day: the day, the platform (`web`, `android`, `ios`, read from the User-Agent, so installed builds count), their Hood and whether they were verified. Never what they looked at. Background calls (unread counts, the live stream, staff pages) don't count. Kept 400 days, deleted with the account. `users.lastSeenAt` is set at the same time. **Counting starts at deployment:** earlier days are `null`, not 0.
- **Pushes.** Each push writes a `push_sends` row with counts only (phones tried, taken by Expo, handed to Apple or Google, opened), never who or what it said. Kept 180 days. The push's data gains `pushId`; `POST /push/opened { id }` → `204` counts a tap once per person, and an unknown id is ignored. "Handed over" comes from Expo's receipts about 15 minutes later and doesn't prove the phone showed it.
- `GET /admin/insights/engagement?days=30&everyone` (`admin.access`; 7 to 90 days) → `EngagementInsights`: `active`, `daily[]`, `team` (the Hood Team's posts and how many were answered), `retention[]` (8 joining weeks, each followed for 4), `verifiedBy`, `push` with `byType`, and `email`. Staff, test accounts and demo Hoods are left out unless `everyone=true`; `leftOut` says how many. The Hood Team is never counted as a neighbour.
- `PUT /admin/insights/test-accounts/:uid { on }` (`settings.manage`, audited) leaves an account out of these figures.

## 52. Broadcast links, and news by email (2026-12-14)

**Broadcasts** (`POST /admin/broadcasts`, `/estimate`) gain, all optional:

- `href`: where tapping it goes. One of `/notifications` (default), `/news-feed`, `/festive`, `/invite`, `/events`, `/groups`, `/for-sale`, `/alerts`. Anything else is `400`. App builds that don't know the place open the notifications list.
- `channels`: `["app"]` (default), `["email"]` or both. `/estimate` also returns `estimatedEmails`.
- `audience.type: "unverified"`: people who haven't verified an address yet.
- `POST /admin/broadcasts/test-email { title, body, href? }` (`broadcasts.send`) → `204`: a copy to the sender only.

**News by email** goes only to people who said yes, whose address is confirmed.

- `GET /news-emails/me` → `{ on, answered, canTurnOn }`. `PUT /news-emails/me { on, via? }`: `409` if turning it on before the email address is confirmed.
- Every news email has an unsubscribe link in its footer, plus `List-Unsubscribe` and `List-Unsubscribe-Post` (RFC 8058, the mail app's own button). Links don't expire and work signed out.
- `GET /news-emails/link?t=` (public) → `{ on, email }`, masked. It **changes nothing**, because mail scanners open links. `POST /news-emails/link { token, on?, via? }` (public) unsubscribes at once; `on: true` undoes it from the same page.
- A spam complaint or a dead address turns it off too. The last 20 answers are kept with time and route, as the consent record.
- `NEWS_EMAILS_PER_DAY` (default 60) caps the sending; the rest wait for the next morning. People who unsubscribe while waiting are skipped.

## 53. The festive campaign and lasting badges (2026-12-14)

"12 Days of Hoodmas", then "New Year, New Hood Goals". One campaign, `hoodmas-2026`, **off until switched on** in Admin → Festive hub. Dates are Lagos time and editable there.

- `GET /campaigns/current` → `{ campaign: CampaignView | null }`: chapter, six challenges with progress, badges, and Hood of the week. `null` when it's off, before it starts and after it ends. Progress is counted from what people already do (posts, replies, reactions, votes, RSVPs, invites), so installed app versions count too. Posts count by the tags `#Hoodmas` and `#HoodGoals`.
- `GET /app-config` gains `campaign` (`CampaignBanner | null`) for the feed card. Up to a minute behind a change.
- `GET /admin/campaign`, `PATCH /admin/campaign` (`engagement.manage`, audited): switch, dates, words, and how it's going.
- **Badges** (`user_achievements`) are for good and don't depend on the campaign being on. `GET /users/:uid/public` and `GET /users/me` gain `achievements[]`, newest first (absent when there are none). They are also given hourly, so nobody has to open the campaign screen. `GET /admin/achievements?key` and `PUT /admin/achievements/:uid { key, on, reason }` (`engagement.manage`, audited) list, give or take one away.
- **Prize** (`prize`, at most 120 characters, and `prizeRules`, at most 3,000): both or neither, 400 otherwise. Once both are saved, the banner and view carry `prize: { what, rules }`, and the "Stand a chance to win" artwork appears on the feed card, the festive page and shared links. Until then `prize` is `null` and nothing mentions winning. myHoodora doesn't pick winners. There are no points to spend and no prize wheel.

**Order:** the API deploys before the web and the app: the chat list sends `skip`, `limit` and `messageable` to `/users/search`, which an older API refuses.

## 54. Greetings: a festive pop-up and its push (2026-12-14)

A picture with a line or two and one button, shown once to each person between two times staff choose. Eight are written (Hoodmas begins, the win, a nudge, Christmas Eve, Christmas Day, Boxing Day, New Year's Eve, New Year's Day) and **off until switched on** in Admin → Festive hub. Existing databases get the two Eves on the API's next start.

- `GET /greetings/current` → `{ greeting: Greeting | null }`: the one to show now, `null` once this person has seen it on any device. `image` is an absolute address on the website, 1080 by 1350.
- `POST /greetings/:key/seen { tapped? }`: they saw it, or pressed its button.
- `GET`, `POST`, `PATCH /:key`, `DELETE /:key` on `/admin/greetings` (`engagement.manage`, audited). Only ones staff added can be deleted.
- **Push**: one per greeting, as it begins, to verified neighbours with notifications on. It is skipped if the greeting is switched on more than 3 hours late. It carries a picture, which Android shows and iPhones don't.
- A greeting with the `win` picture can't be switched on, shown or pushed until the campaign has a prize.

**Order:** the API, then the web (it holds the pictures), then the app. Older app versions get the push but not the pop-up.

### Announcements: the same thing, for any message (2026-12-16)

Greetings are now **Announcements** (Admin → Announcements, `engagement.manage`): festive greetings, news from us, and sponsored ones from local businesses, all on the same routes and in the same collection.

- **Asking:** `GET /greetings/current?v=2&platform=web|app` (`announcementQuery(platform)` in the contract). Without `v`, an older client gets only our own ones that have a picture, and only once.
- **What v2 adds to `Greeting`:** `image` can be `null` (words only: the clients draw a band in its colours), `wideImage` (2:1, for sheets, strips and short screens), `kind` (`official` or `sponsored`), `sponsor { name, logo }`, `accent` (`festive`, `brand`, `gold`, `calm`) and `showing` (1 for the first time this person sees it). The clients remember "seen" per showing.
- **Staff choose:** who (everyone, chosen Hoods, or people not in a Hood yet), where (app, website or both), dates, how many times each person sees it (1 to 5) and how many days apart, the layout (pop-up, sheet or strip), the picture (ours, none, or uploads: wide 2:1 and tall 4:5) and the colours.
- **Limits the API keeps, whatever staff switch on** (`ANNOUNCEMENT_CAPS`): at most 1 pop-up or sheet a day and 3 a week per person (strips don't count), none in someone's first 24 hours, and at most 1 sponsored one a week. Our own come before sponsored ones. The clients also wait for a calm screen: never during the tour, over a feedback question, or while someone is writing. Seeing it again within 10 minutes (on another device) counts as the same showing.
- **Push:** at most one announcement push a day across all of them, never between 21:00 and 08:00 Lagos time, never for sponsored ones or ones for the website only, and only to the audience chosen.
- **Sponsored:** needs the sponsor's name; is always labelled "Sponsored · name" with their logo or a shop icon, never our mark; is never pushed.
- **Who it's from:** our own show "From myHoodora" with a megaphone in the announcement's colours.

## 55. Our own Hoods first in the address lookup (2026-12-15)

An area typed in onboarding (or an alert's place) that is the name of one of our open Hoods, in the city typed, is never "not found": the geocoder may not know it ("Masifa", Ogbomoso), or may know another place of that name.

- `GET /internal/hood-by-name?name&city` → `{ hood: { name, lat, lng, radiusMeters } | null }`. Called only by the web server, with `x-lookup-key` (`LOOKUP_OUTCOMES_KEY`, as §49): wrong or missing key `401`, no key on the API `503`. Name and city are matched whole, ignoring case and spacing (up to 100 characters each); paused, archived and store-review demo Hoods are left out. A Hood's centre isn't public, so neither is this. Not in Swagger.
- `/api/geocode` asks it first. With a Hood: the geocoder's street if it lies within the Hood (its radius plus 500 m), else the Hood's middle as `{ precision: "area", basis: "area" }`, so they place their home on the map; also when the geocoder fails. Logged and counted as `street` or `area`. No key on the web server, no Hood, or the API unreachable: as before.
- **Order:** the API, then the web.

## 56. How a greeting or the campaign shows: pop-up, strip or sheet (2026-12-15)

Staff choose, per greeting and for the campaign, in Admin → Festive hub → Banners and greetings. The hub's sections are now in tabs (Overview, Banners and greetings, Challenges, Badges, Seasons and content), kept in the address as `?tab=`. The API is unchanged for anything else.

- `layout`: `"popup"` (the default), `"strip"` or `"sheet"`, on `Greeting` (`GET /greetings/current`), on the admin greeting and its `POST`/`PATCH`, on `CampaignBanner` (`GET /app-config` → `campaign`), and on `GET`/`PATCH /admin/campaign`. Any other value is a `400`. Existing greetings and the campaign read as `"popup"`, so nothing looks different until staff change it.
- **Missing or unknown counts as `"popup"`** in the web and the app (`layoutOf` in `@myhoodora/api-contract/greetings`). Older app versions ignore the field and show the pop-up and the feed card as before.
- A greeting's `"popup"` is the pop-up of §54. `"strip"` is a strip at the top of the feed with a close button; it waits until the person is on the feed. `"sheet"` is a sheet from the bottom. All three keep §54's rules: once per person (`seen` is sent when it shows), and never shown if its picture doesn't load.
- The campaign's `"popup"` is the feed card it has always been. `"strip"` is the same strip, and `"sheet"` opens once per chapter after any greeting has closed. Closing either is remembered on that device, per chapter, as the card's close is.
- Both strip and sheet stay still with reduced motion on.

**Order:** the API, then the web, then the app (an over-the-air update; no new permission, native code or link).

## 57. The festive surprise: one draw a day, prizes locked (2026-12-15)

A daily surprise on the festive page, for verified neighbours who took a step on a challenge that day. The server decides every result. The web and the app only show it, as a spin wheel, a scratch card or one of three gift boxes. Neighbours don't choose the format: the server picks one of the switched-on formats at random for each person and day, the same all day. The format never changes the odds. **Prizes are locked**: until staff unlock them as described below, every outcome is a no-prize one (badge boost, streak shield, bonus challenge, Hood Team shout-out, daily reminder), and nothing a neighbour sees mentions prizes or winning. The no-prize outcomes are recorded on the play. Their effects (for example a streak shield) are not applied yet.

**Neighbours** (`@myhoodora/api-contract/rewards`):
- `GET /campaigns/rewards` → `RewardsView`: `available`, else a `reason` (`closed`, `not_eligible`, `no_challenge_today`, `played_today`), the switched-on `formats`, today's `format` (picked by the server at random for each person and Lagos day, the same all day; a play sent with any other is `409`), the `outcomes` to draw on a wheel, `today`'s play, `history` (earlier days, newest first), and `terms`. While prizes are locked, `outcomes` and `history` hold no prize and `terms` is `null`.
- `POST /campaigns/play { format, clientId, device? }` → `200 { play }`. `format` must be today's from the view (`409` otherwise). `clientId` is 8 to 64 of `A-Z a-z 0-9 _ -`, one per press of the button. A retry with the same `clientId` returns the same play; a different one on the same day is `409`, whatever the device. Refused: outside the campaign's dates or after its challenges end `403`; staff, the Hood Team account, unverified or suspended accounts `403`; no challenge step today `403`; a switched-off format `400`; any field not listed `400`. 20 a minute.
- A **challenge step today** (Lagos day) is any of: a post tagged #Hoodmas or #HoodGoals, a comment or reaction on someone else's post, a poll vote, an RSVP, or a neighbour they invited verifying.
- `POST /campaigns/rewards/claims/:id { fullName, phone?, consent: true }`: the claim form for a prize, while prizes are open and before the claim's `expiresAt`. A phone number is asked for only for airtime or data, and is stored as `+234…`. For the myHoodora AI trial (`toAccountEmail: true` on the claim) no number is asked for: the account's email is copied into the form, for staff to set the trial up, and is deleted with the rest of it (`400` if the account has no email). The consent text, with the retention period, is saved with the form. A form sent twice is `409`.
- `GET /campaigns/rewards/odds` (public) → `RewardOdds` from the live weights, or `404` while prizes are locked. Shown on the web at `/shared/festive/odds` and in the app.

**How a result is picked**: by weight, with a cryptographic random number, in one database transaction with the play. In that same transaction a prize's stock, its daily cap and the daily budget are checked and spent. A prize that is out of stock, at its daily cap, over the budget, over the account's lifetime cap, or kept for more active neighbours than this one (`minActiveDays`) gives its weight to the fallback no-prize outcome (set in the admin). One play per person per Lagos day per campaign, held by a unique key.

**Kept for very active neighbours.** A prize can have `minActiveDays` (1 to 30): it can land only for someone active on at least that many of the last 30 Lagos days, counting posts, comments, poll votes and RSVPs (not reactions), as the streak does. The **myHoodora AI trial** (`prize_ai_trial`, prize type `ai_trial`) is seeded this way with 20, switched off, weight 0, stock 0 and no naira value, for staff to set: it is one of the biggest prizes, so give it a small weight and a small stock. The published odds show the gate on that row (`minActiveDays`) and explain it in `note`. The trial itself is set up by staff (there is no trial switch in the app).

**The lock.** A prize can be returned only when **all** of these are true. The API checks them on every play, whatever the client sends:
1. the owner has unlocked prizes (`rewards.unlock`, owner only), with a clearance reference, an expiry date and a note; no second approval is needed;
2. the expiry hasn't passed;
3. the campaign is live.

**Lock prizes now** works at any time, for any admin, and needs a reason. Every step is in the audit log (`rewards_unlock_request`, `rewards_lock`, `rewards_settings`, `rewards_outcome`, `rewards_play_review`, `rewards_claim_<status>`).

**Fraud.** These plays are flagged:
- another account has already played from the same device (salted hash, as for invites);
- the account carries an invite flag (§40: same device as inviter, shared device, shared network);
- four or more accounts played from one network on one day.

A flagged play never gets a prize. It goes to the admin's review queue, where staff clear it or confirm it, with a reason.

**Claims.** A prize creates a pending claim, with 14 days to send the form by default. Staff decide in Admin → Festive hub → Winners:
- `pending → approved | rejected | expired`; `approved → fulfilled | rejected`;
- approving needs the form;
- every decision needs a reason and is audited.

Nothing is paid by code: staff mark a claim fulfilled once they have sent it. Claim details are deleted on `detailsDeleteAt`, set when the prize is won: the claim's expiry plus 30 days by default, brought forward when the claim closes. A sweep runs every 15 minutes. Staff can message a winner through the support inbox (`POST /admin/inbox`).

**Admin** (`engagement.manage` unless noted):
- `GET /admin/rewards`: settings, unlock state, every outcome with today's count, today's figures, and the odds.
- `PATCH /admin/rewards/settings`: which formats are on (at least one); the fallback; lifetime cap and daily budget in naira; claim and retention days; the rules, "no purchase necessary" statement, sponsor disclaimer (Apple and Google are not sponsors) and permit reference. These words are shown to neighbours only once prizes are unlocked, behind a "Terms & odds" toggle on the surprise card and in the reveal (collapsed until tapped).
- `PUT /admin/rewards/outcomes/:key`: label, description, weight, stock and daily cap (`null` means unlimited), enabled, and for prizes the value in naira and `minActiveDays` (`null`: anyone; `400` on a no-prize outcome). Eight prize outcomes are seeded switched off with weight 0.
- `POST /admin/rewards/unlock` (**owner**; prizes open at once), `POST /admin/rewards/lock`.
- `GET /admin/rewards/plays?review=` and `POST /admin/rewards/plays/:id/review { decision: "cleared" | "confirmed", reason }`.
- `GET /admin/rewards/claims?status&prizeType&q&page` and `format=csv`. `details` carries `email` for an AI trial. The CSV is formula-safe, and each export is audited as `rewards_claims_export`.
- `POST /admin/rewards/claims/:id/decide { status, reason }`.

**Funnel** (§43): `reward_view` (the reveal was opened, sent by the client), `reward_play` and `reward_claim` (counted by the API).

**Order:** the API, then the web, then the app (an over-the-air update: no new permission, native code, dependency or link). Older app versions don't show the surprise.

## 58. Emails and nudges about activity (2026-12-17)
All in `apps/api/src/nudges/`. Chat, posts and listings only record a job (`nudges/nudge-jobs.ts`); the nudges module runs it. Every email here goes only to a confirmed address on an open account (not suspended, not deactivated, not the Hood Team), and each has a key that makes a second send a no-op (`communications.idempotencyKey`).

- **Message email** (`messages.email`, default on). A message that notifies someone records `message.email` for 30 minutes later, one job per conversation per half hour of messages. Then each member is emailed only if all hold: still unread, not read since the message, not muted, not a message request, and they haven't used myHoodora since it arrived (`users.lastSeenAt`, written at most every 10 minutes). At most one per conversation per person per Lagos day (`message-email:<conversation>:<uid>:<day>`). The email says who wrote and how many messages, never what: private words stay in the app.
- **Urgent alert email** (`urgent_alerts.email`, default on). After an urgent alert's pushes (`alert.fanout`), `alert.email` emails the Hood's verified neighbours (home or secondary Hood) who haven't opened myHoodora since it went up, except its author and people who blocked them. Paced like broadcasts (about two a second). It stops if the alert is ended, made ordinary or removed meanwhile, and isn't sent for one more than 6 hours old. Ordinary alerts are never emailed. Key: `urgent-alert:<post>:<uid>`.
- **New event / something free nearby** (push only: `events.push`, `for_sale.push`, both off unless chosen). A new event post (not the Hood Team's) or a free listing (`priceNaira: null`) records `hood.nudge`, run at once in daytime or at 07:00 WAT if posted between 21:00 and 07:00. The Hood's verified neighbours who turned that push on get one in-app notification and push ("New event in your Hood" / "Something free in your Hood"), at most one of each a day (`users.nudgedDay.events|free`, claimed before the push). Not for the author or people who blocked them, and not if the event is past or removed or the item is no longer free and available.
- **Neighbourhood digest** (`preferences.digest`: `daily`, the default; `weekly`; `off`). Sent from 07:00 to 11:00 WAT, weekly ones on Mondays, at most one a day per person (`users.digestSentDay`, claimed first). It holds:
  - the Hood's top 5 posts from the last day or week: alerts first, then by comments and reactions, without their own posts or ones from people they blocked or who blocked them;
  - up to 3 events in the next 7 days;
  - up to 3 new free things;
  - up to 3 unread comment and group notifications from the period ("For you").
  An empty digest isn't sent. Each carries a one-click unsubscribe (`List-Unsubscribe` with `&list=digest`). **Off until an admin switches it on**: Admin → Settings → Platform → Neighbourhood digest emails (`digestOn` on `GET/PATCH /admin/settings`, default `false`). `GET /app-config` gains `emails: { digest }`: while it's false (or missing, from an older API), the web and the app show the digest as coming soon instead of the Daily/Weekly/Off choice.
- **Unsubscribe links** (§52) now say which emails they stop: `GET/POST /news-emails/link` take `list: "news" | "digest"` (default `news`). The answer is `{ list, on, email, frequency? }`; `frequency` is the digest's while it is on. `POST` with `list: "digest"` sets `preferences.digest` to `off`, or back to `frequency` (default `daily`) on Undo. The web page `/unsubscribe?t=…&list=digest` and the mail apps' one-click `POST /api/unsubscribe?t=…&list=digest` use them.
- Settings (`NOTIFICATION_CATEGORIES`) now list email for urgent alerts, messages and events, a For Sale & Free push row, and the digest choice with `DIGEST_DESCRIPTION`.


## 59. Our own analytics: Admin → Analytics (2026-12-18)
First-party product analytics, kept in our own database (`analytics_events`), never sent to anyone else. Code: `apps/api/src/analytics/`; contract types and the client queue in `packages/api-contract/src/analytics.ts`.

**Who the figures are about.** `AudienceService` is the one definition every admin figure uses: it leaves out the Hood Team, staff (moderator, admin, owner), accounts marked as test accounts (Admin → Insights), and everyone in a demo Hood (`neighborhoods.reviewDemo`, for store review). `?everyone=true` counts them too. Each answer carries `audience: { everyone, left: { staff, test, demo } }`. It is cached 60 seconds and dropped at once when a test account is marked. It now applies to:
- Admin → Analytics (all of it);
- Insights: activity (§51, already), the neighbour spread (§50; demo Hoods were already left out, now staff and test accounts too), and "Growth and safety" (sign-ups, the verification funnel, the busiest Hoods);
- the activation and challenge dashboards (§46): neighbour counts, posts per Hood (the Hood Team's own posts still count toward the checklist), weekly sign-ups and Builders; demo Hoods drop off the activation list;
- the admin overview's pulse (new neighbours, posts, active Hoods).

These count everyone, on purpose: the attention list (reports, verifications, appeals and other work to do), rewards (winners and flagged plays), invites (flags are per person), and the address lookup outcomes and sharing funnel, which hold anonymous counts with no account to filter.

**What is recorded.**
- **Actions**, by the API when a request succeeds, for everyone, each tagged `consent: yes | no | unset` from the `X-Analytics: yes | no` header (`ANALYTICS_HEADER`) that the web and the app add once the person has answered (`lib/analytics/consent-flag.ts`, `core/analytics/consent-flag.ts`); `unset` means never asked, or an app from before this. `analytics.interceptor.ts`, the route table in `domain/events.ts`: posted, commented, reacted, voted, answered an event, shared, saved, started a chat or group chat, sent a message, listed an item, created or joined a group, posted in a group, reported, searched, joined with an invite, played the festive surprise, opened a push. Refused or failed requests never count. Only a post's category is kept, never text.
- **Screens and sessions**, from the web and the app, **only after the person's yes** to "Help improve myHoodora": `POST /analytics/events` (signed in, 60 a minute, up to 50 events, 204). Each event is `{ name: "screen_view" | "app_open", screen?, at?, sessionId, appVersion? }`. Screens are route patterns (`/p/[id]`); the API takes ids and tokens out again. A session is a run of screens with gaps under 30 minutes. `at` is trusted only within the last day. The shared `AnalyticsQueue` sends in batches (20 events or 10 seconds, and when the tab is hidden or the app goes to the background), drops a batch that fails, and forgets everything on a no or sign-out. The web never counts `/admin` pages.
- **Pauses** (`session_pause`): sent when the tab is hidden or closed, or the app goes to the background. It ends the last screen's time. Coming back counts the screen again, in the same session unless 30 minutes have passed.
- **Derived**, from records we already keep, so they go back before this: `signed_up` (`users.createdAt`), `verified` (`users.verifiedAt`), `active` (`daily_activity`, §51).

Each row: `uid, name, at, day (Lagos), platform (web | android | ios from the user agent), hoodId?, category?, screen?, sessionId?, appVersion?`. Writes are buffered (every 2 seconds or 200 rows) and never slow or fail a request. Rows expire after 395 days (TTL, `ANALYTICS_RETENTION_DAYS`) and are deleted with the account (`AccountLifecycle`, `analyticsEvents`).

**Admin endpoints** (`/admin/analytics`, `admin.access`; each takes `?everyone=true`):
- `GET overview?days`: people active per day and platform, opened today / in 7 / in 30 days, sign-ups and verifications in the period, top events (times and people), app versions in use (each person on the last version seen), and `since` (the first recorded action).
- `GET trend?event&days&breakdown=none|platform|hood|appVersion|category`: per day, times and people, and the split.
- `GET funnel?steps=a,b,c&days&within`: 2 to 6 steps in order. Each person starts at their first step in the period and must do each next one, in order, within `within` days (default 7) of starting.
- `GET retention?event&weeks`: of the people who signed up each week, how many did `event` (default `active`) in each week after; `null` for weeks not over yet.
- `GET screens?days`: the top 50 screens (views, people, per platform), and sessions with the median screens per session.
- **Time on screen** (`domain/flows.ts`): a screen view lasts until the next event of its session (another screen or a pause; a session start never ends it), up to 30 minutes. Anything longer was a screen left on, and isn't counted. The last screen of a session with no pause has no time, but still counts as where the visit ended. Same-time events go in order: start, screen, pause.
- `GET screens` also gives, per screen, `medianMs`, `totalMs`, `timed`, `entries` (sessions that started there) and `leaves` (visits that ended there). `sessions` adds `medianEngagedMs` (time on screens in the middle session) and `singleScreenShare`, and `byPlatform` gives the same per platform.
- `GET flows?days&screen`: the 25 most common steps from one screen to another, and for `screen` (default: the most viewed) its views, time, start and end shares, the 10 screens people came from and the 10 they went to next. `"(left)"` means they left. It reads up to 50,000 sessions.
- `GET findings?days`: plain-words findings worked out by fixed rules (`domain/findings.ts`), never guessed. Each needs at least 30 views or sessions (10 people for the funnel and coming back). The rules: the screen where the most visits end (35% or more); a busy screen left within seconds (middle visit under 4 seconds, 20% or more of visits ending there); the screen holding the most attention; the most common step; one-screen sessions at 30% or more; a platform whose middle session is under 60% of another's; the biggest drop in signed up → verified → posted within 7 days; and last week's sign-ups coming back the week after, against the week before. Each finding is `{ id, tone: good | watch | info, title, detail, tab, screen? }` and links to the tab to look closer.
- `GET people/:uid?reason&days`: **owner and admins only** (`analytics.person`). One person's activity, newest first (up to 500), with their Hood, role, test flag, joined and last seen. `reason` (5 to 200 characters) is required, and every look is written to the audit log (`analytics_timeline_view`, with the reason).

**Web admin.** Admin → Analytics (`/admin/analytics`), under Insights in the navigation: Overview (with "What the numbers say", the findings), Trends, Funnels (ready-made ones and "Build your own"), Retention, Screens (time on each and where visits end; tap a screen for its flows), Flows, and "One person" (shown only with `analytics.person`; it shows the time on each screen, grouped by day, 60 rows at a time). The period (7, 30 or 90 days) and "Include our accounts" apply to every tab.

**Answers.** `POST /analytics/consent { choice: granted | denied, policy, via: card | settings | sync, at? }` logs each answer (`analytics_consents`), skipping a repeat of the last answer from that platform under the same policy. The web and the app send it when the person answers, and once per account for an answer made before signing in (`sync`). `GET /admin/analytics/consent` counts people by their latest answer, per platform and per day; `GET /admin/analytics/consent/people?choice=denied&page` lists who (owner and admins, `analytics.person`). Shown on Admin → Analytics → Overview.

**Consent.** The yes covers screens and time on them; actions are recorded either way, tagged with the answer. The app uses its existing "Help improve myHoodora" choice (feed card and Settings → Privacy): the same yes sends screens to our API and adds the header, in every build. Firebase Analytics still runs only in production builds. The web gains the same: a one-time feed card and a switch in Settings → Privacy, with proof kept in the browser (`mh-usage-analytics.v1`: choice, time, `ANALYTICS_POLICY_VERSION`).

## 60. Notifications that reach everyone: browser push, good moments, while you were away (2026-12-23)

**Browser notifications.** The website can now receive the same pushes as the app. A browser's `PushSubscription`, as JSON, is its token: `PUT /push/devices { token, platform: "web" }` (`PushPlatform` gains `"web"`; tokens up to 1500 characters). `DELETE /push/devices/:token` takes it URL-encoded. The API sends through a routing provider (`RoutingPushProvider`): Expo tokens go to Expo, browser subscriptions to `WebPushAdapter` (the `web-push` library, VAPID, TTL one day, 20 at a time). A 404 or 410 from the browser's push service removes the subscription, as Expo's `DeviceNotRegistered` does. Browser push is on only when `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` are both set; `GET /app-config` then gives `webPushKey` (the public key), otherwise `null`, and the website never asks. `public/sw.js` shows the notification and, on a tap, opens its `href` with `?pushOpened=<pushId>`, which the site reports to `POST /push/opened` and removes from the address. Signing out of the website removes that browser's subscription.

**Asking at a good moment** (`AskMoment`, `shouldAsk`, `ASK_WORDS` in `@myhoodora/api-contract/push`). Right after someone posts, comments, sends a message, answers an event or joins a group, the app (a sheet) and the website (a dialog) ask in that moment's words, for example "Know when neighbours reply". Only when the device or browser has never answered the system question. After "Not now", not again for 7 days, and never more than 3 times in all. The state is kept on the device (`push.ask.v1` in the app, `mh-push-ask.v1` in the browser). The feed card stays for anyone who has never been asked; it counts as the first ask.

**Welcome back.** After 3 days or more since the last visit on that device, the top of the feed shows what arrived meanwhile: the unread notifications (three by name, then "and N more") and "See what you missed". Only when something is unread; closing it hides it until the next visit.

**While you were away** (notification category `away`, push only, on by default; kind `away_nudge`). Every 15 minutes between 10:00 and 19:00 Lagos time, `AwayNudgesService` finds verified residents not seen for 7 days (or since joining), not nudged in 14 days, with at least one device or browser, and with new posts in their Hood since they were last seen (not their own, not the Hood Team's). Each gets one push, "Your neighbours have been busy", "{n} new posts in {Hood} since you last visited…" (50+ above fifty), which opens the feed. Excluded: suspended, closed, test and team accounts, and anyone who turned the category off in Settings → Notifications. `AWAY_NUDGES_ENABLED=false` turns it off.

**Old app builds** are handled by the update prompt (Admin → App updates): the minimum version is 1.0.1 on Android and iOS, so older builds must update before they continue.
