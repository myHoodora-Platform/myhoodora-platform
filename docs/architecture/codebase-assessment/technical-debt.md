# Technical debt

Each item was confirmed in code unless marked **Requires verification**. Severity reflects the effect on people and the business at today's size.

| Severity | Meaning | Count |
|---|---|---|
| Critical | Service down, data loss or a live breach | 0 confirmed. Three checks below would be critical if they fail |
| High | Misleads people or staff, or puts the service or compliance at real risk | 7 |
| Medium | Limits operations or growth, or will hurt soon | 14 |
| Low | Upkeep | 10 |

## Critical: check these first

No critical defect was confirmed. These three can't be seen from the repository.

| Check | Why | Where |
|---|---|---|
| `DATA_DELETION_MODE` is `live` | Otherwise no deleted account has ever been removed (H-5) | API host settings |
| Automated database backups exist, and a restore works | Otherwise one mistake loses everything | MongoDB Atlas |
| The API is on an always-on paid plan | Campaign traffic on a free instance risks an outage (H-4) | Render |

## High

### H-1. Long broadcasts vanish but are reported as delivered
- **What happens.** Staff can write 1,000 characters. A notification row allows 280. Over that, every row is dropped without an error, and the panel shows the full count as delivered. The push still arrives and opens a list that doesn't contain the message.
- **Evidence.** `apps/api/src/admin/admin.dto.ts:239` (limit 1,000), `apps/api/src/notifications/notification.schema.ts:31` (limit 280), `apps/api/src/notifications/notifications.service.ts:172` (`notifyBulk` doesn't shorten, and `insertSkippingDuplicates` returns the number *attempted*). Reproduced in isolation with the installed Mongoose 9.7.4: at 281 characters nothing is sent to the database and no error is raised. The broadcast tests use short messages only.
- **Affects.** Admin, web, mobile.
- **Action.** Raise the row limit to 1,000, count rows actually written, and add a test above 280 characters. Until then, keep broadcasts to 280. Review past broadcasts: any over 280 characters didn't reach the list.

### H-2. Feedback question links lead nowhere
- **What happens.** Tapping the push for a feedback question opens the notification list. Opening the row there goes to a web page that doesn't exist. The question itself can't be reached from its own notification.
- **Evidence.** `apps/api/src/prompts/prompts.service.ts:483` links to `/feedback/<id>`. `apps/mobile/src/core/push/push-routes.ts` doesn't list it, although the screen exists at `apps/mobile/src/app/(app)/feedback/[id].tsx`. The web has no such page.
- **Affects.** Mobile, web, admin results.
- **Action.** Add the route to the mobile list (an OTA update) and give the web a page or a clear message.

### H-3. Notification settings that do nothing
- **What happens.** People can choose emails for urgent alerts, alerts, comments, messages, for sale and groups, and a daily or weekly digest. None of these emails exists. Urgent-alert email, message email and the daily digest are **on by default**, so people may believe they are covered for emergencies.
- **Evidence.** Only `apps/api/src/posts/event-reminders.service.ts:177` passes an email to `notify()`. The only uses of `digest` are saving and reading the preference. No notification uses the `for_sale` category.
- **Affects.** Web, mobile.
- **Action.** Hide the switches now, or build the emails. For urgent alerts, decide deliberately: this is a safety promise.

### H-4. One API instance carries everything
- **What happens.** Requests, live updates and scheduled work share one process. If it stops, all apps stop.
- **Evidence.** Timers in 9 services under `apps/api/src`; in-memory rate limits; `docs/mobile/play-store-release.md` describes the free tier. Current plan **Requires verification**.
- **Affects.** Everything.
- **Action.** Paid, always-on plan with enough memory now. Resolve M-3 before adding instances.

### H-5. Account deletion may not be happening
- **What happens.** The default mode only logs what it would delete.
- **Evidence.** `DATA_DELETION_MODE` in `apps/api/src/config/configuration.ts`; `docs/mobile/play-store-release.md` lists switching it on as an open step.
- **Affects.** Everyone who asked to be deleted; NDPA and store commitments.
- **Action.** Check today. If it is a dry run: review the log, back up, then switch on.

### H-6. No error monitoring on the API or web
- **What happens.** Server errors and web crashes reach nobody. Only mobile reports them.
- **Evidence.** No monitoring library in `apps/api/package.json` or `apps/web/package.json`. `apps/web/src/app` has no `error.tsx`.
- **Affects.** API, web, admin.
- **Action.** Add monitoring with alerts, and a web error page.

### H-7. Growth and messaging can't be measured
- **What happens.** There is no daily record of who visited, and no push delivery or open data.
- **Evidence.** No such collection; `apps/api/src/push/push.service.ts` keeps no result. Details in [analytics-user-data.md](./analytics-user-data.md).
- **Affects.** Product decisions, campaign reporting.
- **Action.** Add the daily activity record before the campaign. It can't be filled in afterwards.

## Medium

| # | Issue | Evidence | Impact | Apps | Action |
|---|---|---|---|---|---|
| M-1 | Admin "active … ago" isn't activity | `apps/api/src/users/staff-users.service.ts:113` uses `updatedAt`, which the streak refresh rewrites every 6 hours | Wrong decisions about people | Admin | Use a real last-seen value |
| M-2 | Report counts read the first 100 open cases | `apps/api/src/admin/admin-read.service.ts` (`pageSize: 100`) | Undercounts in busy periods | Admin | Count in the database |
| M-3 | Not ready for several API instances | In-memory limits; timers without a leader | Scaling needs care | API | Shared limits in Redis; one instance runs timers |
| M-4 | Push is sent once from memory | `apps/api/src/push/push.service.ts` | A restart or an Expo fault loses pushes, safety alerts included | API, mobile | Send through the job queue with retries |
| M-5 | Push and app route lists disagree | The API links to `/settings/neighbourhood` and `/settings/account`; the mobile list has `neighbourhoods` and no `account`. `/invite`, `/saved`, `/u/…` are missing | Taps land on the list, or open the website | Mobile | Share one route list, with a test covering every link the API sends |
| M-6 | CSV exports aren't audited | `apps/api/src/engagement`, `apps/api/src/invites`, `apps/api/src/prompts` | No trail for personal data | Admin | Record each export |
| M-7 | A deleted default season returns at restart | `apps/api/src/seasons/seasons.service.ts` (`onModuleInit`) | Christmas or New Year can switch back on | Admin | Switch off and don't delete; fix by remembering deletions |
| M-8 | Apple access isn't revoked on deletion | `docs/backlog-status.md`; no revoke call in code | App Store compliance | API, mobile | Build it |
| M-9 | Rules are copied between API and shared package | Enums in `apps/api/src` and `packages/api-contract/src` | The two can drift apart | All | Import from the package, or test that they match |
| M-10 | `INVITE_HASH_SALT` has a public fallback | `apps/api/src/invites/invites.service.ts` | Weak protection of device and network hashes | API | Require it in production. Current value **Requires verification** |
| M-11 | Web and mobile have drifted apart | [mobile-application.md](./mobile-application.md#web-and-mobile-compared) | Different experience by device; campaign surfaces built twice | Web, mobile | Decide what must match |
| M-12 | No staging API or database found | `docs/deployment.md`, `apps/mobile/eas.json` | Previews may touch production. **Requires verification** | All | Create staging |
| M-13 | `ad_events` has no time limit | `apps/api/src/ads/ad.schema.ts` | Cost and slow reports as ads grow | API | Roll up daily, keep 90 days |
| M-14 | Links without `www` don't open the app | Confirmed on 14 December 2026: the bare domain redirects the app-link files | Shared links open a browser | Mobile, web | Serve `/.well-known/*` without a redirect |

## Low

| # | Issue | Evidence | Action |
|---|---|---|---|
| L-1 | Documentation is out of date | `docs/current-state.md` and `docs/mobile/README.md` describe the mobile app as unfinished; `docs/security.md` says deletion takes 30 days, the code says 7 (`apps/api/src/users/account-lifecycle.ts`) | Update, or point to this folder |
| L-2 | Endpoints nobody calls | [backend-api.md](./backend-api.md#findings) | Check logs, then remove |
| L-3 | Undocumented settings | Six names in [infrastructure-deployment.md](./infrastructure-deployment.md#configuration) | Document |
| L-4 | Older structures still in use | `PATCH /posts/:id/like`, `posts.likes`, `neighborhoods.isActive` | Retire with old app versions |
| L-5 | Mixed framework versions | `@nestjs/swagger` 11 and `@nestjs/mongoose` 11 on NestJS 10 | Plan the NestJS 11 upgrade |
| L-6 | Event tracking written, never used | `trackEvent` in `apps/mobile/src/core/analytics/analytics.ts` | Use or remove |
| L-7 | A check that can't be reached | `apps/api/src/admin/broadcasts.service.ts` refuses moderators, who already lack the permission | Remove |
| L-8 | Shared packages have no tests | `packages/` | Test `api-contract` rules |
| L-9 | Signed-in browser tests aren't in CI | `docs/testing.md`, `.github/workflows/ci.yml` | Add with a test account |
| L-10 | Two app versions need separate OTA updates | `runtimeVersion` in `apps/mobile/app.config.ts` | Raise the minimum version when most people have moved |

Security gaps S-1 to S-12 are in [authentication-security.md](./authentication-security.md#gaps-and-recommendations). Those that need engineering work also appear above.

## Suggested order

1. **Today, no code:** the three critical checks, `INVITE_HASH_SALT`, and broadcasts under 280 characters.
2. **Before the campaign:** H-1, H-2, M-5, the daily activity record (H-7), API monitoring (H-6).
3. **January:** H-3, M-4, M-6, M-8, S-2.
4. **Later:** the rest.
