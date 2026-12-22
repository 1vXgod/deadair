# Progress

## Milestone 1: Foundation

Status as of 2026-12-10. "Done" means implemented **and** covered by the tests or
checks listed.

### Done

| Area                | What                                                                                                                                                                                                                                                                                                                                                         | Verified by                                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo            | pnpm workspaces, strict TS, ESLint (type-aware), Prettier, Vitest projects                                                                                                                                                                                                                                                                                   | `pnpm typecheck`, `pnpm lint`, `pnpm build`                                                                                                                           |
| Shared              | zod schemas for every request body, API response types, constants                                                                                                                                                                                                                                                                                            | 83 unit tests (`packages/shared`)                                                                                                                                     |
| Database            | users, sessions, email verification and password reset tokens, profiles, user_settings; Drizzle migration; dev seed                                                                                                                                                                                                                                          | Migration test against real PostgreSQL 16 (5 tests); seed run twice (idempotent)                                                                                      |
| Auth API            | register, login, logout, me, verify-email, resend-verification, forgot-password, reset-password                                                                                                                                                                                                                                                              | Server integration tests against real PostgreSQL                                                                                                                      |
| Auth security       | argon2id; hashed session tokens; 30-day rolling cookie; Origin-check CSRF; JSON-only bodies; rate limits; DB-level uniqueness incl. concurrent registration; forgot-password does not reveal accounts; reset invalidates other sessions                                                                                                                      | Integration tests: duplicates (sequential and concurrent), session expiry, token valid/expired/reused, single-use reset, other sessions revoked, 429s, CSRF 403s, 415 |
| Profiles & settings | GET/PATCH `/profiles/me`, GET `/profiles/:username` (public fields), GET/PATCH `/settings`; OJRO not client-writable                                                                                                                                                                                                                                         | Integration tests incl. rejected `ojroBalance` writes                                                                                                                 |
| Realtime            | Colyseus `world` room on the Fastify server; `onAuth` reads the session cookie; rejects anonymous (401), unverified (403) and foreign-origin (403) joins                                                                                                                                                                                                     | 5 integration tests with the Colyseus SDK                                                                                                                             |
| Email               | Mailer interface; SMTP (Mailpit) and Resend implementations; in-memory mailer for tests                                                                                                                                                                                                                                                                      | Integration tests capture emails; SMTP to Mailpit checked by the E2E test                                                                                             |
| Client screens      | Login, Register (live validation), Verify email, Forgot / Reset password, Main menu (username + server balance), Profile, Settings, 404; protected routes; loading/error/retry states; en + sq                                                                                                                                                               | 17 component tests for the four auth forms; E2E covers register, verify, login, main menu                                                                             |
| 3D plaza            | Ground, sky, shadows, fountain, lamps, trees, six landmark placeholders with signs; capsule character (WASD, Shift, Space) with Rapier character controller; third-person camera with collision and wheel zoom; pointer lock; pause menu; graphics quality and mouse sensitivity from saved settings; reduced motion disables camera sway; respawn if fallen | E2E: canvas renders and reports its first frame. A one-off headless run (not committed) walked the character into the fountain and showed it stopped by the collider  |

Test totals at the end of the milestone: **156 Vitest tests** (shared 83, db 5,
server 51, client 17) and **1 Playwright test**, all passing.

### Deferred (by design: Milestone 2 or later)

- Live multiplayer: the client does not join the Colyseus room yet, and the room
  has no state schema or player sync.
- Rooms, chat, voice, friends.
- Zone interiors and minigames (pub darts, poker, bowling, billiards, arcade,
  childhood games). The signs say "Opening soon", nothing links to a minigame, and
  `MINIGAMES` is empty.
- Any OJRO earning or spending. The balance is read-only and server-owned.
- Audio. Volume settings are stored and validated by the API but hidden in the UI
  until there is sound, so no control does nothing.
- Avatar customization (`avatar_config` exists as JSON, unused).
- Account deletion, email change, password change while signed in.

### Known issues and assumptions

- **docs/SPEC.md was not in the repository.** Everything was built from the
  Milestone 1 brief. Decisions that the spec may settle differently:
  - `OJRO_STARTING_BALANCE = 1000` is an assumption (`packages/shared/src/constants.ts`).
  - Usernames are 3–20 characters, start with a letter, use `[A-Za-z0-9_]`, and a
    few names are reserved.
  - Passwords are 8–128 characters and may not be the same as the username, the
    email, or the email's local part.
- **Docker was not available on the development machine**, so `docker compose up`
  itself was not run. The same PostgreSQL 16 and Mailpit versions were run through
  `pnpm services:local` (embedded PostgreSQL binaries and the Mailpit binary).
  `docker-compose.yml` uses the official images with matching settings.
- **Rate limits use an in-memory store.** They reset on restart and are not shared
  across server instances. Use a Redis store before scaling out.
- **Not tested in a real (headed) browser:**
  - Esc → pause menu. Headless Chromium does not release pointer lock on a
    synthetic Esc. The pause menu listens for `pointerlockchange`, which is the
    standard behaviour, but this was not exercised.
  - Switching graphics quality in-world. It rebuilds the canvas and keeps the
    player's position.
  - The 60 fps target, checked on real hardware.
- **Resend mailer** is implemented against the official SDK but was not sent
  through the live Resend API (no key available).
- **Albanian translations** (`apps/client/src/i18n/sq.ts`) were written without a
  native-speaker review.
- The `/play` chunk is ~3.3 MB (1.1 MB gzipped), mostly three.js and Rapier's
  inlined WASM. It loads only when entering the world.
- Library deprecation warnings in the console (three.js `Clock`, Rapier init
  parameters) come from dependencies, not this code.

## Maintenance: Windows on ARM64 support (2026-12-10)

Development moved to a Windows 11 ARM64 laptop (ARM64 Node 24, no Docker, no C++
toolchain). Changes on branch `chore/windows-arm64-support`:

- **Password hashing:** `argon2` (no win32-arm64 prebuild) replaced by
  `@node-rs/argon2` 2.2.2 with the same argon2id v1.3 parameters (m=64 MiB, t=3,
  p=4, 32-byte output). `needsRehash` is now done by parsing the PHC string.
  `apps/server/test/password.test.ts` checks that hashes from the reference C
  implementation (the code the old package wrapped, generated with argon2-cffi)
  still verify. The seed uses the same parameters.
- **Test database:** `embedded-postgres` is now an optional dependency and is
  only loaded when `TEST_DATABASE_URL` is unset. The test helper also reads
  `TEST_DATABASE_URL` from the root `.env`. On platforms without embedded binaries,
  `pnpm test` and `pnpm services:local` stop with a message pointing to the README.
- **Vitest:** the server's `globalSetup` runs in Vitest's `__vitest__`
  environment, which ignored the `@kosgames/source` condition. That only worked
  before because `dist/` had been built. The condition is now set for that environment.
- **README:** a "Windows on ARM64" section explains how to use Neon for
  `DATABASE_URL` and `TEST_DATABASE_URL`.

- **Server test databases:** each test context now creates its own database and
  migrates it, instead of cloning a migrated template. Neon accepts
  `CREATE DATABASE … TEMPLATE`, but measured clones took 0.5–31 s each, and parallel
  clones blocked one another (PostgreSQL refuses to copy a template that another
  session is using). Four parallel clones took 52 s, which caused timeouts and
  "source database is being accessed by other users" errors. Create + migrate takes
  about 3 s every time.

Verified on the ARM64 machine against Neon (direct connections, separate test
branch): `pnpm install`, `pnpm db:migrate`, `pnpm typecheck`, `pnpm lint`, and
`pnpm test` with **161 Vitest tests** (shared 83, db 5, server 56, client 17),
passing three runs in a row in about 19 s.
`pnpm test:e2e` passes as well (1 test, about 43 s), using Mailpit v1.34.1
(`windows-arm64` build) and the Playwright headless Chromium.

## Milestone 2: Multiplayer (branch `milestone-2`)

Status as of 2026-12-11. "Done" means implemented **and** covered by the listed checks.

### Done

| Area                       | What                                                                                                                                                                                                                                                                                                                           | Verified by                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Schema                     | `rooms` (5-char unambiguous code, unique among open rooms, capacity 2–20 check, argon2 password), `room_members`, `room_bans`, `user_blocks`, `user_settings.voice_open_mic`                                                                                                                                                   | Migration test on real PostgreSQL; shared schema tests                                                                  |
| Room API                   | list, create, get, host-only edit, join by code (password, ban, verification, capacity), quick play, voice token, blocks                                                                                                                                                                                                       | Server integration tests (`apps/server/test/rooms.test.ts`, real Postgres)                                              |
| Capacity under concurrency | Seats reserved through Colyseus's matchmaker; a full room returns 409 `ROOM_FULL`                                                                                                                                                                                                                                              | Test: 7 parallel joins into a 3-seat room → exactly 3 succeed, 4 get 409                                                |
| Host controls              | kick (10-min ban), mute (chat + voice), transfer, edit settings; host migration to the longest-present player                                                                                                                                                                                                                  | Room tests for each, incl. non-host attempts rejected                                                                   |
| Persistence                | Live room disposed 5 min after empty, reopened by code; closed after 24 h idle (hourly job)                                                                                                                                                                                                                                    | Room tests with shortened timings                                                                                       |
| Movement                   | 20 Hz client-predicted, quantized (int16 cm / uint16 yaw / uint8 state), only sent on change; server distance budget, jump height, bounds; corrections + offender logging; 100 ms interpolation; dev `?netsim=LAT,LOSS`                                                                                                        | Movement unit tests, room tests (speed hack / teleport corrected), client interpolation tests, e2e sees remote movement |
| Reconnection               | 60 s window, host and position held, auto-reconnect on drop, restore on reload via token in `sessionStorage`; chat history resent on reconnect; "Reconnecting… / Reconnected / Couldn't reconnect — rejoin?" UI                                                                                                                | Room tests (restore within window, removal + host migration after); e2e reload test                                     |
| Chat                       | Enter/Enter/Esc, name + time, system messages, 300 chars, trimmed, 5 per 5 s, rendered as text, last 50 kept, muted can't send, block filter on the server                                                                                                                                                                     | Room tests; e2e chat both ways incl. `<b>` shown literally                                                              |
| Voice                      | LiveKit tokens (mic-only, 10 min, no publish when muted), host mute enforced via LiveKit server API, proximity (3 m full → 25 m silent) with Web Audio panning, push-to-talk V / open mic setting, speaking indicator synced, per-player volume/mute, blocked users unsubscribed; "unavailable" when LiveKit is not configured | Token tests; proximity unit tests; e2e voice smoke (no-LiveKit path)                                                    |
| Client UI                  | Play → Quick play / Join by code / Create / Room browser; unverified users get the solo plaza + "verify your email" message; HUD on the edges only (room code + copy invite link, count, chat, voice), Tab player list, password prompt, loading/error states; en + sq                                                         | Typecheck (sq must cover every key), e2e                                                                                |
| Load test                  | `pnpm loadtest`                                                                                                                                                                                                                                                                                                                | Results below                                                                                                           |

Tests (2026-12-11): **222 Vitest**, all passing (shared 94, db 7, server 96,
client 25), run against Neon and Upstash Redis. There are **3 Playwright** tests
(onboarding, two-player, voice smoke); see "Unverified" for their status.

Server tests share the dev Redis (`REDIS_URL`) safely: every test file works under
its own `kos-test:<database>:` key prefix and deletes it afterwards, and the dev
server's keys, Colyseus's included, are under `kos:`. Running against real Redis
exposed a race, now fixed: an empty room's dispose timer could fire while a client
was still inside `onJoin`.

### Load test results

Load test (120s per phase, 20 Hz movement, win32/arm64, Node v24.22.0)

| Bots | Rooms | Connected | Patch mean / p95 / max (ms) | Patches/s | Event-loop p99 (ms) | Server CPU | Peak RSS / heap (MB) | Per client down / up (kbit/s) | Corrections |
| ---- | ----- | --------- | --------------------------- | --------- | ------------------- | ---------- | -------------------- | ----------------------------- | ----------- |
| 20   | 1     | 20        | 0.896 / 1.356 / 4.84        | 16.5      | 24.36               | 3.2%       | 137 / 45             | 29.0 / 5.5                    | 1           |
| 40   | 2     | 40        | 0.492 / 1.021 / 4.40        | 49.6      | 24.51               | 4.4%       | 140 / 47             | 29.0 / 5.5                    | 0           |

Patch time is the cost of one `broadcastPatch` (one 20 Hz tick) per room. CPU is
the server process only (bots run in a child process), as a share of one core.
Patches/s is below 20 per room because of Windows timer granularity (the 40-bot
phase also counts the emptied 20-bot room, still alive until its 5-min dispose).
Presence was in-memory (no `TEST_REDIS_URL`); database was Neon.

### Unverified (to do on the PC)

1. **LiveKit voice.** LiveKit Cloud is configured in `.env`, but on 2026-12-11 it
   rejected the API key/secret pair (`invalid token` from `RoomServiceClient.listRooms`).
   The values are well formed, so the secret probably doesn't belong to that key or
   project. Until a working key is set, "Join voice" shows "Voice is unavailable right
   now" and the rest of the room works. Never tested end to end: publishing, hearing
   a remote track, proximity fade and panning by ear, and host mute enforced in
   LiveKit. Covered so far: token tests, proximity unit tests, and the e2e path
   without LiveKit. Fix: in LiveKit Cloud create a new key for the project in
   `LIVEKIT_URL`, update `.env`, restart `pnpm dev`. The voice smoke test then checks
   the real connection automatically (it reads `LIVEKIT_URL` from `.env`).
2. **Browser tests on a clean machine.** Each Playwright test has passed on its own
   on the laptop with `E2E_CHANNEL=msedge`, but the last full runs there were red
   for environmental reasons (see Known issues). Not yet run since
   `RATE_LIMIT_MULTIPLIER`, the world preload and Vite warmup went in. Run
   `pnpm test:e2e` on the PC (bundled Chromium is fine on x64).
3. **Hand checks** from the two-player checklist (two browser profiles, `demo` and
   `mira`): chat (send, rate limit), voice (needs item 1), host mute, reload
   restore, Wi-Fi off ~10 s ("Reconnecting…" → "Reconnected") and >60 s
   ("Couldn't reconnect — rejoin?"), kick plus the 10-minute ban, host migration,
   and copy invite link with a clipboard prompt.

Milestone 2 should not be merged to `main` until these three are done.

### Deferred (Milestone 3)

- Friends system, emotes, music (the music volume setting stays hidden), pub,
  character customization. Invites are "Copy invite link" only.

### Known issues

- **Windows on ARM64 (laptop):** Playwright's bundled Chromium is x64-only and
  runs emulated; two software-rendered 3D pages starve each other (frozen
  renderers, dropped sockets). Use the native Edge: `E2E_CHANNEL=msedge
pnpm test:e2e`. No Redis binary for Windows ARM64, so use Upstash.
  embedded-postgres has no binaries either, so use Neon (see the 2026-12-10
  maintenance section above).
- **Neon from the laptop:** the laptop's connection to Neon dropped intermittently
  (`ECONNRESET`, DNS `ENOTFOUND` for the Neon host in the server log). That failed
  random queries during e2e runs. The pg pool now drops idle connections after
  30 s, uses TCP keepalive and survives idle-client errors, but a network drop
  still fails the query in flight.
- **Machine load:** e2e timings depend heavily on CPU. With other dev servers
  running on the laptop, entering a room took 24–60+ s, because React Router waits
  for the 3D chunk, which Vite compiles on first use. Now mitigated: the lobby
  preloads the world chunk and Vite warms it up at startup.
- **Rate limits persist in Redis:** with `REDIS_URL` set, the auth limits (e.g.
  register 10/h per IP) survive server restarts, so repeated e2e runs used to hit
  them. Servers started by Playwright set `RATE_LIMIT_MULTIPLIER=50` (development
  and test only; config refuses it in production). A `pnpm dev` you started
  yourself keeps the real limits, and Playwright reuses it if it's running, so stop
  it before `pnpm test:e2e`.
- Load-test bots occasionally get a movement correction (Windows timer
  granularity bunches their sends). Real clients send from the render loop.
- The scene renders at 10 fps behind the intro and pause menus, by design, to save
  CPU.
- Library deprecation warnings in the console (three.js `Clock`, Rapier init) are
  harmless.
