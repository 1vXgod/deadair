# DEAD AIR

_When everything fails, communication is survival._

A first-person co-op survival game for the browser. A crew of 3 to 8 (20 at most) is trapped in a
failing underground facility: restore power, connect the relays, bring the pumps to the right pressure,
unlock the evacuation lift and get everyone out before the water or the clock wins. What one player needs
to know is always somewhere else in the building, and the only way to talk during a round is a
walkie-talkie with a small battery.

React, React Three Fiber and Rapier in the browser; Fastify and Colyseus on the server; PostgreSQL;
LiveKit for voice. See [docs/PLAN.md](docs/PLAN.md) for what comes next and
[DEVELOPMENT.md](DEVELOPMENT.md) for the design, progress and open tasks.

**Keys:** WASD to move, Shift to sprint, Space to jump, E to use, G to drop, F for the flashlight. Hold E for
the valve wheel and the pump switch. The number keys choose what to ask the injured worker. Esc leaves the
computer, the relay board and the code lock. On a ladder, W climbs up and S down while you face it; from
above, just walk over the edge. Hold R to talk on the radio during a round, and V in the lobby and on the
results screen. Enter opens the chat in the lobby.

**Alone:** a round needs 3 players. **Practice** in the lobby also works alone: no clock, no flood, and a
stand-in at the second control. A development server has test players as well: add them in the lobby and
give them orders with B during the round. They walk, open doors and hold a control, but solve nothing.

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

## Play online with friends

One command opens the game to friends from your own computer, without a rented server:

```sh
pnpm playtest:start       # shows the public link and the invite code
pnpm playtest:stop        # ends it; the link stops working, the accounts stay
```

It runs a finished build of one commit in `.local/playtest`, with its own ports, database and accounts.
Changes to the code don't reach it until `pnpm playtest:build` makes a new build and it is started again.

Once, before the first time:

1. Save [cloudflared](https://github.com/cloudflare/cloudflared/releases) in `.local/bin/`.
2. Create a project at [LiveKit Cloud](https://cloud.livekit.io) and write its URL, API key and secret into
   `.env.playtest`. The first start creates that file, together with an invite code. Git ignores it.
   `pnpm playtest:start --no-voice` works without the keys, but then nobody hears anybody.

Good to know:

- Friends sign up with the invite code, a username and a password. No email address is asked for, so a
  forgotten password can't be reset. The accounts for development don't exist there.
- The link is new at every start. The computer has to stay on and awake.
- The link leads to the game and to nothing else: the database, the files of the project and the `/dev` pages
  can't be reached. Everything listens on this computer only.
- The logs are in `.local/playtest/logs`. The one that ends in `server` holds the seed of every round.
- Cloudflare's free addresses come without any guarantee. LiveKit's free plan has a limit of minutes per
  month, counted for every player in voice.

## Test

```sh
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test                 # unit and integration tests
pnpm test:e2e             # real browsers playing complete rounds
```

The browser tests need the local services. `E2E_GPU=1 E2E_CHANNEL=chrome` runs them in Chrome on the
graphics card, which is much faster than the software rendering used by default. They start their own
server and client on ports 3102 and 5274 with a separate database, `deadair_e2e`, which is wiped at
the start of every run. Your accounts and a running game are not touched. There, one player can start a
round, because most tests need only one or two; `E2E_MIN_PLAYERS=3` tests with the real minimum.

## Deploy

`pnpm install && pnpm build` creates static files in `apps/client/dist` and the server in
`apps/server/dist`. Run `pnpm db:migrate` before each new version, then start the server with
`pnpm --filter @deadair/server start`.

You need:

- **One HTTPS domain** with a reverse proxy. Serve `apps/client/dist` (unknown paths return
  `index.html`), and forward `/api/*` to the server **without** the `/api` prefix, WebSockets
  included. Microphone access and the login cookie both require HTTPS.
- **PostgreSQL 16** with backups.
- **Redis**. The server does not start in production without it, unless `SINGLE_PROCESS=true` promises that
  there is only one server process.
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
| `INVITE_CODE`                                                         | Optional: only who knows it can sign up, and no email is needed        |

Leave `RATE_LIMIT_MULTIPLIER`, `MIN_PLAYERS` and `ROUND_SEED` unset, and never run `db:seed` on a production
database.

A restart ends the rounds in progress. Accounts, sessions and settings are in the database.
