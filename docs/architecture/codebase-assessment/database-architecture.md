# Database architecture

| Aspect | Detail |
|---|---|
| Database | MongoDB. Production is documented as Atlas |
| Access | Mongoose 9.7 schemas. Only `apps/api` connects |
| Requirement | A **replica set**, because 16 source files use transactions and live updates can use change streams |
| Connection | `MONGODB_URI`, set up in `apps/api/src/app.module.ts` |
| Collections | 58 model collections, plus `migrations` and a short-lived live-events collection |
| Migrations | Six, forward-only, in `apps/api/src/database/migrations`. Run by hand, recorded once applied |
| Indexes | Declared in schemas and created at start-up unless `MONGO_AUTO_INDEX=false` |

## How the data fits together

```mermaid
erDiagram
  users }o--|| neighborhoods : "home Hood (neighborhoodId)"
  users ||--o{ posts : "authorUid"
  users ||--o{ listings : "sellerUid"
  users ||--o{ notifications : "uid"
  users ||--o{ push_devices : "uid"
  users ||--o{ users : "invitedBy.uid"
  neighborhoods ||--o{ posts : "neighborhoodId"
  neighborhoods ||--o{ listings : "neighborhoodId"
  neighborhoods ||--o{ groups : "neighborhoodId"
  neighborhoods ||--o{ hood_roles : "hoodId"
  posts ||--o{ comments : "postId"
  posts ||--o{ reactions : "postId"
  posts ||--o{ poll_votes : "postId"
  posts ||--o{ rsvps : "postId"
  comments ||--o{ comment_likes : "commentId"
  groups ||--o{ group_members : "groupId"
  groups ||--o{ group_posts : "groupId"
  conversations ||--o{ messages : "conversationId"
  moderation_cases ||--o{ reports : "caseId"
  moderation_cases ||--o{ appeals : "caseId"
  moderation_cases ||--o{ lead_votes : "caseId"
```

Lines show how the code links records. **MongoDB enforces none of them**: they are ids stored as text.

## Collections

### People and places

| Collection | Holds | Notable fields |
|---|---|---|
| `users` | One record per person | `uid` (from Firebase), `email`, `neighborhoodId`, `secondaryHoods`, `role`, `verificationStatus`, `accountStatus`, `emailVerifiedAt`, `ageConfirmedAt`, `legalAcceptances`, `preferences`, `blockedUids`, `inviteCode`, `invitedBy`, `engagement` (streak, badge) |
| `neighborhoods` | Hoods | `name`, `city`, `state`, `location`, `radiusMeters`, `status` |
| `hood_requests` | Requests to follow or move Hood | `kind`, `status`, `reason`, `point` |
| `hood_roles`, `hood_assignments` | Hood Leads; Hoods each moderator looks after | |
| `email_verifications` | Hashed confirmation links | `expiresAt`, `consumedAt` |

### Community

| Collection | Holds | Notable fields |
|---|---|---|
| `posts` | Posts, polls, events and alerts in one collection | `category`, `type`, `visibility`, `poll`, `eventDate`, `urgent`, `location`, `reactionCounts`, `commentCount`, `pinnedUntil`, `source` |
| `reactions`, `poll_votes`, `rsvps` | One row per person per post | Unique on post and person |
| `saved_posts`, `post_follows`, `post_shares` | Personal actions on posts | Unique pairs |
| `comments`, `comment_likes` | Comments with one level of replies | `parentId` |
| `groups`, `group_members`, `group_requests`, `group_posts` | Groups | |
| `conversations`, `messages` | Direct and group chat | Each member's unread count is inside the conversation |
| `listings` | For Sale & Free | `priceNaira`, `status` |

### Safety and support

| Collection | Holds |
|---|---|
| `reports`, `moderation_cases`, `lead_votes`, `appeals` | Reports, decisions, votes, appeals |
| `audit_events` | Every recorded staff action. Never edited |
| `inbound_messages` | Support conversations, contact and feedback messages |
| `business_pages` | Business applications and pages |
| `ai_pilot_requests`, `talent_profiles` | Sign-up lists from the website |

### Growth

| Collection | Holds |
|---|---|
| `engagement_settings` | **One record**: the challenge's name, dates and rules |
| `engagement_counters` | How often each person did certain things on mobile, and when last |
| `seasons` | Festive looks |
| `hood_content_items`, `hood_content_scheduled`, `hood_content_settings` | Official content bank and schedule |
| `prompts`, `prompt_responses`, `prompt_exposures`, `prompt_settings` | Feedback questions and answers |
| `ads`, `ad_events`, `ad_hides`, `ad_settings` | Promoted posts |
| `funnel_counts`, `telemetry_daily`, `lookup_outcome_counts` | Anonymous daily totals |

### Messaging and platform

| Collection | Holds |
|---|---|
| `notifications` | The in-app list |
| `broadcasts` | Staff announcements |
| `push_devices` | Phones that receive push |
| `communications` | Email delivery record |
| `media_assets` | Uploaded files and their owners |
| `jobs` | Background work queue |
| `platform_settings` | One record of platform settings |
| `oauth_codes`, `oauth_used_assertions`, `integration_links` | Sign-in for myHoodora AI |

## Data flow

```mermaid
flowchart LR
  C[Client] --> V[Validated request] --> S[Service] --> T{Several records?}
  T -- yes --> TX[Transaction] --> DB[(MongoDB)]
  T -- no --> DB
  DB --> CNT[Counters on the parent record]
  DB --> JOB[jobs queue] --> N[notifications]
```

Counts such as `commentCount`, `reactionCounts` and `memberCount` are stored on the parent, so lists load quickly.

## Integrity

**What protects the data**
- Unique indexes stop double reactions, votes, RSVPs, memberships and reports.
- `clientId` stops duplicate posts and comments. `dedupeKey` stops duplicate notifications, jobs and scheduled posts.
- Staff actions and their audit entries are saved together in a transaction in the main staff flows.
- Account removal replaces a person's id in conversations and deletes the rest of their content.

**Weak points**

| Point | Effect |
|---|---|
| No enforced links between collections | An interrupted or manual delete can leave orphaned comments or reactions. No routine check exists |
| Stored counters | They can drift from the real number. No scheduled recount was found |
| Ids are text in some places and ObjectIds in others | Reports joining collections must convert, as the queries in [analytics-user-data.md](./analytics-user-data.md) do |
| Hood names are copied into `secondaryHoods` and `requestedHood` | Can go stale after a rename |
| A silent length check drops long broadcasts | See H-1 in [technical-debt.md](./technical-debt.md) |

**Duplicate structures.** `posts.likes` is an older list beside `reactions`. `posts.content` carries an encoded copy of what newer fields such as `message` hold. `neighborhoods.isActive` is an older form of `status`. Keep all three until old app versions are gone.

## Indexes and performance

The main paths are indexed: Hood feed by date, comments by post, messages by conversation, notifications by person, reports by status, invites by inviter, and Hoods by map position.

| Watch | Why | When it matters |
|---|---|---|
| Admin Hood list loads every Hood, then sorts in memory | `admin-read.service.ts` | Thousands of Hoods |
| Admin pages count from the first 100 open cases | Same file | More than 100 open cases |
| Engagement refresh handles one person at a time | `engagement.service.ts`; several queries each | Thousands of active people |
| `notifications` grows by one row per recipient | Alerts and broadcasts | Removed after 90 days |
| Search | Case-insensitive text matching inside one Hood, not a search engine. Speed **Requires verification** on real data | Larger Hoods |

## Retention

| Data | Kept for |
|---|---|
| Notifications | 90 days |
| Finished jobs | 7 days |
| Used or expired email links | 7 days after expiry |
| Address lookup totals | 180 days |
| Live events | 60 seconds |
| Location attempts on a person | The last 10 |
| A deleted account | Removed 7 days after the request, **only when deletion is live** |
| Messages, posts, `ad_events`, `audit_events`, `communications`, `engagement_counters` | **No automatic limit** |

`ad_events` is the one most likely to grow quickly, as it keeps one row per impression per session. It needs a retention rule before ads run at scale.

## What the data can answer

Sign-ups, verification, location by Hood, posts, comments, reactions, listings, invites, streaks, badges and prompt answers are all available. Daily active users, retention and push opens aren't recorded properly. [analytics-user-data.md](./analytics-user-data.md) explains what to use and gives the queries.
