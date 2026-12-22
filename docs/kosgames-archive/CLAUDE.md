# KOSGAMES — instructions for Claude Code

KOSGAMES is an online multiplayer 3D social gaming platform: a shared plaza with a
pub, SKENDER POLY (Monopoly-inspired, currency OJRO, loans from SAMI BABA), sports
and arcade games, card games, Kosovo/Albanian childhood games (BZZZ, PITPIDAK,
KILIKERA) and party games. It is built milestone by milestone.

## Start of every session

1. Read `docs/SPEC.md` (the full product spec) and `docs/PROGRESS.md` (what is done,
   deferred, and known issues). PROGRESS.md is the source of truth for status.
2. Run `git status`, `git branch -a` and `git log --oneline -20` to see where work
   stopped. Work may be on a `milestone-N` branch rather than `main`.
3. If this is a fresh machine: `cp .env.example .env`, `pnpm install`, start services,
   `pnpm db:migrate`, then `pnpm typecheck && pnpm lint && pnpm test`. Fix anything
   that breaks only because of the machine change and say what you changed.
4. Give a short status (milestone, done, in progress, failing, next step) before
   continuing.

## Milestones (from docs/SPEC.md §14)

1. Foundation — **done** (merged to `main`)
2. Multiplayer — rooms, room codes, player sync, chat, voice, reconnection
3. Social world — pub, character customization, interactions, emotes, music, friends
4. First games — SKENDER POLY, Blackjack, Billiards, Darts, Bowling, leaderboards
5. Childhood games — BZZZ, PITPIDAK, KILIKERA, Jenga, Ping-pong
6. Party games — Truth or Dare, Wordle, Trivia, Charades, Mafia, Hide and Seek, Prop Hunt
7. Advanced games — Mini Golf, Pinball, Go-karts, Stand-up Comedy, more card games
8. Polish and release

Only work on the current milestone unless asked. Do not start the next one on your own.

## Stack and layout

```
apps/client/    Vite + React 19 + React Router + Zustand; React Three Fiber, drei, Rapier
apps/server/    Fastify 5 (REST) + Colyseus 0.18 (WebSocket rooms) on one HTTP server
packages/shared zod schemas, API types, constants — used by client and server
packages/db     Drizzle ORM schema, generated SQL migrations, typed client, test tooling
e2e/            Playwright tests
docs/           SPEC.md, PROGRESS.md
```

- pnpm 12 workspaces, Node ≥ 22.22, TypeScript strict with `noUncheckedIndexedAccess`.
- Workspace packages export TS source via the `@kosgames/source` condition; dev,
  tests and typecheck need no prior build.
- PostgreSQL 16 + Mailpit locally via `docker compose up -d`, or `pnpm services:local`
  when Docker isn't installed.
- Planned for Milestone 2: Redis (Colyseus presence + rate limits) and LiveKit (voice).

## Commands

| Command                                | Purpose                                      |
| -------------------------------------- | -------------------------------------------- |
| `pnpm dev`                             | API on :3001 and client on :5173             |
| `pnpm build` / `pnpm typecheck`        | Build / type-check every package             |
| `pnpm lint` / `pnpm format`            | ESLint (type-aware) / Prettier               |
| `pnpm test`                            | All Vitest suites (starts its own Postgres)  |
| `pnpm test:e2e`                        | Playwright (needs services running+migrated) |
| `pnpm db:generate` / `pnpm db:migrate` | New Drizzle migration / apply migrations     |
| `pnpm db:seed`                         | Dev demo accounts (`demo` / `kosgames-demo`) |
| `pnpm services:local`                  | Postgres + Mailpit without Docker            |

## Non-negotiable rules (docs/SPEC.md §13)

- No fake features, no buttons that do nothing, no simulated multiplayer, no
  local-only leaderboards presented as global, no placeholder auth presented as done.
- The server is authoritative for OJRO, scores, game outcomes and inventory. Never
  accept these from the client. Validate client-reported movement on the server.
- Never store passwords in plain text; never log secrets, passwords or hashes.
- No real-money gambling. OJRO is virtual only.
- Use original or properly licensed assets; record licences next to the asset.
- Never mark an incomplete or untested feature as done.

## Conventions

- Every request body and realtime message is validated with zod schemas from
  `packages/shared`. The client reuses the same schemas for form validation.
- Schema changes go in `packages/db/src/schema.ts`, then `pnpm db:generate`.
  Never hand-edit generated migrations.
- Uniqueness and integrity rules live in the database, not only in code.
- API errors use one shape: `{ "error": { "code", "message", "fields?", "retryAfterSeconds?" } }`.
- Every user-facing string goes in both `apps/client/src/i18n/en.ts` and `sq.ts`.
- State-changing HTTP requests and WebSocket joins pass the Origin-based CSRF check.
- World zones are declared in `apps/client/src/world/zones/registry.ts`; minigames
  register as modules in `apps/client/src/world/minigames/`. Keep new games modular.
- Game rules (SKENDER POLY, card games, scoring) are pure TypeScript with thorough
  unit tests; the server is the only place they are applied.
- HUD elements must not cover the centre of the screen. Keep a reduced-motion
  option for any camera effect.

## How to work

- One branch per milestone (`milestone-N`), merged to `main` when the milestone is done.
- Post a short plan before a large piece of work, then build in small steps.
- After each step run `pnpm typecheck`, `pnpm lint` and `pnpm test`; fix failures
  before moving on. Make small, focused commits with clear messages.
- Integration and database tests run against real PostgreSQL, never mocks of it.
- Keep `docs/PROGRESS.md` current: done (with how it was verified), deferred, known
  issues, and anything the user must test by hand (e.g. in a headed browser).
- Update `README.md` when commands, services, ports or env vars change.
- Push before ending a session; the user switches between a PC and a laptop, and
  `.env` and local databases are not in git.
