# Platform overview

## What myHoodora is

myHoodora is a neighbourhood social network for Nigeria. People prove where they live, join their Hood, and then share posts, safety alerts, events and items for sale with the people around them. It is comparable to Nextdoor and adapted for Nigeria: Lagos time, naira prices, WhatsApp-first sharing, and Nigerian states and local government areas.

## Who uses it

| Person | What they can do |
|---|---|
| **Visitor** (signed out) | Read marketing pages, open posts shared as "Anyone", see teasers of private posts, open invite links, apply for a business page |
| **Unverified member** | Sign in, complete onboarding, request to join a Hood. No access to Hood content |
| **Verified neighbour** | Read the Hood, react, report. With a confirmed email as well: post, comment, sell, message and create groups |
| **Hood Lead** | Also votes on reported content in their Hood |
| **Moderator** | Staff: handles reports, verification and replies |
| **Admin** | Staff: also suspends people and manages Hoods, content, campaigns, broadcasts, ads and settings |
| **Owner** | Staff: also appoints and removes admins |

## The parts

| Part | What it is | Location |
|---|---|---|
| **Web app** | Marketing site and signed-in web app | `apps/web` |
| **Admin panel** | Staff tools at `/admin`, **inside the web app**. It is not a separate application and has no mobile version | `apps/web/src/app/admin`, `apps/web/src/features/admin` |
| **Mobile app** | One codebase for Android and iPhone | `apps/mobile` |
| **API** | The only service that reads or writes business data | `apps/api` |
| **Shared packages** | Types and rules shared by web and mobile, design colours, web components, lint and TypeScript settings | `packages/api-contract`, `packages/design-tokens`, `packages/ui`, `packages/eslint-config`, `packages/typescript-config` |

## Current release state

Checked on 14 December 2026 from public addresses.

| Item | State |
|---|---|
| Website | Live at `www.myhoodora.com` |
| API | Live and healthy, database connected, API version 1 |
| Android app | Listed on Google Play. Latest version 1.0.1, minimum supported 1.0.0 |
| iPhone app | Listed on the App Store (Nigeria). Latest version 1.0.1, minimum supported 1.0.0 |
| Christmas look | Armed in production: starts 15 December 00:00 and ends 27 December 00:00, Lagos time |

## Technology at a glance

| Layer | Technology |
|---|---|
| Repository | pnpm 9 workspace with Turborepo, Node 24, TypeScript |
| Web and admin | Next.js 16.4.6 (App Router), React 19, Tailwind CSS 4, React Hook Form with Zod |
| Mobile | Expo SDK 57, React Native 0.86.3, Expo Router, TanStack Query 5 |
| API | NestJS 10 on Express, class-validator, Swagger |
| Database | MongoDB through Mongoose 9.7. It must run as a replica set because the code uses transactions |
| Identity | Firebase Authentication |
| Files | Cloudinary |
| Email and push | Resend, Expo push service |
| Maps | MapLibre with OpenFreeMap tiles; address lookup by geocode.maps.co |

The repository has 1,637 tracked files and 226 test files (96 API, 65 web, 65 mobile). The shared packages have none.

## Business rules worth knowing

These are enforced by the API, so they hold for both apps.

**Membership**
- Members must be 18 or over. The date of birth is checked but not stored.
- Verification matches the point the app sends to a Hood's circle. The API trusts that point (see [authentication-security.md](./authentication-security.md)).
- Someone outside every Hood can ask to join a nearby one, and staff decide.
- A neighbour has one home Hood and can follow up to two more. Following gives read access, alerts, reactions and replies, but not posting.
- Posting and messaging need a confirmed email. Reading, reacting and reporting don't.

**Posting**
- Posts go to the author's own Hood, with an audience of Hood only, Nearby or Anyone.
- Polls have 2 to 4 options and last up to 7 days.
- One urgent alert per person every 6 hours.
- Only alerts notify the whole Hood. Ordinary posts notify nobody.

**Selling.** A neighbour can create 10 listings a day. There are no payments: buyers and sellers arrange everything in chat. After publishing, only a listing's status can be changed.

**Chat.** 20 new conversations a day, groups of up to 50, edits within 15 minutes.

**Safety**
- Reports become cases for staff or Hood Leads.
- Appeals are open for 30 days and go to a different reviewer.

**Leaving.** Members can deactivate and come back, or delete. Deletion runs 7 days after the request, if production has deletion switched on (**Requires verification**, see H-5 in [technical-debt.md](./technical-debt.md)).

## What makes the platform distinctive for planning

1. **Most of the engagement machinery already exists.** Invites, streaks, a permanent badge, festive looks, scheduled Hood posts, feedback prompts and promoted posts are all built and managed by staff.
2. **Web and mobile aren't equal.** Ads, feedback prompts, saved posts, post editing, followed Hoods and creating group chats are mobile-only. Admin and the business flows are web-only.
3. **It is a small system with one backend.** That keeps changes simple, and an API outage stops everything.
