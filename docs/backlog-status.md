# Backlog status

_As of 2 October 2026. Each line was checked against the code or by running it; nothing is marked verified on trust._

- ✅ **Implemented / verified**: in the code and exercised by a test or a direct check, named in the row.
- 🟡 **Requires manual action**: needs a dashboard, a credential, a domain, a lawyer or a human click. What remains is stated.
- ⏳ **Post-MVP**: deliberately deferred.
- ⚠️ **Blocked** / ❌ **Not implemented**: stated with the reason.

"Verified" means the repository's behaviour. It does **not** mean the product is production-ready: the 🟡 rows stand between this code and a launch.

## Security and operations

| Item | Status | Detail |
| --- | --- | --- |
| Rotate Cloudinary key | ✅ reported | **Reported rotated by the owner on 7 October 2026.** Not checkable from the repository: confirm the old key is refused by Cloudinary. Background: the real key was committed in `apps/api/.env.example` (commits `532fc3c`, `a8fa360`); the file is clean now but history is not. Generate a new key in the Cloudinary console, delete the old one, update the API host and local `.env`. Do this before pushing those commits anywhere |
| Rotate MongoDB password | ✅ reported | **Reported changed by the owner on 7 October 2026.** Not checkable from the repository. (Atlas → Database Access → new password → update `MONGODB_URI` on the API host and locally) |
| Verify Resend sending domain | 🟡 | Add Resend's DNS records for the sending domain; create a sending-only key and the webhook. Until then mail only reaches the Resend account owner. **Now blocks posting:** since 7 October 2026 posting and messaging need a confirmed email, and the confirmation link is sent by email. Until this is done, deploy the API with `EMAIL_CONFIRMATION_REQUIRED=false` |
| Set production env on the API host | 🟡 | List in `environment.md`. The API now refuses to start in production if a required variable is missing, including Firebase credentials |
| Run `pnpm migrate` in production | 🟡 | `migrate:dry` first. Idempotent (`migrations.e2e-spec`) |
| Disable QA staff accounts at launch | 🟡 | Firebase console → disable; role → `member` |
| Lawyer review of privacy, terms, guidelines | 🟡 | Not a code task |
| `helmet`, compression, shutdown hooks in the API | ✅ | `apps/api/src/main.ts`. Checked against the running API: security headers present, `X-Powered-By` gone, the event stream is not compressed and still delivers at once |
| CSP / HSTS / frame headers on the web | ✅ | `apps/web/next.config.js`. Browser tests assert the headers and fail on any policy violation, in development and against a production build. Limitation: `script-src` allows `'unsafe-inline'` (`security.md`) |
| Require Firebase credentials in `validateEnv` | ✅ | Firebase is required: every API request is verified with the Admin SDK. Production needs the three `FIREBASE_*` values or `GOOGLE_APPLICATION_CREDENTIALS` (`configuration.spec.ts`) |
| Deployment configuration / runbook | ✅ runbook · ❌ host config | `deployment.md`: API first, health, migrations, web, smoke tests, rollback. No host-specific config files were added, because the hosts' settings aren't in the repository to check them against |

## Tests and CI

| Item | Status | Detail |
| --- | --- | --- |
| Fix `security.e2e-spec` event-date test | ✅ | Already corrected in the repository (uses a date 7 days ahead); the suite passes |
| Run unit and e2e tests in CI | ✅ written · 🟡 first run | `.github/workflows/ci.yml` now runs lint, types, unit tests, API integration tests, the build, and the signed-out browser tests. It has not run on GitHub yet: watch the first run. On 6 October 2026 its push trigger was corrected from `develop` (a branch that does not exist) to `development`, it was moved to Node 24, and a secret-scanning job (gitleaks, over the commits each push or pull request adds) was added; none of that has run on GitHub either |
| Stop `--fix` in the API lint script | ✅ | `lint` reports only; `lint:fix` fixes |
| e2e for `/media`, `/search`, `/realtime` | ✅ | `test/media-search-realtime.e2e-spec.ts` (14 tests) |
| Browser e2e (Playwright) for core flows | ✅ auth, session, admin, accessibility · ❌ resident flows | 39 tests pass. Posting, commenting, uploading and searching as a **verified resident** are not browser-tested: no verified test account exists. They are covered by API integration tests |
| Click-through test of "Sign out everywhere" | ✅ | `e2e/auth.spec.ts`: this browser signs out at once and a second signed-in browser is turned away |

## Features

| Item | Status | Detail |
| --- | --- | --- |
| Mobile app | 🟡 foundation | In the workspace and CI (lint, types, tests, iOS/Android bundle). Sign-in, onboarding, Hood feed (read), notifications and push are built and tested in code; not yet run on a phone (no dev build made). See `docs/mobile/` |
| Push notifications | ✅ API · 🟡 device | `PUT/DELETE /push/devices`, every notification pushed per preference (`push.e2e-spec`). Needs FCM and APNs credentials in the EAS project before a phone receives one (`apps/mobile/README.md`) |
| Apple sign-in | ⏳ | Removed from the UI; one flag (`APPLE_SIGN_IN_ENABLED`) restores it. Not enabled in Firebase |
| Google sign-in: button | ✅ wired · 🟡 click-test | Enabled in Firebase (confirmed with Firebase's API). Browser test: opens Google's window; cancelling is silent. Completing a sign-in needs a real Google account |
| Google One Tap on the landing, login and register pages | ✅ wired · 🟡 console + click-test | Uses Google Identity Services with FedCM; loads within the content policy; never shown to signed-in users. Needs `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and the site's origin under the OAuth client's Authorised JavaScript origins |
| Google sign-in to an existing account | ✅ | Does not overwrite or duplicate the account (`communications.e2e-spec`). Depends on Firebase's default "one account per email" setting: confirm it in the console |
| SMS provider and phone number | ⏳ | The "Phone number: coming soon" row was removed from Settings. The `SmsProvider` port stays, unused |
| Batch admin broadcasts | ✅ | Answers at once, delivers in batches of 1,000, never duplicates, guards double-sends, records failures, retries, resumes after a restart (`broadcasts.e2e-spec`, 6 tests with 2,300 recipients). Admin UI shows progress and a retry control; that UI was not browser-tested (the test account is a moderator, who cannot broadcast) |
| Media shapes on listings | ✅ code · 🟡 visual check | API returns `photoAspects`; the detail page shows photos at their own shape with a full-screen viewer; cards are square from first paint with a category-icon fallback for broken images. API-tested. Not seen in a browser: the test account has no access to For Sale |
| Direct-upload sweep | ✅ | The existing design (uploads through the API; direct browser uploads optional and off) was kept. Added: abandoned direct uploads are deleted hourly (`storage.service.spec`) |
| Link previews, `robots`, sitemap, `metadataBase` | ✅ | Public pages have their own title, description, canonical URL and preview card; signed-in pages are `noindex`. 🟡 Set `NEXT_PUBLIC_APP_URL` in production or the URLs say `localhost` |
| Public neighbourhood pages | ⏳ | |
| Alternative verification methods | ⏳ | |
| Dark mode | ✅ signed-in app, onboarding, admin · ❌ public pages (by design) | System / Light / Dark in Settings → Account. No flash on load. Axe-clean in dark on ten pages. Seen by eye on the feed, settings, admin and help; resident-only screens (a populated feed, chat, listings) were not seen in dark |
| Accessibility pass | ✅ main pages · ❌ full audit | Fixed: unlabelled form fields, an unnamed password toggle, errors not tied to inputs, two sections whose content was hidden from screen readers, sub-AA teal and grey text, coral-on-coral badges, missing reduced-motion support. Axe reports no serious issues on 7 public and 10 signed-in pages. Not done: a screen-reader walkthrough, and decorative mock-ups on `/ai` and brand swatches on `/press` remain under AA contrast |
| Marketplace nav | ⏳ (kept as "Soon") | Verified in a browser: labelled "Soon" and leads to a coming-soon page |

## Documentation and cleanup

| Item | Status | Detail |
| --- | --- | --- |
| `/docs` as the tracked source of truth | ✅ | Un-ignored in `.gitignore`. Old plans and worklogs moved to `docs/archive/`; scanned for secrets before tracking |
| Root, web, API and mobile READMEs | ✅ | Rewritten against the code; they point here |
| `apps/web/.env.example` | ✅ | Every variable the web code reads, no values. `apps/api/.env.example` corrected |
| Stale "planned" comments | ✅ | Each endpoint was checked against the API's routes before its comment was changed to `live:` |
| `users.service.ts` TODO | ✅ removed | Obsolete: "join the nearest Hood when none matches" is the hood-request feature (contract §16), already built |
| Roadmap and current state | ✅ | `roadmap.md`, `current-state.md` |
| Dead files, unused UI, `JWT_*` | ✅ | Removed after a repository-wide reference check: `lib/firebase.ts`, `confirm-overlay.tsx`, `lib/coming-soon.ts`, six unused UI components and two Radix dependencies, `JWT_SECRET` / `JWT_EXPIRES_IN` |
| Mobile package manager / TypeScript | ✅ | Mobile is in the pnpm workspace (its `package-lock.json` removed). It keeps TypeScript 6.0 (the Expo SDK 57 template); the rest of the repository is on 5.9 |

## Open from 26 October 2026 (WP-1 verification and security patch)

| Item | Status | Detail |
| --- | --- | --- |
| Run the WP-1 crash-reporting checks | 🟡 | Preview build with Settings → Diagnostics (shown only when `EXPO_PUBLIC_QA_TOOLS=true`, never in production): test error, unhandled rejection, render crash (crash screen), native crash. Check readable stack traces and that the made-up email, phone and token arrive as `[Filtered]` in Sentry (`myhoodora-mobile`, EU region). Resolve the transport-check issue MYHOODORA-MOBILE-1 afterwards |
| Logins fail while the API is waking up | ✅ 29 Oct | UptimeRobot (monitor `myhoodora-mvp-api-n1id.onrender.com`) calls `GET /api/health` every 5 minutes with a 30 s timeout, so Render's free tier (which sleeps after 15 idle minutes) stays awake; responses ~150 ms. Render's free hours are 750 a month per workspace: one always-on service uses about 744, so a second free service would run out. If the monitor stops, the 50 s cold start comes back |
| Google sign-in on iOS | 🟡 | `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` is unset in EAS and locally, so the iOS button says it isn't set up. Add the iOS OAuth client (Firebase → iOS app `com.myhoodora.app`) |
| Google Play signing fingerprint | 🟡 at store setup | The EAS keystore's SHA-1/SHA-256 are in Firebase. When the app goes on Google Play, add Play's app-signing fingerprints too (Play Console → Setup → App signing), or Google sign-in fails for store installs |
| Back up the Android signing key | 🟡 | Created by EAS on 26 October 2026. `eas credentials -p android` → Keystore → download; keep it outside git. It becomes the Play upload key |
| Real-iPhone builds | 🟡 | Needs one interactive Apple sign-in and device registration: `eas build -p ios --profile preview`. Until then, use the `preview-simulator` profile |
| `expo-updates` for build channels | ✅ 6 Nov | Installed with `updates.url` set; builds made from now on take `eas update` per channel. Store release checklist: `docs/mobile/play-store-release.md` |
| Commit the mobile changes | 🟡 | Uncommitted on `deps-sdk57-patch-updates`: Diagnostics panel and `qaTools` flag, `@sentry/cli` as a direct devDependency, `eas.json` (simulator profile, `SHARP_IGNORE_GLOBAL_LIBVIPS`), `ITSAppUsesNonExemptEncryption`, `.env.example` |
| Web/API security patch | ✅ merged · 🟡 deploy | Merged into `feed-redesign` (18bdedc): Next.js 16.4.3, maplibre-gl 6, multer and body-parser overrides, upload limits. Not deployed yet: deploy the API first (it closes an unauthenticated crash). maplibre 6 needs WebGL2 (iOS 15+) |
| Remaining audit findings | ✅ 29 Oct | 46 vulnerable package versions down to 17, in three checked batches with no major upgrades. What's left needs NestJS 11, zod 4, vitest 4 or an upstream release, and none is reachable in a way that matters now: table in `security.md` → Dependency audit |
| Deeply nested JSON returns 500 | ❌ | A body nested about 5,000 levels overflows the validation pipe's stack. Caught, so the API keeps running, but logged as a server error. Limit nesting depth before validation |
| Web pages in place of the API | 🟡 watch | Seen 29 Oct: Cloudflare's "Just a moment…" check and Render's restart page reached the app. The app now says it can't reach myHoodora instead of showing the page, and reports each one to Sentry (warning "A web page instead of the API", tag `where:api-edge-page`, at most one per phone every 10 minutes) with the status, host, route, `server` and `cf-mitigated` headers and the `cf-ray` id. `cf_mitigated:challenge` is Cloudflare's bot check: if those keep coming, ask why API requests from the app are being challenged |
| Connect Sentry in the Expo dashboard | ⏳ suggestion | Optional: shows Sentry errors next to builds in Expo. Not needed for reporting |

## Hood activation and the Launch Challenge (from 17 November 2026)

Plan: [product/hood-activation-plan.md](./product/hood-activation-plan.md). Content: [product/hood-content-bank.md](./product/hood-content-bank.md) (180 items).

| Item | Status | Notes |
| --- | --- | --- |
| Hood Team account, official posts, pins, scheduling, content bank, activation plan, daily prompt (API) | ✅ built | Contract §37. `test/hood-content.e2e-spec.ts` (120 neighbours, 120 posts, 4 Hoods) |
| Admin → Hood content (web) | ✅ built | Activation · Post as Hood Team · Content bank (import, city versions) · Daily prompt · Scheduled |
| "Official · Hood Team", "Staff" and "Pinned" labels (web + app) | ✅ built | App change ships by OTA |
| Ops: import the bank, fill Lagos/Ibadan versions of info items, apply activation, switch daily prompt on | ⬜ to do | Info items with `[FILL: …]` post only where a checked city version exists |
| Starter chips in the composer (web + app) | ✅ built | From `GET /hood-content/starters`, shown in quiet feeds |
| Post audiences, public link previews, "See more on myHoodora" card | ✅ built | Contract §38. "Open in the app" on Android web; nearby fill done 17 Nov |
| Invite codes + referral paths (WP-E): personal code/link, `ref` on every share, `/i/<code>` landing, sign-up code field, "Who invited you?", Invite page with Builder progress, admin leaderboard + CSV, void/reassign API, priority verification | ✅ API + web + app (17 Nov). Also done: QR poster, admin void/reassign/"It's fine", flagged devices, Play install referrer (OTA), app links (config ready). **Manual:** set `ANDROID_SHA256_CERT_FINGERPRINTS` (web) and `INVITE_HASH_SALT` (API); app links work from the next store build (bump `version`) |
| Festive seasons (WP-D): admin Seasons page (Lagos-time dates, look, greeting, illustration + credit, preview), `season` in /app-config, web + app lights/sparkles/fireworks, greeting card with hatted mascot, New Year countdown, Festive effects switch | ✅ 17 Nov (Christmas 15–27 Dec, New Year 31 Dec 18:00 – 2 Jan pre-made) |
| Streaks, Hood Builder badge, launch challenge (WP-C): counted from posts/replies/votes/RSVPs since 17 Nov, one free day a week, mascot badge on avatars (web + app), progress on Invite, Admin → Launch challenge (rules, end/reopen, switches, builders CSV), grant/take on neighbour page | ✅ 17 Nov. Builder = **5** verified invites (raised from 3) or 5 active days; a challenge strip at the top of the feed (web + app) opens Invite. 18:00 streak reminder push (Settings → Streak reminders) and "Share my badge" (WhatsApp card + saved image) done 17 Nov |
| Web app prompts (WP-H): mobile-web "Open in the app" banner, "Better in the app" sheet, desktop QR card, admin App prompts, shared-link sign-in sheet with one-tap Google, anonymous funnel counts | ✅ 17 Nov. **Manual:** set `NEXT_PUBLIC_IOS_APP_ID` and the iOS store link once the iPhone app is live |
| Nearby fill + share note: quiet Hoods show Anyone/Nearby posts from next door, labelled; sharing a Hood-only post says outsiders see a preview | ✅ 17 Nov |
| Moderator console (WP-B): Needs a reply (newcomers first, 2-hour target), reply as me or as Hood Team, reply-time stats, Hood assignments + My Hoods | ✅ 17 Nov (live: `console.changed` on the staff channel, plus a minute refresh) |
| Dashboards (WP-F): Admin → Activation (every Hood red/amber/green with what it still needs, Hood Team share), challenge weekly invite sign-ups, funnel, Builders, keep/push/end advice | ✅ 17 Nov |
| Photo uploads from the app (iOS + Android) | ✅ fixed 17 Nov | Expo 57's global fetch can't send React Native file parts, so every upload failed on the phone ("can't reach myHoodora"). Uploads now use XMLHttpRequest; the API retries a Cloudinary timeout once and answers 503, not "try a different file". Verified on a Redmi (1 and 5 photos). **Ships by OTA** |
| UI review on a real phone (Redmi) and at phone width (web) | ✅ 17 Nov | Lights under the header, ribbon not red outline on the greeting, invite-code spacing and font, progress tracks, "Anyone" chip label, own badge on Menu/Settings, composer prompt, sign-in sheet focus. Not yet: iPhone, app light mode |
| Flaky end-to-end suites (`upload-limits`, `invites`) under the full parallel run | ✅ fixed 17 Nov | Each Jest worker gets its own upload temp folder (`UPLOAD_TMP_DIR`); see the commit for the invites crowd fix |

## Next release (after PR #90)

Agreed 17 Nov: these go with the next release, not the Hood activation PR.

| Item | Status | Notes |
| --- | --- | --- |
| Followed Hoods: post, vote in polls and RSVP there (not only react and reply) | ⬜ next release (asked 17 Nov) | API: let `POST /posts` take a followed Hood's `neighborhoodId`, polls and RSVPs load by own + followed Hoods; web and app composers get a "Post to" choice; update the hood-requests e2e |
| iPhone check of everything above, and the app in light mode | ⬜ next release | So far one Android phone (Redmi) and phone-width web |
| Apple sign-in on the web | ⬜ next release | Needs an Apple Service ID and the Apple provider in Firebase, then `APPLE_SIGN_IN_ENABLED=true` |
| App links from WhatsApp straight into the app | 🟡 building (18 Nov) | Version 1.0.1 (PR #91): Android version code 4 to the internal track; iOS rebuilt after enabling Associated Domains on the App ID (the 16 Nov profile didn't have it) |
| `NEXT_PUBLIC_IOS_APP_ID` and the iOS store link | ⬜ next release | Once the iPhone app is live (Apple ID `6835366892`) |
| Smaller EAS build upload (`.easignore`) | ⬜ todo (18 Nov) | Every build uploads the whole repo, 272 MB: web, API, docs, and 72 MB of store screenshots in `apps/mobile/store`. Add an `.easignore` that leaves out what the app build doesn't need, then check the archive size and that a build still passes. Note that `.easignore` replaces `.gitignore` for EAS, so copy those rules in too |
| App links on the bare domain | ⬜ todo (18 Nov) | `myhoodora.com/.well-known/*` redirects (308) to `www`, and Apple and Android don't follow redirects for these files, so `myhoodora.com/p/...` links open in the browser. `www` links work. Serve `/.well-known/*` on the bare domain without the redirect (Vercel domain settings) |
| App Store listing and review | ⬜ in progress (18 Nov) | Build 1.0.1 to TestFlight, then test on a real iPhone. In App Store Connect: screenshots (`apps/mobile/store`), description, keywords, support and privacy links, the App Privacy answers. A **reviewer account that is already verified with a Hood** (reviewers can't confirm a Lagos address). Then submit for review |
| iOS builds with the iOS 27 SDK (Xcode 27) | ⬜ before **April 2027** (noted 18 Nov) | App Store Connect warning 90725 on 1.0.1 (5): it was built with the iOS 26.5 SDK, and from April 2027 uploads must use the iOS 27 SDK (Xcode 27 or later). Not blocking now. Fix: point the EAS iOS build image at Xcode 27 (`"ios": { "image": "..." }` in `eas.json`, from Expo's list of build images) once our Expo SDK supports it, probably with an Expo SDK upgrade. Then run a TestFlight build to check |
| Revoke Apple sign-in when an account is deleted | ⬜ todo (18 Nov), **needed for the App Store** | Apple requires apps with Sign in with Apple to revoke the person's Apple token when they delete their account (account deletion rules, guideline 5.1.1(v)). Needs a "Sign in with Apple" key (.p8) from Certificates, Identifiers & Profiles → Keys. At sign-in the app sends Apple's authorisation code, and the API exchanges it for a refresh token, stored encrypted. On deletion the API calls Apple's `auth/revoke`. Reviewers rarely test it, but it's required. Details: `docs/mobile/app-store-release.md` section 1 |
| Two app versions in the wild | ⬜ ongoing | Updates follow the app version. Until most people have 1.0.1, a quick fix is published twice: from a 1.0.0 checkout and from 1.0.1 |

## Privacy policy update (to do later, noted 18 December 2026)

Not done yet, on purpose: a new privacy version asks every member to accept it again (docs/compliance/legal-versions.md). When it's written, it must cover:

- [ ] **Our own analytics** (contract §59): actions (posted, reacted, messaged, searched…) recorded for everyone as part of running the service, tagged with the person's "Help improve myHoodora" answer; screens and time on them only after a yes; every yes and no logged (who, when, platform, policy, where); linked to the account; kept 13 months; deleted with the account; staff see counts, and owner and admins can see one person's timeline and who said no, with every look audited.
- [ ] **Activity emails and the digest** (contract §58).
- [ ] **Browser notifications and the "while you were away" push** (contract §60): a browser's push address is stored with the account and sent through the browser maker's push service (Google, Mozilla, Apple, Microsoft); the away push uses when someone was last seen.
- [ ] **Feature flags and experiments**, if used on people (which version someone sees is recorded with their account).
- [ ] Raise `ANALYTICS_POLICY_VERSION` with it, so everyone is asked "Help improve myHoodora?" again under the new wording.

## Notification reach (23 December 2026, contract §60)

- [ ] **Render:** add `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` (generated once; keep the pair, a new pair cuts off subscribed browsers). Until then the website never asks.
- [ ] After deploy, check in real Chrome: allow notifications on www.myhoodora.com, send a test broadcast to yourself, tap it. (Playwright's Chromium has no push service, so this can't be automated.)
- [ ] Watch Admin → Insights for `away_nudge` opens in the first week.

## Known issues left open

- `test/security.e2e-spec.ts` now and then drops a connection ("socket hang up" / ECONNRESET in the web-session-cookie tests), roughly 1 run in 3–6 even on its own; on a busy machine the rest of that suite then times out. Seen 17 Nov; not from the Hood activation work (it touches neither session cookies nor the outage simulation). Run the suite on its own to confirm a failure there before suspecting a change.
- The page gate remembers "live" per server instance for 60 seconds.
- Revocations made directly in Firebase (password reset, disabling a user in the console) take up to 30 seconds to reach the API, in exchange for not calling Google on every request. "Sign out everywhere" and admin suspensions are immediate (`authentication.md`).
- The Google OAuth client is missing `http://localhost:3000` (and the production origin) under Authorised JavaScript origins, so Google One Tap fails with `origin_mismatch` until they are added.
- `@nestjs/swagger` 11 is installed against NestJS 10 (a peer-dependency warning on install; it works).
- `turbo build` prints "IO error: No such file or directory" after a successful build (a cache-output warning; the build is fine).
- No Safari or Firefox testing; real-device testing so far is one Android phone (Redmi, Android 16, 17 Nov), no iPhone yet.
