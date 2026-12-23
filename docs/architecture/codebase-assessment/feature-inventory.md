# Feature inventory

A feature counts as **Fully implemented** only when its path was traced from screen to API to database. Nothing was clicked through for this assessment, so "fully" describes the code and not a live test.

**Status:** ✅ Fully implemented · 🟡 Partially implemented · 🎨 UI only · ⚙️ Backend only · 📋 Planned · ❌ Not implemented · 🔎 Requires verification · — not applicable

## Account and identity

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| Email and password registration, login | ✅ | ✅ | ✅ | — | |
| Google sign-in | ✅ | ✅ | ✅ Android, 🔎 iPhone | — | iPhone needs a client ID set at build time |
| Apple sign-in | 🟡 | ❌ switched off | ✅ iPhone | — | Someone who joined with Apple can't use the web |
| Email confirmation | ✅ | ✅ | ✅ | — | Required to post and message |
| Password reset | ✅ | ✅ | ✅ | — | |
| Age check, 18+ | ✅ | ✅ | ✅ | — | Birth date not stored |
| Legal acceptance with versions | ✅ | ✅ | ✅ | — | |
| Onboarding | ✅ | ✅ | ✅ | — | |
| Hood verification | ✅ | ✅ | ✅ | ✅ review | Trusts the location sent (S-1) |
| Sign out everywhere | ✅ | ✅ | ✅ | — | |
| Deactivate, reactivate | ✅ | ✅ | ✅ | — | |
| Permanent deletion | 🔎 | ✅ | ✅ | — | Runs only when `DATA_DELETION_MODE=live` |
| Multi-factor sign-in | ❌ | ❌ | ❌ | ❌ | |

## Neighbourhoods

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| Home Hood | ✅ | ✅ | ✅ | ✅ | |
| Ask to join a nearby Hood | ✅ | ✅ | ✅ | ✅ | |
| Follow up to two more Hoods | 🟡 | ❌ | ✅ | ✅ | |
| Ask to move Hood | 🟡 | ❌ | ✅ | ✅ | |
| Post into a followed Hood | 📋 | ❌ | ❌ | — | In `docs/backlog-status.md` |
| Public Hood pages | 📋 | ❌ | — | — | |

## Community

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| News feed | ✅ | ✅ | ✅ | ✅ view | Two different feed endpoints |
| Create posts, photos, polls, events | ✅ | ✅ | ✅ | ✅ as Hood Team | |
| Post audiences | ✅ | ✅ | ✅ | ✅ | Hood, Nearby, Anyone |
| Edit, save, follow a post | 🟡 | ❌ | ✅ | — | |
| Public share previews | ✅ | ✅ | opens in app | — | |
| Reactions | ✅ | ✅ | ✅ | view | |
| Comments and replies | ✅ | ✅ | ✅ | ✅ remove | |
| Like a comment | 🟡 | ❌ | ✅ | — | |
| Safety alerts | ✅ | ✅ | ✅ | ✅ | The only posts that notify a Hood |
| Events and RSVP | ✅ | ✅ | ✅ | via posts | Event push is off by default |
| Groups | ✅ | ✅ | ✅ | ✅ remove | |
| Direct messages | ✅ | ✅ | ✅ | via reports | |
| Group chats | 🟡 | read and reply | ✅ | — | Web can't create or manage |
| Search | ✅ | ✅ | ✅ | by area | Own Hood only |
| Profiles and bios | ✅ | ✅ | ✅ | ✅ | |

## Marketplace and businesses

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| For Sale & Free | 🟡 | 🟡 | 🟡 | ✅ remove | Full sell-to-sold flow, but **a listing can't be edited** |
| Payments | ❌ | ❌ | ❌ | ❌ | By design so far |
| Deals and coupons | ❌ | ❌ | ❌ | ❌ | No code in any app |
| "Marketplace" section | 🎨 | coming soon page | ❌ | — | Separate from For Sale |
| Business application and claim | ✅ | ✅ | ❌ | ✅ | |
| Owner's business page | ⚙️ | ❌ | ❌ | view | `GET /business-pages/mine` has no screen |
| Find local businesses | ❌ | ❌ | ❌ | — | Residents can't see verified businesses |
| Ads and promoted posts | 🟡 | ❌ | ✅ | ✅ | Created by staff; no self-service |

## Safety

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| Report content or a person | ✅ | ✅ | ✅ | ✅ | |
| Block | ✅ | ✅ | ✅ | — | |
| Hood Leads voting | ✅ | ✅ | ✅ | ✅ | |
| Appeals | ✅ | ✅ | ✅ | ✅ | |
| Blocked words | ✅ | applies | applies | ✅ | |
| Kindness reminder | ✅ | ✅ | ✅ | counts | A nudge, never a block |
| Photo moderation | ❌ | ❌ | ❌ | after a report | No automatic image checks |

## Communication

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| In-app notifications | ✅ | ✅ | ✅ | — | |
| Push | 🟡 | ❌ | ✅ | ✅ send | No retry, receipts or open tracking |
| Email on account matters and support | ✅ | ✅ | ✅ | ✅ | |
| Email for alerts, comments, messages, groups | 🎨 | switch only | switch only | — | **Nothing is sent** (H-3) |
| Neighbourhood digest | 🎨 | setting only | setting only | — | **Nothing is sent** (H-3) |
| Broadcasts | 🟡 | receives | receives | ✅ | Over 280 characters fails silently (H-1) |
| Support conversations | ✅ | ✅ | ✅ | ✅ | |
| Feedback prompts | 🟡 | ❌ | ✅ | ✅ | Push link goes to the wrong place (H-2) |
| SMS | ❌ | ❌ | ❌ | ❌ | Interface only |

## Growth and engagement

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| Invite codes and links | ✅ | ✅ | ✅ | ✅ | |
| QR poster | ✅ | ✅ | ❌ | — | |
| Launch challenge | ✅ | ✅ | ✅ | ✅ | One challenge at a time |
| Streaks | ✅ | ✅ | ✅ | ✅ | |
| Builder badge | ✅ | ✅ | ✅ | ✅ | On the avatar |
| Achievement collection on profiles | ❌ | ❌ | ❌ | ❌ | Only one achievement type exists |
| Festive look | ✅ | ✅ | ✅ | ✅ | Signed-in apps only |
| Hood Team content and schedule | ✅ | ✅ | ✅ | ✅ | |
| Hood content follow-ups | 📋 | — | — | — | Uncommitted rules, not connected |
| Hood activation dashboard | ✅ | — | — | ✅ | |
| Spinning wheel, rewards, winners | ❌ | ❌ | ❌ | ❌ | |

## Measurement and platform

| Feature | Overall | Web | Mobile | Admin | Notes |
|---|---|---|---|---|---|
| Growth and Hood insights | ✅ | — | — | ✅ | |
| Active users and retention | ❌ | ❌ | 🟡 | ❌ | See [analytics-user-data.md](./analytics-user-data.md) |
| Usage analytics | 🟡 | ❌ | screens only | ❌ | |
| Error reporting | 🟡 | ❌ | ✅ | ❌ | None on the API |
| Over-the-air updates and version prompts | ✅ | — | ✅ | ✅ | |
| Sign-in for myHoodora AI | ⚙️ 🔎 | consent page | ❌ | ✅ grant | Off by default |
| Light and dark themes | ✅ | ✅ | ✅ | ✅ | |

## What the pattern shows

- **Mobile leads on resident features.** Web lacks post editing, saving, followed Hoods, group chat creation, ads and prompts.
- **Web alone carries operations**: admin, business onboarding, posters and public pages.
- **The gaps that mislead people** are settings that do nothing. They cost more trust than a missing feature.
