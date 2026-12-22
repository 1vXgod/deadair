# KOSGAMES

An online multiplayer 3D social gaming platform: a plaza with a pub, Skender Poly,
bowling, billiards, an arcade and a childhood-games playground, with OJRO as the
in-game currency.

This repository is at **Milestone 2 (Multiplayer)**: accounts, profiles, settings,
a 3D plaza, and online rooms with room codes, synced movement, text chat,
proximity voice and reconnection. See [docs/PROGRESS.md](docs/PROGRESS.md) for what
is done, what is deferred and the known issues.

## Quick start

Requirements: Node.js ≥ 22.22, pnpm 12 (`npm i -g pnpm@12` or `corepack enable`),
and Docker for PostgreSQL, Mailpit, Redis and LiveKit (or the hosted alternatives
below).

```sh
cp .env.example .env
pnpm install
docker compose up -d   # PostgreSQL 16 :5432, Mailpit :1025/:8025, Redis :6379, LiveKit :7880
pnpm db:migrate
pnpm db:seed           # optional: demo accounts, see below
pnpm dev               # API on http://127.0.0.1:3001, client on http://localhost:5173
```

Open http://localhost:5173 and create an account. The verification email goes to
Mailpit: open http://localhost:8025 and click the link.

**Without Docker:** `pnpm services:local` starts the same services from local
binaries: an embedded PostgreSQL 16 (data in `.local/postgres`) and Mailpit, if
`.local/bin/mailpit(.exe)` exists. Download Mailpit from
https://github.com/axllent/mailpit/releases and put the binary there. Leave it
running in its own terminal.

### Windows on ARM64 (Neon instead of local PostgreSQL)

embedded-postgres has no Windows ARM64 binaries, so `pnpm services:local` and the
automatic test database do not work there. Docker is optional. Use a hosted
PostgreSQL 16 database such as [Neon](https://neon.tech) (the free tier is enough)
and keep the ARM64 build of Node:

1. Create a Neon project with PostgreSQL 16. Create a second branch (e.g. `test`)
   so tests never touch your development data.
2. For each branch, copy the **direct** connection string from the Neon console
   (turn off "Connection pooling", so the host has no `-pooler` suffix). Tests run
   `CREATE DATABASE` and `DROP DATABASE … WITH (FORCE)`, and these need a direct
   connection. Use the project's owner role: on Neon it has `CREATEDB`.
3. Put both in `.env`:

   ```sh
   DATABASE_URL=postgresql://<role>:<password>@<endpoint>.<region>.aws.neon.tech/kosgames?sslmode=verify-full
   TEST_DATABASE_URL=postgresql://<role>:<password>@<test-endpoint>.<region>.aws.neon.tech/neondb?sslmode=verify-full
   ```

   `DATABASE_URL` points at the database the app uses (create `kosgames` in the
   console, or use `neondb`). `TEST_DATABASE_URL` is only an admin connection: each
   test file creates and drops its own `kosgames_test_*` database on that branch.
   Write the values as plain URLs (optionally in double quotes), without the
   angle brackets. `sslmode=verify-full` is what `pg` already does for `require`;
   spelling it out silences pg's SSL-mode warning.

4. Run `pnpm db:migrate`, then `pnpm test`. The test helper reads
   `TEST_DATABASE_URL` from `.env` (or the environment), and when it is set,
   embedded-postgres is never loaded. Tests are slower than against a local
   server because every query makes a network round trip.

For email, Mailpit publishes `mailpit-windows-arm64.zip`: put `mailpit.exe` in
`.local/bin/` and run it with `.local/bin/mailpit.exe --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025`.
(`pnpm services:local` exits on this platform, because it starts embedded PostgreSQL
first.) Then `pnpm test:e2e` works as on any other machine.

### Redis and LiveKit (multiplayer)

| Service | Local (Docker)                                                                                                               | Hosted alternative                                                                                                                                                                                                                                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redis   | `redis` service, `REDIS_URL=redis://127.0.0.1:6379`                                                                          | [Upstash](https://upstash.com): create a Redis database (free tier), copy the `rediss://default:<password>@<host>:6379` URL into `REDIS_URL`. One database is enough: tests reuse it under their own key prefix (see below).                             |
| LiveKit | `livekit` service in dev mode: `LIVEKIT_URL=ws://127.0.0.1:7880`, key `devkey`, secret `secret` (ports 7880, 7881, 7882/udp) | [LiveKit Cloud](https://cloud.livekit.io): create a project, then under Settings → Keys create an API key. Set `LIVEKIT_URL=wss://<project>.livekit.cloud`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. Or run the `livekit-server` binary with `--dev`. |

Both are optional in development. Without `REDIS_URL`, one server process uses
in-memory presence and rate-limit stores, which is fine for a single dev server.
Without LiveKit, rooms work and the voice panel says voice is unavailable. In
production `REDIS_URL` is required. There is no Windows ARM64 Redis binary, so on
that laptop use Upstash.

**One Redis for dev and tests.** All keys are namespaced: the dev server uses
`REDIS_KEY_PREFIX` (default `kos:`), including Colyseus's own keys. Each server test
file uses `kos-test:<test-database-name>:` and each load-test run uses
`kos-load:<timestamp>:`. Both delete every key under their prefix when they finish,
so tests never read or write dev data. Tests use `TEST_REDIS_URL` if set, otherwise
`REDIS_URL`. With neither set, they use in-memory presence. Pub/sub channel names
are per process, room or request ID, so they don't collide either.

### Two players on one machine

1. `pnpm dev`, then open http://localhost:5173 in two different browser profiles
   (for example a normal and a private window). Each needs its own verified account:
   register both and click the links in Mailpit, or log in as the demo accounts
   `demo` and `mira`.
2. Player 1: **Play → Create a room**. Copy the code (or the invite link) from the
   top-left of the screen.
3. Player 2: **Play → Join by code** (or open the invite link).
4. Click the scene to play. Enter opens chat, Tab opens the player list (host
   controls, per-player volume, block), V is push-to-talk once you have clicked
   **Join voice**.

In development, `?netsim=150,0.05` on the `/play` URL adds 150 ms of latency and 5%
loss to the network traffic, for testing interpolation and corrections.

**Demo accounts** (development only; the seed refuses to run in production):
`demo` / `kosgames-demo` and `mira` / `kosgames-demo`. Both are already verified.

## Scripts

| Command               | What it does                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm dev`            | Starts the API (tsx watch) and the Vite client together                                      |
| `pnpm build`          | Builds every package (type-checks, then emits to `dist/`)                                    |
| `pnpm test`           | Runs all Vitest suites: shared schemas, DB migrations, server integration, client components |
| `pnpm test:e2e`       | Runs the Playwright browser tests (needs PostgreSQL and Mailpit running and migrated)        |
| `pnpm loadtest`       | 20 then 40 movement bots against an in-process server; prints tick time, CPU, memory, kbit/s |
| `pnpm typecheck`      | Runs `tsc --noEmit` on every package                                                         |
| `pnpm lint`           | Runs ESLint (type-aware) on the whole repo                                                   |
| `pnpm format`         | Formats the repo with Prettier                                                               |
| `pnpm db:generate`    | Generates a new Drizzle migration from `packages/db/src/schema.ts`                           |
| `pnpm db:migrate`     | Applies the migrations to `DATABASE_URL`                                                     |
| `pnpm db:seed`        | Creates the demo accounts (idempotent)                                                       |
| `pnpm services:local` | Starts PostgreSQL and Mailpit without Docker                                                 |

`pnpm test` needs no running services. Database tests use `TEST_DATABASE_URL` if
it is set; otherwise they start a throwaway embedded PostgreSQL 16. Each test context
gets its own freshly created and migrated database.

For the first E2E run, install the browser with `pnpm exec playwright install chromium`.
Playwright starts the API and the client itself unless they are already running.
On Windows ARM64, Playwright's Chromium is an emulated x64 build and is too slow for
two 3D pages at once. Run the E2E tests in the native Edge instead:
`E2E_CHANNEL=msedge pnpm test:e2e`. The voice smoke test checks a real voice
connection when `LIVEKIT_URL` is set in the environment of the test run. Otherwise
it checks that voice reports itself unavailable and the room keeps working.

`pnpm loadtest` needs `TEST_DATABASE_URL` and creates and drops its own database.
`LOADTEST_SECONDS` (default 120) sets the length of each phase. It uses Redis presence when `TEST_REDIS_URL` or
`REDIS_URL` is set.

## Environment variables

Server and database scripts read `.env` at the repo root; see
[.env.example](.env.example) for the full list.

| Variable             | Default / example                                      | Purpose                                                                    |
| -------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------- |
| `NODE_ENV`           | `development`                                          | `production` turns on secure cookies and stricter defaults                 |
| `HOST`, `PORT`       | `127.0.0.1`, `3001`                                    | API listen address                                                         |
| `APP_URL`            | `http://localhost:5173`                                | Client URL used in email links                                             |
| `ALLOWED_ORIGINS`    | `http://localhost:5173`                                | Comma-separated origins allowed for state-changing requests and WebSockets |
| `COOKIE_SECURE`      | `true` in production                                   | Sets `Secure` and the `__Host-` cookie prefix                              |
| `TRUST_PROXY`        | `false`                                                | `true` or a list of proxy IPs, so rate limits see real client IPs          |
| `LOG_LEVEL`          | `info`                                                 | Pino log level                                                             |
| `DATABASE_URL`       | `postgres://kosgames:kosgames@localhost:5432/kosgames` | PostgreSQL connection                                                      |
| `TEST_DATABASE_URL`  | unset                                                  | Optional server URL (with CREATEDB) for integration tests                  |
| `REDIS_URL`          | `redis://127.0.0.1:6379`                               | Colyseus presence/driver and rate limits; required in production           |
| `REDIS_KEY_PREFIX`   | `kos:`                                                 | Prefix for every Redis key                                                 |
| `TEST_REDIS_URL`     | unset                                                  | Optional separate Redis for tests (else `REDIS_URL`, under a test prefix)  |
| `LIVEKIT_URL`        | `ws://127.0.0.1:7880`                                  | LiveKit server for voice; leave the three LiveKit vars empty for no voice  |
| `LIVEKIT_API_KEY`    | `devkey`                                               | LiveKit API key                                                            |
| `LIVEKIT_API_SECRET` | `secret`                                               | LiveKit API secret (never sent to clients or logged)                       |
| `MAIL_TRANSPORT`     | `smtp`                                                 | `smtp` (Mailpit or any SMTP server) or `resend`                            |
| `MAIL_FROM`          | `KOSGAMES <no-reply@kosgames.local>`                   | Sender address                                                             |
| `SMTP_HOST` …        | `127.0.0.1:1025`                                       | SMTP settings (`SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`)   |
| `RESEND_API_KEY`     | unset                                                  | Required when `MAIL_TRANSPORT=resend`                                      |
| `MAILPIT_URL`        | `http://localhost:8025`                                | Used by the E2E test to read emails                                        |
| `E2E_CHANNEL`        | unset                                                  | Browser channel for the E2E tests, e.g. `msedge`                           |
| `LOADTEST_SECONDS`   | `120`                                                  | Length of each load-test phase                                             |

The client has optional settings in [apps/client/.env.example](apps/client/.env.example):
`VITE_API_URL` (default `/api`) and `API_PROXY_TARGET` for the dev proxy.

## Architecture

```
apps/
  client/    Vite + React 19 + React Router + Zustand; React Three Fiber, drei, Rapier
  server/    Fastify 5 (REST) + Colyseus 0.18 (WebSocket rooms) on one HTTP server
packages/
  shared/    zod schemas, API types and constants shared by client and server (zod only)
  db/        Drizzle ORM schema, generated SQL migrations, typed client, test tooling
e2e/         Playwright tests
```

- **TypeScript everywhere** (strict, `noUncheckedIndexedAccess`). Workspace packages
  export their TypeScript source through a custom `@kosgames/source` condition, so
  dev, tests and type-checking need no prior build. `dist/` is used in production.
- **Validation:** every request body goes through the shared zod schemas. The
  client uses the same schemas for live form validation, so messages always match.
- **Database:** PostgreSQL 16 through Drizzle. Migrations are generated by
  drizzle-kit and never edited by hand. Uniqueness lives in the database:
  `users.email` is stored lowercased with a unique index, and usernames are unique
  on `lower(username)`. Duplicate accounts are impossible even under concurrent
  registration; the losing transaction gets a 409.
- **Sessions:** a random 256-bit token sits in an httpOnly cookie
  (`SameSite=Lax`, `Secure` + `__Host-` prefix in production). Only its SHA-256
  hash is stored. Sessions last 30 days, rolling, and are refreshed at most every
  5 minutes. Logout deletes the row. A password reset deletes every other session
  of the user.
- **Passwords:** argon2id (64 MiB, t=3, p=4), rehashed on login when the
  parameters change. Unknown users still get a dummy verification, so timing
  doesn't reveal which accounts exist. Passwords and hashes are never logged or
  returned.
- **CSRF:** state-changing requests (anything but GET/HEAD/OPTIONS) must carry an
  `Origin` (or, failing that, a `Referer`) in `ALLOWED_ORIGINS`; otherwise they get
  403 `CSRF_REJECTED`. Bodies must be `application/json` (no form posts), and the
  cookie is `SameSite=Lax`. WebSocket upgrades are checked the same way.
- **Rate limits** (per IP): login 10/15 min, register 10/h, forgot-password 5/h,
  resend-verification 3/15 min, room joins 30/5 min. 429 responses include
  `retryAfterSeconds`. With `REDIS_URL` the counters live in Redis, so they hold
  across server processes.
- **Email:** a `Mailer` interface with SMTP (nodemailer) and Resend
  implementations, chosen by `MAIL_TRANSPORT`. Tests use an in-memory mailer that
  captures messages. Emails are sent in the background, so response times don't
  reveal whether an account exists.
- **Email verification policy:** unverified users can log in, edit their profile
  and settings, and walk the single-player plaza (with a reminder banner). Joining
  the multiplayer world room requires a verified email; the server enforces this
  in Colyseus `onAuth`. Completing a password reset also verifies the email, since
  it proves control of the inbox.
- **Rooms:** a row per room in `rooms`, with a 5-character code from an
  unambiguous alphabet (no 0/O, 1/I/L). The code is unique among open rooms (a
  partial unique index), the capacity is 2–20, and there is an optional argon2
  password. Joining always goes through `POST /rooms/:code/join`. That checks
  verification, bans (a kick bans for 10 minutes), the password and the capacity,
  then reserves a seat through Colyseus's matchmaker, which enforces the capacity
  atomically even under concurrent joins. A room's live instance is disposed 5
  minutes after it empties and is recreated from the database when someone joins
  by code. A room with no activity for 24 hours is closed by an hourly job.
- **Realtime:** Colyseus 0.18 shares the Fastify HTTP server, with Redis presence
  and driver when `REDIS_URL` is set. State is `@colyseus/schema` with quantized
  fields: positions as int16 centimetres, yaw as uint16, movement state as uint8.
  Clients send their pose at 20 Hz, and only when it changed. The server checks
  every move against a distance budget (sprint speed + 25%), the jump height and the
  world bounds. It replies to impossible moves with a correction to the last valid
  position and logs repeat offenders. Other players are drawn 100 ms in the past,
  interpolated between snapshots. The host can kick, mute (chat and voice), transfer
  the host role and edit settings. If the host leaves, the longest-present player
  becomes host. A dropped player keeps their seat, position and host role for 60
  seconds. The SDK reconnects automatically, and a page reload restores the seat
  from a token in `sessionStorage`.
- **Chat:** 300 characters at most, trimmed, 5 messages per 5 seconds, rendered
  as text (never HTML). The server keeps the last 50 messages in memory and sends
  them on join and reconnect. Blocks are filtered on the server, both ways.
- **Voice:** `POST /rooms/:code/voice-token` issues a 10-minute LiveKit token for
  members only (microphone only, no publishing when muted by the host). A host mute
  also revokes publishing through LiveKit's server API. The client asks for the
  microphone only when the player clicks **Join voice**. Push-to-talk on V is the
  default; open mic is a setting. Each speaker plays through a Web Audio panner
  placed at their interpolated position: full volume within 3 m, silent beyond
  25 m. Per-player volume, local mute and blocking apply on top.
- **OJRO:** `profiles.ojro_balance` (bigint, never negative, default
  `OJRO_STARTING_BALANCE`). No endpoint accepts it as input; it changes only
  server-side, in later milestones.
- **Client:** route guards redirect anonymous users to `/login?next=…`. The 3D
  world is a lazily loaded chunk (`/play`), so the menus never download three.js.
  The UI ships in English and Albanian (`sq`).
- **3D plaza:** a kinematic capsule driven by Rapier's character controller
  (slopes, steps, snap-to-ground), a third-person camera that ray-casts against
  the scenery to avoid clipping, and pointer lock. Esc opens the pause menu.
  Graphics quality toggles shadows and pixel ratio. Zones are declared in
  `apps/client/src/world/zones/registry.ts`, and minigames will register in
  `apps/client/src/world/minigames/`.

## API

| Method & path                                | Auth     | Notes                                                              |
| -------------------------------------------- | -------- | ------------------------------------------------------------------ |
| `POST /auth/register`                        | –        | 201 + session cookie; sends a verification email                   |
| `POST /auth/login`                           | –        | Email or username + password                                       |
| `POST /auth/logout`                          | –        | 204; deletes the session                                           |
| `GET /auth/me`                               | yes      | Current user                                                       |
| `POST /auth/verify-email`                    | –        | `{ token }`; single use, 24 h                                      |
| `POST /auth/resend-verification`             | yes      | 202; replaces the previous link                                    |
| `POST /auth/forgot-password`                 | –        | 202 whether or not the email exists                                |
| `POST /auth/reset-password`                  | –        | `{ token, password }`; single use, 1 h; signs out other sessions   |
| `GET/PATCH /profiles/me`                     | yes      | Display name, bio (and read-only balance)                          |
| `GET /profiles/:username`                    | –        | Public fields only                                                 |
| `GET/PATCH /settings`                        | yes      | Graphics, sensitivity, reduced motion, language, volumes, open mic |
| `GET /rooms`                                 | verified | Public open rooms with live player counts                          |
| `POST /rooms`                                | verified | Create; `{ name, visibility, capacity, password? }`                |
| `GET /rooms/:code`                           | verified | Room summary                                                       |
| `PATCH /rooms/:code`                         | host     | Edit name, visibility, capacity, password                          |
| `POST /rooms/:code/join`                     | verified | `{ password? }` → seat reservation for the WebSocket               |
| `POST /rooms/quick-play`                     | verified | Seat in a public room with space, or a new room                    |
| `POST /rooms/:code/voice-token`              | member   | LiveKit URL + token; 503 `VOICE_UNAVAILABLE` without LiveKit       |
| `GET/POST /blocks`, `DELETE /blocks/:userId` | yes      | Block list                                                         |
| `GET /health`                                | –        | Liveness                                                           |

Errors share one shape: `{ "error": { "code", "message", "fields?", "retryAfterSeconds?" } }`.
