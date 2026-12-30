# Admin panel

The admin panel is the `/admin` section of the web app. It shares that deployment, sign-in and components. There is no separate admin app and no mobile version.

| Aspect | Detail |
|---|---|
| Pages | 42 page files in `apps/web/src/app/admin`, some of them redirects from older addresses |
| Screens | `apps/web/src/features/admin` |
| Menu and access | `apps/web/src/components/admin/admin-navigation.ts` |
| API clients | `apps/web/src/lib/api/admin` |
| API code | Mostly `apps/api/src/admin`, plus each domain's own controllers |
| Works on a phone | Responsive tables and layout exist. Not tested here |

## How access works

1. `apps/web/src/proxy.ts` asks the API whether the session belongs to staff. Anyone else sees "page not found".
2. `GET /admin/me` returns the person's role and capabilities, and the menu hides what they can't use.
3. **The API checks every request again.** Hiding a menu item is a convenience, not the protection.

Roles are defined in `apps/api/src/shared/authz/roles.ts`.

| Capability | Moderator | Admin | Owner |
|---|---|---|---|
| Open the admin panel, read most screens (`admin.access`) | ✅ | ✅ | ✅ |
| Decide reports, remove content (`moderation.act`) | ✅ | ✅ | ✅ |
| Review address verification (`verification.review`) | ✅ | ✅ | ✅ |
| Suspend people (`moderation.suspend`) | | ✅ | ✅ |
| See a neighbour's address (`neighbours.address`) | | ✅ | ✅ |
| Manage Hoods, businesses, content, broadcasts, ads, feedback, challenge | | ✅ | ✅ |
| Platform settings and seasons (`settings.manage`) | | ✅ | ✅ |
| Appoint moderators (`team.manage`) | | ✅ | ✅ |
| Appoint admins (`team.manage.admins`) | | | ✅ |

Staff can't act on themselves or on someone of equal or higher rank (`apps/api/src/users/staff-users.service.ts`).

## Capabilities

Every item below works from screen to database in code, except where noted. "Audited" means an entry is written to `audit_events`. Full endpoint detail is in [backend-api.md](./backend-api.md#endpoint-inventory).

| Area | What staff can do | Data they see | Endpoints | Needs | Audited |
|---|---|---|---|---|---|
| **Overview** | See what needs attention, weekly change, recent actions | Counts | `/admin/overview` | Staff | Read only |
| **Report queue** | Claim, release, keep, remove, warn, restrict, suspend, escalate, reopen | Report, content, author history | `/admin/reports/*` | `moderation.act` | ✅ |
| **History** | Search every recorded staff action | Who, what, when, why | `/admin/audit` | `moderation.act` | It is the audit log |
| **Appeals** | Uphold or overturn | Case and original decision | `/admin/appeals/*` | `moderation.act` | ✅ |
| **Needs a reply** | Answer new posts as yourself or as the Hood Team; assign Hoods to staff | Posts with no reply | `/admin/console/*` | `moderation.act`, `team.manage` to assign | ✅ |
| **Neighbours** | Search, verify, reject, change Hood, warn, restrict, suspend, reinstate, bulk act | Name, email, Hood, verification history; address for admins | `/admin/neighbours/*` | By action | ✅ |
| **Verification** | Approve or reject, review failed address lookups | Attempted address and point | `/admin/verification`, `/admin/lookup-outcomes` | `verification.review` | ✅ |
| **Neighbourhood requests** | Approve or decline extra Hoods and moves, or chat first | Reason and address given | `/admin/hood-requests/*` | `verification.review` | ✅ |
| **Hoods** | Create, resize, pause, archive, choose Hood Leads | Map, statistics, members | `/admin/hoods/*` | `hoods.manage` | ✅ |
| **Posts, comments, alerts** | Remove, restore, resolve | Content and reports | `/admin/posts/*`, `/admin/alerts/*` | `moderation.act` | ✅ |
| **Groups, marketplace** | Remove, restore | Content and reports | `/admin/groups/*`, `/admin/listings/*` | `moderation.act` | ✅ |
| **Hood content** | Content bank, schedule posts up to 90 days ahead, Hood activation plans, daily prompt, pin | Schedule and results | `/admin/hood-content/*` | `content.manage` | ✅ |
| **Events** | Post an event to all, some or one Hood, now or later, with photos; take it down everywhere | Hoods, status, going and interested | `/admin/hood-content/events`, `/admin/hood-content/compose` | `content.manage` | ✅ |
| **Invites** | Leaderboard, CSV, flagged devices, void or reassign credit | Names, Hoods, counts | `/admin/invites/*` | `engagement.manage` to change | ✅ |
| **Launch challenge** | Rules, dates, end or reopen, grant or remove the Builder badge, CSV | Builders and streak counts | `/admin/engagement/*` | `engagement.manage` | ✅ |
| **Activation** | Every Hood as red, amber or green; challenge progress and advice | Aggregates | `/admin/dashboards/*` | Staff | Read only |
| **Businesses** | Approve, ask for information, reject, suspend | Application, phone, registration number | `/admin/businesses/*` | `businesses.review` | ✅ |
| **Support inbox** | Reply, start a conversation, assign, prioritise | Messages and attachments | `/admin/inbox/*` | Staff | Replies ✅. Assignment, priority and status changes ❌ |
| **Broadcasts** | Message everyone, up to 100 Hoods, or up to 500 people; retry | Reach and delivery | `/admin/broadcasts/*` | `broadcasts.send` | ✅ |
| **Feedback** | Star, thumbs, poll, NPS and open questions with triggers and push; results and CSV | Answers with names | `/admin/prompts/*` | `feedback.manage` | ✅ |
| **Ads** | Create, target, schedule, pause, report | Statistics | `/admin/ads/*` | `ads.manage` | ✅ |
| **Insights** | 30 days of sign-ups, verification, reports, active Hoods; where neighbours live | Aggregates | `/admin/insights*` | Staff | Read only |
| **Team and roles** | Change roles | Staff list | `/admin/team` | `team.manage` | ✅ |
| **Platform settings** | Alert times, report reasons, blocked words, app versions, prompts | Settings | `/admin/settings` | `settings.manage` | ✅ |
| **Seasons** | Dates, effects, greeting, image, preview | Seasons | `/admin/seasons/*` | `settings.manage` | ✅ |

**Deals:** there is nothing to administer, because no deals feature exists.

## Problems found

| Problem | Effect | Item |
|---|---|---|
| A broadcast over 280 characters never reaches the notification list, yet shows as delivered | Staff believe people were told | [H-1](./technical-debt.md) |
| "Active … ago" uses the record's last change, and background jobs change records | Misleading when judging whether someone is active | [M-1](./technical-debt.md) |
| Report counts read only the first 100 open cases | Undercounts when the queue is long | [M-2](./technical-debt.md) |
| Deleting a pre-made season brings it back at the next restart | Switch it off; don't delete it | [M-7](./technical-debt.md) |
| CSV exports of names aren't recorded | No trail of who took personal data out | [M-6](./technical-debt.md) |

## Missing capabilities

| Missing | Why it matters | For a campaign |
|---|---|---|
| **Schedule a broadcast** | Someone must press send at the right moment | High |
| **Choose where a broadcast leads** | It always opens the notification list | High |
| **Broadcast to a segment** such as participants or inactive people | Only everyone, Hoods, or up to 500 named people | High |
| **Push open and delivery rates** | Can't judge a message | High |
| **Rewards, winners, eligibility** | Nothing exists | High |
| **Active-user and retention figures** | Growth can't be judged from the panel | High |
| **Export neighbours with filters** | Needs a developer | Medium |
| **Approval by a second person** for broadcasts or rewards | One account can message everyone | Medium |
| **Two-step sign-in for staff** | See [authentication-security.md](./authentication-security.md) | Medium |

Until a campaign screen exists, the nearest tools are Launch challenge, Invites, Seasons, Hood content, Broadcasts, Feedback and Ads.
