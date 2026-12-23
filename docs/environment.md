# Environment variables

Names and meanings only. Real values live in each host's environment settings and in git-ignored local files (`apps/api/.env`, `apps/web/.env.local`). Templates: `apps/api/.env.example`, `apps/web/.env.example`.

**Rule:** anything prefixed `NEXT_PUBLIC_` is compiled into the browser bundle. Never give a secret that prefix. All secrets belong to the API.

## API (`apps/api/.env`)

In production the API refuses to start if a **Required** variable is missing (`validateEnv` in `src/config/configuration.ts`).

| Variable | Required in production | Purpose |
| --- | --- | --- |
| `NODE_ENV` | yes (`production`) | Turns on env validation, proxy trust, and turns Swagger off |
| `PORT` | no (default 3000; use 3001 locally) | Port to listen on. Most hosts set it for you |
| `MONGODB_URI` | **Required** | MongoDB connection string. Must be a replica set |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | **Required** (all three), unless… | Firebase Admin service account. The API verifies every token with it |
| `GOOGLE_APPLICATION_CREDENTIALS` | …this is set instead | Path to a service-account JSON file. The usual choice locally |
| `CORS_ORIGIN` | **Required** | Comma-separated web origins allowed to call the API |
| `APP_URL` | **Required** | The web app's public URL, for links in emails |
| `RESEND_API_KEY` | **Required** | Sending-only Resend key. Empty outside production = emails are logged, not sent |
| `RESEND_WEBHOOK_SECRET` | **Required** | `whsec_…` signing secret of the Resend webhook |
| `LOOKUP_OUTCOMES_KEY` | optional | Shared with the web server (same value there). Lets it report address lookup outcomes for Admin → Verification → Address lookups (contract §49). Unset: nothing is counted. A long random string, e.g. `openssl rand -hex 32` |
| `MAIL_FROM` | **Required** | Sender, e.g. `myHoodora <hello@mail.myhoodora.com>` |
| `MAIL_REPLY_TO` | no | Reply-To address |
| `NEWS_EMAILS_PER_DAY` | no (default 60) | News emails sent in any 24 hours; the rest wait for the next morning. Resend's free plan allows 100 emails a day in all, so this leaves room for sign-in and account emails. Raise it with the plan |
| `CLOUDINARY_URL` | needed for uploads | `cloudinary://<key>:<secret>@<cloud>`. Without it `POST /media` answers 503. Its shape is checked at startup and it is never logged |
| `STORAGE_PROVIDER` | no (default `cloudinary`) | Which storage adapter to use |
| `STORAGE_MAX_CONCURRENT_UPLOADS` | no (default 4) | Uploads one instance sends to storage at once |
| `STORAGE_DAILY_UPLOADS` | no (default 200) | Files one person may upload in any 24 hours (counted from the files they still have stored) |
| `STORAGE_DAILY_UPLOAD_MB` | no (default 1024) | Total size, in MB, one person may upload in any 24 hours |
| `DATA_DELETION_MODE` | no (default `dry-run`) | Permanent deletion of accounts 30 days after deactivation, and of stored files nothing uses any more. `dry-run` logs what would go and changes nothing; `live` deletes (**irreversible**: read the dry-run logs and take a backup first); `off` does neither. The privacy policy's 30-day promise is only kept in `live` |
| `STORAGE_DIRECT_UPLOADS` | no (default off) | `true` lets browsers upload videos straight to storage |
| `PUSH_PROVIDER` | no (default `expo`) | Push to the mobile app (contract §30). `expo` sends through Expo's push service; `log` only records (tests) |
| `EXPO_ACCESS_TOKEN` | only with Expo's "enhanced push security" | Lets the API send pushes for the Expo project. Secret |
| `WEB_PUSH_PUBLIC_KEY` | for browser notifications | VAPID public key (contract §60). With the private key, the website can receive pushes; without either, it never asks. Make both once with `npx web-push generate-vapid-keys` |
| `WEB_PUSH_PRIVATE_KEY` | for browser notifications | VAPID private key, paired with the public key. Secret. Changing the pair cuts off every browser already subscribed |
| `WEB_PUSH_SUBJECT` | no (default `mailto:hello@myhoodora.com`) | Who browser push services contact about our pushes |
| `AWAY_NUDGES_ENABLED` | no (default on) | `false` stops the "while you were away" push (contract §60) |
| `SUPPORT_WELCOME` | no (default on) | `off` stops the team's welcome message to new neighbours (contract §18) |
| `SUPPORT_WELCOME_DELAY_MINUTES` | no (default `3`) | Minutes after someone first finishes onboarding before the welcome is sent, so it can also arrive as a push (0 to 1440) |
| `REDIS_URL` | recommended with more than one instance | Live updates across instances. Without it: MongoDB change streams, then in-memory |
| `REALTIME_BUS` | no (default `auto`) | `auto` \| `redis` \| `mongo` \| `memory` |
| `REALTIME_ENV` | no (defaults to `NODE_ENV`) | Keeps environments that share Redis or MongoDB apart |
| `SESSION_COOKIE_TTL_DAYS` | no (default 7) | Lifetime of the web session cookie; clamped to Firebase's 5 minutes–14 days |
| `AUTH_REVOCATION_CACHE_SECONDS` | no (default 30, max 300) | How long the API trusts Firebase's last answer about a user's sessions. `0` asks Google on every request |
| `NEARBY_BUFFER_M` | no (default 3000) | How far outside a Hood an address can be and still ask to join |
| `AGE_CHECK_REQUIRED` | no (default on) | Taking part (onboarding, address checks, posting, messaging, reacting) needs a passed age check (`POST /users/me/age`). `false` lifts the server side only: for a client release that can't ask yet. Leave it on |
| `EMAIL_CONFIRMATION_REQUIRED` | no (default on) | Posting and messaging need a confirmed email address. `false` turns that off. **Leave it off until verification emails reach people** (the Resend sending domain is verified): otherwise nobody who signed up with a password can post |
| `HOOD_ACCESS_STRICT` | no (default on) | Rollback switch for the Hood access rules (see [security.md](./security.md)). `false` restores the behaviour before October 2026. Temporary: remove once the rules have bedded in |
| `EVENT_REMINDERS_ENABLED` | no (default on) | `false` pauses the reminder scheduler |
| `AI_INTEGRATION_ENABLED` | no (default off) | `true` turns on signing in to myHoodora AI with a myHoodora account ([integrations/myhoodora-ai.md](./integrations/myhoodora-ai.md)): `/.well-known/*`, `/oauth/authorize` and `/oauth/token`. Off, they answer 404. On, the API **will not start** unless the five settings below are valid |
| `OIDC_ISSUER` | with the integration on | This API's public origin, e.g. `https://api.myhoodora.com`. It is in every token myHoodora AI checks: change it only together with myHoodora AI's `MYHOODORA_ISSUER` |
| `OIDC_SIGNING_KEYS` | with the integration on | **Secret.** Private ES256 keys as a JWK set (`pnpm --filter @myhoodora/api oidc:keygen`). The first key signs; all are published at `/.well-known/jwks.json`. To rotate, put the new key first and remove the old one a day later |
| `OIDC_PAIRWISE_SECRET` | with the integration on | **Secret**, 32 characters or more. Turns a uid into the ID myHoodora AI sees. **Never change it**: every person would become someone new to myHoodora AI |
| `AI_CLIENT_REDIRECT_URIS` | with the integration on | myHoodora AI's callback, matched exactly (comma-separated) |
| `AI_CLIENT_JWKS_URL` (or `AI_CLIENT_JWKS`) | with the integration on | Where myHoodora AI publishes its public keys (it signs its requests with the private halves). `AI_CLIENT_JWKS` holds the keys themselves, for local runs and tests |
| `AI_EVENTS_URL` | no (set with `AI_EVENTS_SECRET`) | myHoodora AI's event receiver, e.g. `https://studio.myhoodora.com/api/integrations/myhoodora/v1/events`. Without it and the secret, no account events are sent (sign-in still works) |
| `AI_EVENTS_SECRET` | with `AI_EVENTS_URL` | **Secret.** `whsec_<base64>` (`oidc:keygen` prints one); myHoodora AI holds the same value as `MYHOODORA_EVENTS_SECRET`. To rotate: put the new one after the old, space-separated (each event is signed with both), switch myHoodora AI to the new one, then remove the old |
| `MONGO_AUTO_INDEX` | no (default on) | `false` once indexes are managed in Atlas |
| `SWAGGER_ENABLED` | no | `true` exposes `/api/docs` in production |

Local-only, never set in production: `QA_OWNER_EMAIL` / `QA_OWNER_PASSWORD` (and `QA_ADMIN_…`, `QA_MODERATOR_…`), the test staff accounts the browser tests use.

Removed: `JWT_SECRET`, `JWT_EXPIRES_IN`. The API never issued its own tokens; nothing read them.

## Web (`apps/web/.env.local`)

| Variable | Needed | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `…_AUTH_DOMAIN`, `…_PROJECT_ID`, `…_STORAGE_BUCKET`, `…_MESSAGING_SENDER_ID`, `…_APP_ID` | yes | The Firebase web app's config. Public identifiers, not secrets |
| `NEXT_PUBLIC_API_URL` | yes in production | The API, including `/api` (the web adds the version: requests go to `…/api/v1`, see api-versioning.md). Default `http://localhost:3001/api`. Also feeds the content policy's allowed connections |
| `NEXT_PUBLIC_APP_URL` | yes in production | This site's public origin. Used for canonical URLs, link previews, `robots.txt` and the sitemap. A production build fails without an https value |
| `SITE_ENV` | off Vercel | `production` makes this deployment indexable by search engines. Anything else (or unset) serves `Disallow: /` and `X-Robots-Tag: noindex`. On Vercel, `VERCEL_ENV` is used when this is unset |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | optional | OAuth web client ID of the Firebase Google provider. Enables the One Tap prompt. Public |
| `NEXT_PUBLIC_USE_MOCKS` | no (default off) | `true` runs on in-browser sample data. Never in production |
| `GEOCODE_MAPS_CO_API_KEY` | for address search | Server-side key for onboarding's address lookup (`/api/geocode`) and admins' city lookup when creating a Hood in a new city (`/api/geocode/place`) |
| `GEOCODE_CITY_FALLBACK` | no (default off) | `on` (exactly) starts onboarding's pin in the middle of the city, in cities we're live in, when neither the street nor the area is found, instead of "We couldn't find…" (contract §48). Read on each request: change it and redeploy. Turn it on only once the mobile update with the home-pin map (Step 3) is live |
| `LOOKUP_OUTCOMES_KEY` | optional | The same value as the API's. With it, each `/api/geocode` lookup's outcome, city and area (never the street) is counted by the API for Admin → Verification → Address lookups (contract §49). Unset: only the log line |

`NEXT_PUBLIC_*` values are fixed at **build** time: changing one means rebuilding the web app.

## Mobile (`apps/mobile/.env.local`, or the EAS environment)

Template: `apps/mobile/.env.example`. Every `EXPO_PUBLIC_` value is compiled into the app, so none of these may be a secret. The app checks them at start-up and names any that are missing.

| Variable | Needed | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_APP_ENV` | no (default `development`) | `development`, `preview` or `production`. Shown on the More screen |
| `EXPO_PUBLIC_API_URL` | yes | The API, including `/api` (the app adds `/v1`, see api-versioning.md). A phone can't reach `localhost`: use the computer's LAN address, or staging |
| `EXPO_PUBLIC_WEB_URL` | yes | The web app's origin: its address lookups (`/api/geocode`) and pages opened from the app (Terms, Privacy, Help) |
| `EXPO_PUBLIC_FIREBASE_API_KEY`, `…_AUTH_DOMAIN`, `…_PROJECT_ID`, `…_APP_ID` | yes | The same Firebase web config as the web's `NEXT_PUBLIC_FIREBASE_*`. Public identifiers |

For EAS builds, set them per environment (`development`, `preview`, `production`) with `eas env:create`; `eas.json` names the environment each build profile uses.

## Tests and CI

| Variable | Used by | Purpose |
| --- | --- | --- |
| `E2E_BASE_URL` | Playwright | Test an already-running site instead of starting `pnpm dev` |
| `E2E_EMAIL`, `E2E_PASSWORD` | Playwright (`auth.spec.ts`) | The test account. Default to the QA moderator from `apps/api/.env` when run locally |
| `TEST_MONGO_URI` | API integration tests | Set by the test setup (in-memory MongoDB); not something you provide |
| `CI` | Playwright | Enables a retry and the HTML report |

## Adding a variable

1. Read it in `apps/api/src/config/configuration.ts` (API) or directly as `process.env.X` (web).
2. Add it to the matching `.env.example` with a comment and a safe example value.
3. Add it to `globalEnv` in `turbo.json` so builds are not cached across different values.
4. Add a row here.
