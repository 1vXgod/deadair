# DEAD AIR

_When everything fails, communication is survival._

A first-person co-op survival game for the browser. A crew of up to 8 (20 at most) is trapped in a
failing underground facility: restore power, restart the pumps, unlock the evacuation lift and get
everyone out before the water or the clock wins. During a round the only way to
talk is a walkie-talkie with a small battery.

React, React Three Fiber and Rapier in the browser; Fastify and Colyseus on the server; PostgreSQL;
LiveKit for voice. See [docs/PLAN.md](docs/PLAN.md) for what comes next and
[DEVELOPMENT.md](DEVELOPMENT.md) for the design, progress and open tasks.

**Keys:** WASD to move, Shift to sprint, Space to jump, E to use, G to drop, F for the flashlight. On a
ladder, W climbs up and S down while you face it; from above, just walk over the edge. Hold R
to talk on the radio during a round, and V in the lobby and on the results screen. Enter opens the chat
in the lobby.

## Run it locally

Needs Node 22.22 or newer and pnpm 12.

```sh
pnpm install
cp .env.example .env      # remove the REDIS_URL line if you don't run Redis
pnpm services:local       # PostgreSQL, Mailpit and LiveKit; or: docker compose up -d
pnpm db:migrate
pnpm db:seed              # optional: accounts Demo and Mira, password deadair-demo
pnpm dev
```

Open http://localhost:5273. `services:local` keeps its data in `.local/` and starts Mailpit and
LiveKit only if their programs are in `.local/bin/`.

**Email in development** never leaves your machine. Messages land in Mailpit
(http://localhost:8125), and the server console prints every verification and password-reset link.

## Test

```sh
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test                 # unit and integration tests
pnpm test:e2e             # real browsers playing complete rounds
```

The browser tests need the local services. `E2E_GPU=1 E2E_CHANNEL=chrome` runs them in Chrome on the
graphics card, which is much faster than the software rendering used by default. They start their own
server and client on ports 3102 and 5274 with a separate database, `deadair_e2e`, which is wiped at
the start of every run. Your accounts and a running game are not touched.

## Deploy

`pnpm install && pnpm build` creates static files in `apps/client/dist` and the server in
`apps/server/dist`. Run `pnpm db:migrate` before each new version, then start the server with
`pnpm --filter @deadair/server start`.

You need:

- **One HTTPS domain** with a reverse proxy. Serve `apps/client/dist` (unknown paths return
  `index.html`), and forward `/api/*` to the server **without** the `/api` prefix, WebSockets
  included. Microphone access and the login cookie both require HTTPS.
- **PostgreSQL 16** with backups.
- **Redis**. The server does not start in production without it.
- **Email**: a [Resend](https://resend.com) key or any SMTP server, and a sending domain you have
  verified with them. Players must verify their email before they can play.
- **LiveKit** for voice: LiveKit Cloud or your own server. Without it the game runs without voice.

Environment variables (all are described in `.env.example`):

| Variable                                                              | Production value                                                       |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `NODE_ENV`                                                            | `production`                                                           |
| `HOST`, `PORT`                                                        | Where the proxy reaches the server, for example `127.0.0.1` and `3101` |
| `APP_URL`                                                             | `https://your-domain`; used for the links in emails                    |
| `ALLOWED_ORIGINS`                                                     | `https://your-domain`                                                  |
| `TRUST_PROXY`                                                         | Your proxy's IP address, so that rate limits see the real client       |
| `DATABASE_URL`                                                        | PostgreSQL connection string with its own strong password              |
| `REDIS_URL`                                                           | Redis connection string                                                |
| `MAIL_TRANSPORT`                                                      | `resend`, or `smtp`                                                    |
| `MAIL_FROM`                                                           | `"DEAD AIR <no-reply@your-domain>"`                                    |
| `RESEND_API_KEY`                                                      | For Resend                                                             |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` | For SMTP                                                               |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`                | `wss://…` and its key pair; all three or none                          |

Leave `RATE_LIMIT_MULTIPLIER` unset, and never run `db:seed` on a production database.

A restart ends the rounds in progress. Accounts, sessions and settings are in the database.
