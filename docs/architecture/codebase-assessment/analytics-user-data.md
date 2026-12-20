# Analytics and user data

## No figures in this document

This assessment had **no access to the production database**, so it contains no user counts. Estimating them would mislead. Below is what can be measured, how well, and the exact queries that give the numbers.

There are three ways to get figures:

1. **Admin panel, now:** Insights, Activation, Launch challenge, Invites, Feedback and Ads.
2. **The queries below**, run by someone with read access to production.
3. **New measurement**, for the questions today's data can't answer.

## What is available

| Status | Meaning |
|---|---|
| 🟢 **Collected** | Recorded, and shown in the panel or one query away |
| 🟡 **Derivable** | Can be worked out from stored data, with the limits noted |
| 🔴 **Not collected** | Can't be answered without new instrumentation |

| Measure | Status | Where | Limits |
|---|---|---|---|
| Total users | 🟢 | `users` | Exclude removed accounts and the Hood Team account |
| New registrations | 🟢 | `users.createdAt`; Insights | |
| Verified users | 🟢 | `users.verificationStatus`; Insights | Proves a point was sent, not residence (S-1) |
| Location and Hood spread | 🟢 | Insights → neighbour spread | By Hood, city and state |
| Posts, comments, reactions | 🟢 | `posts`, `comments`, `reactions` | Separate the Hood Team's own posts |
| Marketplace activity | 🟢 | `listings` | "Sold" relies on the seller marking it. No money data |
| Business applications | 🟢 | `business_pages` | Page views and leads don't exist |
| Referrals and invites | 🟢 | `users.invitedBy`; Admin → Invites | Link opens are anonymous totals |
| Streaks and Builder badges | 🟢 | `users.engagement` | |
| Broadcast reach | 🟢 | `broadcasts` | Unreliable over 280 characters (H-1) |
| Ad impressions and taps | 🟢 | `ad_events` | Mobile only |
| Contributing users per day, week, month | 🟡 | Union of activity collections | Counts people who **did** something, not people who looked |
| Mobile openers, last 1, 7 or 30 days | 🟡 | `engagement_counters` (`app_open`) | Mobile only, as of **now**. The past can't be rebuilt, because each open overwrites the last date |
| Contributor retention | 🟡 | `users` joined to activity | Understates true retention |
| People reachable by push | 🟡 | `push_devices` | Registered phones, not proven delivery |
| **True DAU, WAU, MAU across web and mobile** | 🔴 | | Web visits aren't recorded at all |
| **Retention by visit** | 🔴 | | Needs a daily record |
| **Push delivery and open rates** | 🔴 | | Receipts and taps aren't kept |
| **Deals** | 🔴 | | The feature doesn't exist |
| **Feature usage on the web** | 🔴 | | No web analytics |
| **Sign-up drop-off by step** | 🔴 | | Only the final state is stored |

### Traps

- **"Active … ago" in the admin isn't activity.** It shows `users.updatedAt`, and the streak refresh rewrites that for many people every six hours (`apps/api/src/users/staff-users.service.ts:113`). Don't report it, and don't compute active users from `updatedAt`.
- **The Insights verification panel counts everyone**, including removed accounts and the Hood Team account (`admin-read.service.ts`). The neighbour spread panel is more careful.
- **Insights groups sign-ups by UTC day**; other dashboards use Lagos days. Figures near midnight differ by an hour's sign-ups.
- **Firebase Analytics undercounts.** It covers mobile, in production, for people who agreed. It also records screens only: the function for events, `trackEvent`, is never called.

## Queries

Written for `mongosh`, connected to the production database with a **read-only** user. Each block stands alone, after the set-up block. They were checked for errors against a local development database; no figures from it are used here.

Run heavy ones on a secondary: `db.getMongo().setReadPref("secondaryPreferred")`.

### Set-up: run first

```js
const TZ = "Africa/Lagos";
const daysAgo = (n) => new Date(Date.now() - n * 864e5);
// Real people: not removed, not the official account
const people = { purgedAt: null, accountKind: { $ne: "team" } };
// Everything people do, and who did it. The Hood Team is left out.
const acts = [
  ["posts", "authorUid"], ["comments", "authorUid"], ["reactions", "uid"], ["poll_votes", "uid"],
  ["rsvps", "uid"], ["messages", "senderUid"], ["listings", "sellerUid"],
];
const teamUids = db.users.distinct("uid", { accountKind: "team" });
const activity = (from) => {
  const part = ([c, who]) => [
    { $match: { createdAt: { $gte: from }, [who]: { $nin: teamUids } } },
    { $project: { _id: 0, uid: "$" + who, day: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TZ } } } },
  ];
  return [...part(acts[0]), ...acts.slice(1).map((a) => ({ $unionWith: { coll: a[0], pipeline: part(a) } }))];
};
```

### People

```js
// Totals
({
  registered: db.users.countDocuments(people),
  open: db.users.countDocuments({ ...people, deactivatedAt: null }),
  verified: db.users.countDocuments({ ...people, deactivatedAt: null, verificationStatus: "verified" }),
  onboardedNotVerified: db.users.countDocuments({ ...people, deactivatedAt: null, isOnboarded: true, verificationStatus: { $ne: "verified" } }),
  emailConfirmed: db.users.countDocuments({ ...people, deactivatedAt: null, emailVerifiedAt: { $ne: null } }),
  suspended: db.users.countDocuments({ ...people, accountStatus: "suspended" }),
});
```

```js
// New registrations per Lagos day, last 30 days
db.users.aggregate([
  { $match: { ...people, createdAt: { $gte: daysAgo(30) } } },
  { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TZ } }, signups: { $sum: 1 },
              verified: { $sum: { $cond: [{ $eq: ["$verificationStatus", "verified"] }, 1, 0] } } } },
  { $sort: { _id: 1 } },
]).toArray();
```

```js
// Verified neighbours by Hood
db.users.aggregate([
  { $match: { ...people, deactivatedAt: null, verificationStatus: "verified", neighborhoodId: { $type: "string" } } },
  { $group: { _id: "$neighborhoodId", neighbours: { $sum: 1 } } },
  { $lookup: { from: "neighborhoods", let: { id: { $toObjectId: "$_id" } },
               pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$id"] } } }, { $project: { name: 1, city: 1, state: 1 } }], as: "hood" } },
  { $project: { _id: 0, neighbours: 1, hood: { $first: "$hood.name" }, city: { $first: "$hood.city" }, state: { $first: "$hood.state" } } },
  { $sort: { neighbours: -1 } },
]).toArray();
```

### Activity

```js
// Contributors per day, last 30 days (the closest thing to DAU with history)
db.posts.aggregate([
  ...activity(daysAgo(30)),
  { $group: { _id: { day: "$day", uid: "$uid" } } },
  { $group: { _id: "$_id.day", contributors: { $sum: 1 } } },
  { $sort: { _id: 1 } },
]).toArray();
```

```js
// Contributors in the last 1, 7 and 30 days
[1, 7, 30].map((n) => ({
  days: n,
  contributors: db.posts.aggregate([...activity(daysAgo(n)), { $group: { _id: "$uid" } }, { $count: "n" }]).toArray()[0]?.n ?? 0,
}));
```

```js
// Mobile app openers, as of now only
[1, 7, 30].map((n) => ({
  days: n,
  mobileOpeners: db.engagement_counters.countDocuments({ key: "app_open", lastAt: { $gte: daysAgo(n) } }),
}));
```

```js
// Content per week, last 8 weeks, with the Hood Team's share
db.posts.aggregate([
  { $match: { createdAt: { $gte: daysAgo(56) }, removedAt: null } },
  { $group: { _id: { $dateTrunc: { date: "$createdAt", unit: "week", timezone: TZ, startOfWeek: "monday" } },
              posts: { $sum: 1 }, byHoodTeam: { $sum: { $cond: [{ $eq: ["$source", "team"] }, 1, 0] } },
              comments: { $sum: "$commentCount" } } },
  { $sort: { _id: 1 } },
]).toArray();
```

```js
// Posts by category, and reactions by type, last 30 days
({
  posts: db.posts.aggregate([{ $match: { createdAt: { $gte: daysAgo(30) }, removedAt: null } }, { $group: { _id: "$category", n: { $sum: 1 } } }, { $sort: { n: -1 } }]).toArray(),
  reactions: db.reactions.aggregate([{ $match: { createdAt: { $gte: daysAgo(30) } } }, { $group: { _id: "$type", n: { $sum: 1 } } }, { $sort: { n: -1 } }]).toArray(),
});
```

### Retention

```js
// Of each week's new people, the share who contributed again in days 7 to 13 and 28 to 34.
// Cohorts too recent to judge show null.
db.users.aggregate([
  { $match: { ...people, createdAt: { $gte: daysAgo(90) } } },
  { $project: { uid: 1, createdAt: 1, week: { $dateTrunc: { date: "$createdAt", unit: "week", timezone: TZ, startOfWeek: "monday" } } } },
  ...acts.map(([c, who]) => ({ $lookup: { from: c, localField: "uid", foreignField: who, as: c, pipeline: [{ $project: { _id: 0, createdAt: 1 } }] } })),
  { $project: { week: 1, createdAt: 1, days: { $map: { input: { $concatArrays: acts.map(([c]) => "$" + c) }, as: "a",
      in: { $floor: { $divide: [{ $subtract: ["$$a.createdAt", "$createdAt"] }, 864e5] } } } } } },
  { $project: { week: 1,
      d7: { $anyElementTrue: [{ $map: { input: "$days", as: "d", in: { $and: [{ $gte: ["$$d", 7] }, { $lte: ["$$d", 13] }] } } }] },
      d28: { $anyElementTrue: [{ $map: { input: "$days", as: "d", in: { $and: [{ $gte: ["$$d", 28] }, { $lte: ["$$d", 34] }] } } }] } } },
  { $group: { _id: "$week", people: { $sum: 1 }, week1: { $sum: { $cond: ["$d7", 1, 0] } }, week4: { $sum: { $cond: ["$d28", 1, 0] } } } },
  { $project: { people: 1,
      week1: { $cond: [{ $lt: ["$_id", daysAgo(21)] }, "$week1", null] },
      week4: { $cond: [{ $lt: ["$_id", daysAgo(42)] }, "$week4", null] } } },
  { $sort: { _id: 1 } },
]).toArray();
```

### Marketplace, businesses and events

```js
({
  listings30d: db.listings.aggregate([{ $match: { createdAt: { $gte: daysAgo(30) } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]).toArray(),
  sellers30d: db.listings.distinct("sellerUid", { createdAt: { $gte: daysAgo(30) } }).length,
  enquiries30d: db.conversations.countDocuments({ "context.type": "listing", createdAt: { $gte: daysAgo(30) } }),
  businesses: db.business_pages.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]).toArray(),
  rsvps30d: db.rsvps.countDocuments({ createdAt: { $gte: daysAgo(30) } }),
});
```

### Invites, challenge and push

```js
// Referrals since the launch challenge began. Only verified, age-checked people count.
const start = db.engagement_settings.findOne({ key: "engagement" })?.challengeStartsAt ?? new Date("2026-11-16T23:00:00Z");
({
  joinedByInvite: db.users.countDocuments({ ...people, "invitedBy.at": { $gte: start } }),
  verifiedByInvite: db.users.countDocuments({ ...people, "invitedBy.at": { $gte: start }, verificationStatus: "verified", ageConfirmedAt: { $ne: null } }),
  invitersWithOneOrMore: db.users.distinct("invitedBy.uid", { ...people, "invitedBy.at": { $gte: start } }).length,
  builders: db.users.countDocuments({ ...people, "engagement.builderAt": { $ne: null }, "engagement.builderRevoked": { $ne: true } }),
  funnel: db.funnel_counts.aggregate([{ $match: { day: { $gte: start.toISOString().slice(0, 10) } } }, { $group: { _id: "$event", n: { $sum: "$n" } } }]).toArray(),
});
```

```js
// People who can be reached by push, by platform
db.push_devices.aggregate([
  { $match: { lastSeenAt: { $gte: daysAgo(60) } } },
  { $group: { _id: "$platform", phones: { $sum: 1 }, people: { $addToSet: "$uid" } } },
  { $project: { phones: 1, people: { $size: "$people" } } },
]).toArray();
```

## Instrumentation to add

In order of value for effort:

| # | Add | What it answers | Size |
|---|---|---|---|
| 1 | A `daily_activity` collection: one row per person, per Lagos day, per platform, written at most once a day from the API's account check. Keep 13 months | Real DAU, WAU, MAU and retention on web and mobile | Small |
| 2 | A `lastSeenAt` on the person, from the same place. Use it in the admin in place of `updatedAt` | Honest "last active" | Small |
| 3 | Record push taps: the app reports the notification it was opened from | Push open rate | Small |
| 4 | Fetch Expo receipts, and store totals per send | Push delivery rate | Medium |
| 5 | Named steps for sign-up, sent from both apps to the existing anonymous funnel | Where people drop out | Small |
| 6 | Call `trackEvent` for key actions on mobile, with consent | Feature usage | Small |
| 7 | A web analytics tool that fits the privacy policy | Campaign traffic and sources | Small to medium |

Items 1 and 2 use data the person already sends and need only a line in the privacy policy. **Ship item 1 before the campaign starts**, because past days can't be recovered.
