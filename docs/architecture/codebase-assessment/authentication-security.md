# Authentication and security

## How sign-in works

Firebase holds identities and passwords. myHoodora's API holds everything else about a person, and decides what they may do on **every** request.

```mermaid
sequenceDiagram
  participant P as Person
  participant W as Web app
  participant F as Firebase
  participant S as Web server
  participant A as API
  P->>W: Email and password, or Google
  W->>F: Sign in
  F-->>W: ID token
  W->>S: POST /api/auth/session
  S->>A: POST /auth/session
  A->>F: Create session cookie
  A-->>S: Cookie value, 7 days
  S-->>W: HttpOnly cookie
  Note over W,A: The cookie opens pages. API calls carry the ID token.
```

The mobile app skips the cookie. It keeps the Firebase session in the phone's secure storage and sends the ID token with each call.

| Topic | Current behaviour | Source |
|---|---|---|
| Registration | Email and password (at least 8 characters, checked in the apps), Google, Apple on iPhone. The account record is created on the first API call | `apps/web/src/lib/firebase/auth.ts`, `apps/mobile/src/features/auth`, `apps/api/src/users` |
| Password handling | Firebase only. The API never sees a password | |
| Password reset | Firebase sends the link; the web has its own reset page | `apps/web/src/app/(auth)/reset-password` |
| Email confirmation | Our own link: random, stored hashed, valid 24 hours, single use, 3 resends an hour | `apps/api/src/verification/email-verification.service.ts` |
| Web session | 7-day cookie, `HttpOnly`, `SameSite=Lax`, secure in production, renewed at half-life | `apps/web/src/app/api/auth/session/route.ts` |
| Signing out everywhere | Revokes Firebase sessions, records the time, removes registered phones | `apps/api/src/auth` |
| Revocation delay | Immediate for our own actions. Up to 30 seconds for changes made in Firebase | `session-revocation.service.ts` |
| Google outage | Known sessions continue for up to 5 minutes; others get a "try again", not a sign-out | `shared/auth/firebase-auth.guard.ts` |
| Social accounts | One account per email, which depends on a Firebase console setting. **Requires verification** | |

### Gates after sign-in

1. Age: 18 or over. The date is checked and not stored.
2. Current Terms and Privacy Policy accepted.
3. Onboarding: name and location.
4. Hood: verified by location, or approved by staff.

## Permissions

| Layer | What it does |
|---|---|
| Account state | Suspended or closed accounts are refused, except on routes for status and appeal |
| Role | Member, moderator, admin, owner. Each gives a set of capabilities |
| Standing | Posting and messaging also need a verified Hood and a confirmed email |
| Scope | The person's Hood is looked up by the server and never taken from the request |
| Staff rank | No acting on yourself, an equal or a superior |

The capability table is in [admin-panel.md](./admin-panel.md#how-access-works).

## Protections in place

| Area | Protection |
|---|---|
| Input | Unknown fields refused; types and lengths checked |
| Rate limits | Per address, then per person, then per route |
| Uploads | Real type read from the file, size and length limits, daily allowance, storage keys never sent to clients |
| Web headers | Content policy, HSTS, no framing, no content sniffing, referrer and permission limits |
| API headers | Helmet, with only listed web addresses allowed by CORS |
| Email webhooks | Signature and time window checked |
| Privacy | Other people never see an address. Admins can, moderators can't |
| Errors and logs | General messages to clients; emails masked in logs; crash reports scrubbed |
| Secrets | Read from the environment, kept out of git, new commits scanned by gitleaks |
| Staff actions | Recorded in `audit_events` |
| Deletion | 7-day grace, then content, files and sign-in are removed when deletion is live |

## Gaps and recommendations

| # | Gap | Evidence | Why it matters | Recommendation |
|---|---|---|---|---|
| S-1 | **A person's location isn't proven.** The API accepts any point the client sends | `apps/api/src/users/users.service.ts`, `verifyLocation`. Its own comment says it is "only as strong as their honesty" | Someone with basic skills can join a Hood they don't live in. Invites and rewards rest on "verified" | Accept for normal use. **For anything with a prize, add a staff check of winners** |
| S-2 | **No second sign-in step for staff** | No multi-factor code in the API or web | One stolen admin password exposes personal data and can message everyone | Turn on multi-factor sign-in for staff accounts |
| S-3 | `INVITE_HASH_SALT` falls back to the public site address | `apps/api/src/invites/invites.service.ts` | Without a secret, network addresses can be worked out from their hashes | Set it in production, and stop the API starting without it. **Requires verification** |
| S-4 | Deletion defaults to a dry run | `DATA_DELETION_MODE` in `configuration.ts` | If not live, the promise to delete accounts is broken, which is an NDPA and app store risk | Confirm it is `live` |
| S-5 | Apple access isn't revoked when an account is deleted | `docs/backlog-status.md`; no revoke call in code | Apple requires it | Build before the next App Store review |
| S-6 | No error monitoring on the API or web | No library in either | Attacks and faults go unseen | Add monitoring and alerts |
| S-7 | Web content policy allows inline scripts | `apps/web/next.config.js` | Weakens protection if a script injection bug appears | Move to nonces when Next.js setup allows |
| S-8 | Rate-limit counts live in memory | `apps/api/src/shared` guards | Reset on restart, multiply with instances | Use Redis before adding instances |
| S-9 | CSV exports aren't recorded | Builders, invites and prompt answers | No trail when personal data leaves | Audit each export |
| S-10 | Secure storage can fall back to plain app storage on some phones | `apps/mobile/src/core/firebase/secure-storage.ts` | A session could be read on a compromised phone | Accept. Watch how often Sentry reports it |
| S-11 | `ip-api.com` is called over plain HTTP when the host gives no location | `apps/web/src/app/api/ip-location/route.ts` | Sends a visitor's address unencrypted | Use an HTTPS provider, or drop the fallback |
| S-12 | A very deeply nested request returns a 500 | `docs/backlog-status.md` | Noise in logs, not a crash | Limit nesting |

Two operational checks remain open in `docs/backlog-status.md`: disabling QA staff accounts, and a lawyer's review of the legal pages. The keys that were once committed (Cloudinary and database) are reported as replaced on 7 October 2026. **Confirm the old ones no longer work**, because git history still holds them.

## Personal data held

| Data | Where | Note |
|---|---|---|
| Name, email, photo, bio | `users` | |
| Address text and exact point | `users.location`, `users.verificationAttempts` | The most sensitive item. The last 10 attempts are kept |
| Private messages | `messages` | Not end-to-end encrypted |
| Device and network hashes | `users` (invites) | For fraud checks |
| Business phone and registration number | `business_pages` | |

**Residents' phone numbers aren't collected.** That is good for privacy, and it means a reward such as airtime would need a new, consented step.

The compliance position is in `docs/compliance/ndpa.md`.
