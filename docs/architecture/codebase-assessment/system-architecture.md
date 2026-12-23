# System architecture

## The whole system

```mermaid
flowchart TB
  subgraph People
    R[Residents]
    S[Staff]
    V[Visitors]
  end
  subgraph Clients
    W["Web app and admin panel<br/>Next.js · apps/web"]
    M["Mobile app<br/>Expo · apps/mobile"]
  end
  subgraph Backend
    A["API<br/>NestJS · apps/api<br/>requests, live stream, background work"]
  end
  DB[("MongoDB<br/>data, job queue, live-update fallback")]
  RD[("Redis<br/>optional, live updates only")]
  FB[Firebase Authentication]
  CL[Cloudinary files]
  RS[Resend email]
  EX["Expo push<br/>then Google FCM and Apple APNs"]
  GEO[geocode.maps.co]
  MAP[OpenFreeMap tiles]
  SEN[Sentry]
  GA[Firebase Analytics]

  V --> W
  R --> W
  R --> M
  S --> W
  W -->|REST and event stream| A
  M -->|REST and event stream| A
  M -->|address lookup only| W
  W --> FB
  M --> FB
  A -->|verify tokens| FB
  A --> DB
  A -.-> RD
  A --> CL
  A --> RS
  RS -->|signed delivery events| A
  A --> EX
  EX --> M
  W --> GEO
  W --> MAP
  M --> MAP
  M --> SEN
  M -->|production, with consent| GA
```

**In plain terms.** Both apps talk to one API, which is the only thing that touches the database. Firebase confirms who someone is, and the API decides what they may do. Photos and videos live on Cloudinary. Email goes through Resend, and phone notifications go through Expo.

## Shared and separate

| Concern | Shared | Separate |
|---|---|---|
| Identity | One Firebase project and one `users` record | The web also holds a session cookie to protect pages. The mobile app keeps its Firebase session in secure storage |
| Business rules | All in the API | None, though both apps repeat limits for quick feedback |
| Types | `packages/api-contract`, used by web and mobile | The API keeps its own copies (M-9 in [technical-debt.md](./technical-debt.md)) |
| Design | `packages/design-tokens` | Components: `packages/ui` on the web, `apps/mobile/src/shared/ui` on mobile |
| Address lookup | The web server's `/api/geocode` routes serve both apps | Nothing |
| Live updates | One event stream, `/realtime/stream` | The web keeps it open while the page is. Mobile closes it in the background |
| Notifications | One service writes the in-app list, email and push | Push exists only on mobile |

## How a request is handled

```mermaid
sequenceDiagram
  participant C as Web or mobile
  participant F as Firebase
  participant A as API guards
  participant S as Service
  participant D as MongoDB
  C->>F: Sign in or refresh token
  F-->>C: ID token (about 1 hour)
  C->>A: Request with Bearer token
  A->>A: 1. Flood limit per address
  A->>F: 2. Verify token (revocation cached 30 s)
  A->>A: 3. Rate limit per person
  A->>D: 4. Load account, Hood and role
  A->>A: 5. Check capability
  A->>S: Validated input plus viewer
  S->>D: Read or write, scoped to the viewer's Hood
  S-->>C: JSON
  S-)C: Live event "something changed" (ids only)
```

The guards are registered in `apps/api/src/app.module.ts`. The person's Hood always comes from the server and never from the request, so changing a request can't open another Hood.

## Key flows

### Creating a post

```mermaid
flowchart LR
  A[Composer] --> B[Upload photos: POST /media] --> C[Kindness check: POST /moderation/check]
  C --> D[POST /posts] --> E{Allowed and clean?}
  E -- no --> F[Clear error message]
  E -- yes --> G[(posts)]
  G --> H[Live event to the Hood]
  G --> I{Is it an alert?}
  I -- yes --> J[Background job alert.fanout] --> K[In-app and push to the Hood and followers]
  I -- no --> L[No notification]
```

Each create request can carry a `clientId`, so a retry after a dropped connection returns the first post and doesn't create a second.

### Media

1. The app sends the file to the API. Clients never receive storage credentials.
2. The API reads the file's first bytes to find its real type, then checks size and the daily allowance (200 files, 1 GB).
3. Cloudinary stores it, and a row in `media_assets` records the owner and purpose.
4. Content refers to it by URL. An hourly sweep finds files nothing refers to, and deletes them only when `DATA_DELETION_MODE=live`.

Limits: images 10 MB, video 100 MB and 60 seconds, documents 10 MB. Direct browser-to-storage upload is built but switched off by default.

### Notifications

A service calls `NotificationsService.notify()`, which writes the in-app row, sends an email when the category calls for it, emits a live event, and sends a push if the person's preferences allow it. Details are in [notifications-integrations.md](./notifications-integrations.md).

### Errors

`AllExceptionsFilter` returns `{ statusCode, message }` and hides internal details. Clients sort failures into sign-in, permission, offline and server problems. A failure to reach Google returns 503 and not 401, so an outage at Google doesn't sign everyone out. The mobile app also detects when a hosting provider's web page arrives in place of the API's answer.

## Shared services inside the API

Providers sit behind small interfaces ("ports"), so one can be replaced without touching business code.

| Port | Implementations | Location |
|---|---|---|
| Email | Resend, log only | `apps/api/src/communications/providers` |
| Push | Expo, log only | `apps/api/src/push` |
| File storage | Cloudinary | `apps/api/src/storage/providers` |
| Live updates | Redis, MongoDB change streams, in memory | `apps/api/src/realtime` |
| SMS | **None.** Interface only | `apps/api/src/communications/providers` |

## Background work

There is no separate worker. Timers run inside the API process, and durable work uses the `jobs` collection as a queue. The timers are listed in [backend-api.md](./backend-api.md#scheduled-and-background-work).

## Single points of failure and bottlenecks

| Component | If it fails | Today's protection | Remaining risk |
|---|---|---|---|
| **API** (documented as one instance on Render) | Web, mobile, admin, push and scheduled posts all stop | Health check, external uptime monitor, jobs survive a restart | **High.** No second instance; live streams and timers share its resources |
| **MongoDB** | Everything stops | Replica set required | Backups can't be confirmed from the repository. **Requires verification** |
| **Firebase Authentication** | New sign-ins stop | Known sessions trusted for up to 5 minutes | Accepted platform dependency |
| **Web server** | Website and admin stop. **Address lookup in the mobile app also stops** | Stateless | Mobile onboarding depends on the website |
| **geocode.maps.co** | Address search fails | Device location or placing the pin by hand | A free-tier service in the middle of sign-up |
| **Expo push** | Pushes are lost | The in-app row is still written | No retry and no delivery record |
| **Cloudinary** | Uploads and images fail | One retry, then a clear error | Accepted |

### Running more than one API instance

Safe today: live updates (through Redis or MongoDB), the job queue, idempotent posts and deduplicated notifications. Not shared: rate-limit counters and short-lived caches, so limits loosen in proportion to the number of instances. Timers would run on every instance. Deduplication protects most of them, but the engagement refresh would repeat its work. Review these before scaling out (M-3).
