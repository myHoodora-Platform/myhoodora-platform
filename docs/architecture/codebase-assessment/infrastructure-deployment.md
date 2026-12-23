# Infrastructure and deployment

The repository has **no hosting configuration**. Host names below come from documentation, code and public responses. Confirm plans and limits in each dashboard.

## Where things run

| Part | Service | Evidence | Confidence |
|---|---|---|---|
| Web and admin | Vercel | Uses `VERCEL_ENV` and Vercel headers; the live site answers | High |
| API | Render, documented as the **free tier** in November 2026 | The live `onrender.com` address answers; `docs/mobile/play-store-release.md` | Host high. Plan **Requires verification** |
| Database | MongoDB Atlas | `docs/backlog-status.md` | High. Tier and backups **Require verification** |
| Live updates | MongoDB change streams, or Redis if `REDIS_URL` is set | `apps/api/src/realtime/select-bus.ts` | Production choice **Requires verification** |
| Files | Cloudinary | `apps/api/src/storage/providers` | High |
| Sign-in | Firebase Authentication | All apps | High |
| Email | Resend | `apps/api/src/communications/providers` | High. Sending-domain status **Requires verification** |
| Push | Expo, then FCM and APNs | `apps/api/src/push` | High |
| Uptime | UptimeRobot calls `/api/health` every 5 minutes | `docs/backlog-status.md` | Documented |
| Mobile errors | Sentry (EU) | `apps/mobile/src/core/monitoring` | High |
| Web and API errors | **None** | No monitoring library in either app | High |
| Mobile builds, updates | Expo Application Services (EAS) | `apps/mobile/eas.json` | High |
| App stores | Google Play, Apple App Store | Both listings answer | High |
| Payments and rewards | **None** | No code | High |

The free tier matters because Render puts idle free services to sleep. `docs/backlog-status.md` records a cold start of about 50 seconds, longer than the app's 15-second sign-in limit. The uptime monitor is what keeps the API awake.

## Environments

| Environment | Web | API | Mobile |
|---|---|---|---|
| Local | Next.js dev server | Local Node, MongoDB from `docker-compose.yml` | Expo development build |
| Preview | Vercel previews (kept out of search engines) | No separate staging API found in the repository | EAS `preview` channel |
| Production | `www.myhoodora.com` | Render | EAS `production` channel |

**Gap:** no staging API or staging database is documented. A preview web or mobile build may therefore point at production. **Requires verification.**

## Configuration

Every API setting is read in `apps/api/src/config/configuration.ts`. In production the API refuses to start without its database, email, web address and Firebase settings. Variable names are explained in `docs/environment.md`; no values are recorded here.

Settings that change behaviour in ways the business should know about:

| Variable | Default | Effect |
|---|---|---|
| `DATA_DELETION_MODE` | `dry-run` | Until it is `live`, accounts and files due for deletion are **only logged** |
| `EMAIL_CONFIRMATION_REQUIRED` | on | Off lets people post without confirming their email |
| `AGE_CHECK_REQUIRED` | on | The 18+ check |
| `HOOD_ACCESS_STRICT` | on | Off loosens who can read a Hood |
| `INVITE_HASH_SALT` | falls back to the public site address | Must be set for device and network hashes to be meaningful |
| `REDIS_URL` | unset | Needed for larger multi-instance setups |
| `EVENT_REMINDERS_ENABLED`, `STREAK_REMINDERS_ENABLED` | on | Reminder schedulers |
| `AI_INTEGRATION_ENABLED` | off | Sign-in for myHoodora AI |
| `SWAGGER_ENABLED` | off in production | API reference page |

Six variables are used in code but missing from `docs/environment.md`: `INVITE_HASH_SALT`, `STREAK_REMINDERS_ENABLED`, `APP_UPDATES_WATCH`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`, `ANDROID_SHA256_CERT_FINGERPRINTS` and `HOOD_CHANGE_COOLDOWN_DAYS` (the last is declared in `turbo.json` but no code reads it).

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and `development`, and on pull requests.

| Job | Checks |
|---|---|
| Lint, types, tests, build | Lint, types, unit tests, API integration tests, full build, Expo dependency check, iOS and Android bundles |
| Browser tests | Signed-out journeys and search-engine checks |
| Secret scan | New commits scanned with gitleaks |
| `verify` | One result that depends on all of the above |

The last five runs passed, in 9 to 11 minutes. Git hooks repeat lint and types before a commit and unit tests before a push.

**Not in CI:** deployment, signed-in browser tests, tests on a real phone or simulator, and coverage reporting.

## Releasing

```mermaid
flowchart LR
  PR[Pull request] --> CI[CI passes] --> MAIN[Merge to main]
  MAIN --> API["1. API deploy"] --> MIG["2. Database migrations, by hand"] --> WEB["3. Web deploy"] --> MOB{"4. Mobile change"}
  MOB -->|JavaScript only| OTA["EAS Update, per app version"]
  MOB -->|Native code or settings| STORE["EAS Build, then store review"]
```

The API always goes first, because released phones can't be rolled back. `docs/deployment.md` has the full runbook with checks and rollback steps. Whether Vercel and Render deploy automatically from `main` **Requires verification**.

| Part | Roll back by | Watch for |
|---|---|---|
| Web | Redeploying the previous build | `NEXT_PUBLIC_*` values are fixed at build time |
| API | Redeploying the previous build | The web may need newer routes; roll the web back first |
| Database | Migrations only go forward, and only add | Six exist, in `apps/api/src/database/migrations` |
| Mobile, over the air | Republishing the previous update | Reaches only the same app version |
| Mobile, store build | **Not possible** | Staff can require a minimum version in Admin → Settings → Platform |

## Recommended improvements

1. Confirm the API is on a paid, always-on plan before campaign traffic.
2. Confirm automated database backups, and test a restore once.
3. Add error monitoring to the API and web. Today, faults there are found by reading logs or hearing from users.
4. Create a staging API and database for previews.
5. Record the hosting settings in the repository.
