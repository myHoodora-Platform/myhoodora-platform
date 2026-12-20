# Festive campaign readiness

Campaign window: December 2026 to the middle or end of January 2027. Assessed 14 December 2026. This document plans and recommends. **Nothing here has been built.**

## The short answer

**About half of the campaign can run today with no code**, using invites, streaks, the Builder badge, festive looks, scheduled Hood posts, broadcasts and promoted posts.

**The other half has no foundation yet.** There is no campaign record, wheel, reward, winner list or second type of badge.

| Component | Ready today | Effort to finish |
|---|---|---|
| Landing page or entry point | 🟡 Invite pages and the feed strip exist | Small |
| Spinning wheel | 🔴 Nothing | Medium to large |
| Daily challenges | 🟡 Daily Hood prompts and activity tracking exist | Small to medium |
| Referral tracking | 🟢 Built | Small |
| Reward eligibility | 🟡 The facts exist, the rules don't | Small |
| Reward verification | 🔴 Only referral fraud flags | Medium |
| Winner management | 🔴 Nothing | Medium |
| Campaign notifications | 🟡 Broadcasts, with defects | Small |
| Achievement badges | 🟡 One permanent badge | Medium |
| Badge display on profiles | 🟡 Avatar only | Small to medium |
| Campaign analytics | 🟡 Partial | Small to medium |
| Switching on and off | 🟡 Separate switches | Small |

**Small** is about 1 to 2 days, **medium** 3 to 5, **large** more than a week, for one engineer who knows the code. These are planning estimates and not commitments.

## Dates that shape the plan

- **15 to 27 December:** the Christmas look runs. It is already armed in production.
- **28 to 31 December:** no look, unless staff extend one.
- **31 December 18:00 to 2 January:** New Year look. It is created by default; confirm it in Admin → Settings → Platform → Seasons.
- **After 2 January:** nothing is scheduled. Staff can add a January season without code.
- **Store reviews can slow down around the holidays.** Plan campaign work as OTA updates, which avoid review.
- **OTA updates reach one app version at a time.** Publish for both 1.0.0 and 1.0.1.

## What can run now, with no code

| Tool | Use | Where |
|---|---|---|
| Launch challenge | Rename it for the season, adjust the rules | Admin → Launch challenge |
| Invites | "Bring your neighbours home for Christmas", with the leaderboard and CSV | Admin → Invites |
| Hood content, with a "festive" tag | A dated daily prompt for each day of the campaign | Admin → Hood content |
| Seasons | Looks, greeting, countdown | Admin → Settings → Seasons |
| Promoted posts | Pinned announcement at the top of the feed, mobile only | Admin → Ads |
| Feedback questions | Polls and opinions inside the app. Avoid their push until H-2 is fixed | Admin → Feedback |
| Broadcasts | Launch and closing messages, **up to 280 characters** (H-1) | Admin → Broadcasts |

## Component by component

Each table answers the eight questions asked: what can be reused, small changes, new work, then backend, web, mobile, admin and risk.

### 1. Landing page and entry point

| | |
|---|---|
| **Reuse** | Invite landing with share images (`apps/web/src/features/invites`), feed strip on both apps, greeting card, marketing components |
| **Small changes** | Let the feed strip open a campaign screen, with text from the server |
| **New** | One public page, such as `/festive`, and one in-app campaign screen |
| **Backend** | Public campaign details, added to `GET /app-config` |
| **Web** | The page, its share image, and an entry in the public list in `apps/web/src/lib/routes.ts` |
| **Mobile** | Campaign screen, and its route in `push-routes.ts` |
| **Admin** | Title, text and dates |
| **Risk** | A `/festive` link won't open the installed app without a store release. Share `https://www.myhoodora.com/i/<code>` links, which already do |

### 2. Spinning wheel

| | |
|---|---|
| **Reuse** | Reanimated and SVG on mobile, Framer Motion on web, transactions and unique indexes, reduced-motion setting |
| **Small changes** | None |
| **New** | The whole feature |
| **Backend** | One endpoint that **chooses the result on the server**, with weights, stock limits, one spin a day, and a record of every spin |
| **Web, mobile** | A wheel that only animates to the result it is given |
| **Admin** | Prizes, weights, stock, daily cap, stop button |
| **Risk** | Highest of all components. A result picked by the app can be forged. Without stock limits it can overspend. Prize draws may need **legal clearance in Nigeria** and must follow Apple and Google contest rules: **Requires verification** by counsel |

### 3. Daily challenges

| | |
|---|---|
| **Reuse** | Daily prompt with a date calendar. `engagement.service.ts` already knows each Lagos day on which someone posted, commented, voted or RSVPed |
| **Small changes** | Show "today's challenge" and a tick on the campaign screen |
| **New** | A short list of challenge types with a target, such as "reply to a neighbour" |
| **Backend** | Work out completion from existing records, using the same approach as streaks |
| **Web, mobile** | A progress row |
| **Admin** | Pick a challenge for each date |
| **Risk** | Reactions don't count towards activity today, and should stay out: they are easy to farm. Challenges that invite low-quality posts add moderation work |

### 4. Referral tracking

| | |
|---|---|
| **Reuse** | Everything: codes, links, posters, Play Store install referrer, first-code-wins, leaderboard, CSV, flags, void and reassign |
| **Small changes** | Count only invites inside the campaign dates. The leaderboard has a start date and no end date |
| **New** | None needed |
| **Backend** | An end-date filter |
| **Web, mobile** | Wording |
| **Admin** | End date on the leaderboard |
| **Risk** | iPhone installs lose the code, so people must type it or reopen the link. An invite counts only for someone who joined within 30 days and verified |

### 5. Reward eligibility

| | |
|---|---|
| **Reuse** | Verified, adult, confirmed email, not suspended, account age, invites, active days: all stored |
| **Small changes** | None |
| **New** | One function that answers "eligible, and if not, why" |
| **Backend** | The function, used by the wheel and by staff |
| **Web, mobile** | Show what is still missing |
| **Admin** | Show the reasons beside each person |
| **Risk** | Exclude staff and the Hood Team. Publish the rules before launch, because changing them midway breaks trust |

### 6. Reward verification

| | |
|---|---|
| **Reuse** | Device and network flags on invites, verification attempts, reports, audit log |
| **Small changes** | Show existing flags in one place |
| **New** | A review step before any prize is released |
| **Backend** | Status on each reward: pending, approved, rejected, fulfilled, expired |
| **Web, mobile** | Status shown to the winner |
| **Admin** | Approve or reject with a reason |
| **Risk** | **A verified address isn't proof of residence** (S-1), so prizes need a person's check. Set `INVITE_HASH_SALT` first |

### 7. Winner management

| | |
|---|---|
| **Reuse** | Admin tables, CSV export, audit log, support chat with winners |
| **Small changes** | None |
| **New** | Winner list, and a claim form with consent |
| **Backend** | A rewards collection, and export |
| **Web, mobile** | "You won" and a claim form |
| **Admin** | Filter, assign, mark as sent, export |
| **Risk** | **No phone numbers are held**, so airtime needs a consented field with a short retention. There is no payment or airtime service, so fulfil by hand this season. Names of winners need permission before publishing |

### 8. Campaign notifications

| | |
|---|---|
| **Reuse** | Broadcasts, push, in-app list, job queue, streak reminder |
| **Small changes** | Fix H-1. Let staff choose the destination and the time |
| **New** | Automatic messages for a win and for an unclaimed prize |
| **Backend** | Destination and schedule on broadcasts, sent through `jobs` |
| **Web** | None beyond the in-app list |
| **Mobile** | Campaign route in `push-routes.ts` |
| **Admin** | Two new fields |
| **Risk** | Broadcasts ignore preferences. Agree a limit, such as two a week, and no sends at night. Push opens can't be measured yet |

### 9. Achievement badges

| | |
|---|---|
| **Reuse** | The Builder badge pattern: earned once, kept after the challenge ends, staff can grant or remove with an audit entry |
| **Small changes** | None. The current badge object holds one achievement and a streak, and shouldn't be stretched |
| **New** | A permanent list of earned achievements for each person |
| **Backend** | A `user_achievements` collection, unique on person and achievement, separate from campaign records. Remove entries when an account is deleted |
| **Web, mobile** | Badge artwork |
| **Admin** | Grant, remove, list |
| **Risk** | Reusing the Builder badge for the festive campaign would make the two impossible to tell apart, except by date |

### 10. Badge display on profiles

| | |
|---|---|
| **Reuse** | Avatar badge on both apps, public profile, badge share page |
| **Small changes** | Add achievements to `GET /users/:uid/public` and `GET /users/me` |
| **New** | A small "Achievements" row on profiles |
| **Backend** | The field above. Older app versions ignore it safely |
| **Web** | `apps/web/src/features/profile/profile-page.tsx` |
| **Mobile** | `apps/mobile/src/features/profile/neighbour-card.tsx` and `account/profile-screen.tsx` |
| **Admin** | Show on the neighbour page |
| **Risk** | **Admin → Launch challenge → "Badges" hides every badge, Builder included.** Turning it off in January would break the promise of permanence. Festive achievements must not depend on that switch |

### 11. Campaign analytics

| | |
|---|---|
| **Reuse** | Activation and challenge dashboards, invite totals, anonymous funnel |
| **Small changes** | Add funnel steps: page viewed, joined, spun, claimed |
| **New** | Daily activity record, campaign summary |
| **Backend** | `daily_activity` (see [analytics-user-data.md](./analytics-user-data.md#instrumentation-to-add)) and a summary endpoint |
| **Web, mobile** | Report the steps |
| **Admin** | One panel: people taking part, spins, rewards by status, cost, new verified members |
| **Risk** | Without a baseline from before launch, the campaign's effect can't be shown. **Add the daily record first** |

### 12. Activation and deactivation

| | |
|---|---|
| **Reuse** | Seasons already switch on and off by date. `GET /app-config` already reaches both apps |
| **Small changes** | None |
| **New** | One campaign record with a start, an end and an on/off switch |
| **Backend** | The API refuses spins and claims outside the dates, whatever the app shows |
| **Web, mobile** | Hide everything when the campaign is off or past its end |
| **Admin** | Start, end, "stop now" |
| **Risk** | Apps keep settings for up to an hour, so the server's check is what really stops a campaign. Ending the launch challenge is separate: use "End challenge", not the badges switch |

## Recommended design

Keep the temporary and the permanent apart. That one decision makes January simple.

```mermaid
flowchart LR
  subgraph Temporary["Temporary: switched off in January"]
    C["campaigns<br/>dates, rules, prizes, switch"]
    E["campaign_entries<br/>spins and completed tasks"]
    R["campaign_rewards<br/>winner, status, claim"]
  end
  subgraph Permanent
    A["user_achievements<br/>who earned what, and when"]
  end
  X["Existing data<br/>users, posts, comments, invites"] --> EL[Eligibility]
  C --> EL
  EL --> E
  E --> R
  E -->|earned| A
  A --> P[Profiles on web and mobile]
  C --> AC[app-config] --> UI[Strip, campaign screen, wheel]
```

One new API module, one web feature folder, one mobile feature folder and one admin page. Existing posts, invites and streaks stay as they are. Give each campaign its own key, so Easter or Independence Day can reuse it.

### Rules for the wheel

1. The server picks the result and saves it before the app animates.
2. A unique key on campaign, person and Lagos day allows one spin a day, even with two phones.
3. Stock is reduced in the same transaction as the win.
4. When a prize runs out, its share goes to "no prize" or a badge.
5. Only eligible people can win items of value. Everyone can win badges.

## Suggested order

| Phase | When | What |
|---|---|---|
| **0. Now, no code** | This week | Existing tools above. Confirm hosting, backups and `INVITE_HASH_SALT`. Ask for legal advice on prize draws |
| **1. Foundations** | 2 to 4 days | Fix H-1 and H-2. Daily activity record. Campaign record and switch. Permanent achievements and profile display |
| **2. Campaign core** | 4 to 7 days | Campaign screen, daily challenges, eligibility, landing page, summary panel |
| **3. Wheel and rewards** | 5 to 8 days, only after legal clearance | Wheel, rewards, winners, claims |
| **4. Wind-down** | Mid to late January | Below |

With 11 days to Christmas, **phases 0 and 1 for Christmas, then phase 2 for New Year and January** is realistic. Treat the wheel as a January feature, or leave it out. It carries most of the risk and the least reusable value.

If only one thing is built, build permanent achievements with the campaign switch. Together with today's invites and daily prompts, that gives a complete and safe campaign.

## Ending the campaign

1. Set the end date, or press "stop now". The server refuses new spins at once.
2. Entry points disappear from both apps within about an hour.
3. Keep claims open for a stated period, then expire them.
4. Let the season end, or set its end date. **Switch pre-made seasons off; don't delete them** (M-7).
5. **Leave "Badges" on.**
6. Export the results, then delete claim details such as phone numbers on the promised date.
7. Check three earned badges on web and mobile.

## Biggest risks

| Risk | Likelihood | Effect | Control |
|---|---|---|---|
| Prize draw without legal clearance | Unknown | High | Legal advice first; badges and recognition only until then |
| Fake accounts winning prizes | High if prizes have value | High | Staff check of every winner; account-age limit |
| API overload | Medium | High | Paid plan, monitoring, staggered messages |
| Long broadcast disappears | Certain over 280 characters | Medium | Fix H-1 |
| Badges hidden in January | Medium | High for trust | Keep achievements apart from the badges switch |
| Can't prove results | High today | Medium | Daily activity record before launch |
| Busy moderators over the holidays | Medium | Medium | Rota, "Needs a reply" view, blocked words |
