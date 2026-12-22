# Development

## State

The game is playable from start to finish: menu, room, lobby, round, results, play again. What gets
built next is in [docs/PLAN.md](docs/PLAN.md). The first version was built in these steps:

| Phase                 | State                                                                                |
| --------------------- | ------------------------------------------------------------------------------------ |
| 1 Audit               | Done. Built on a copy of KOSGAMES; its old documents are in `docs/kosgames-archive/` |
| 2 Visual prototype    | Done                                                                                 |
| 3 First person        | Done                                                                                 |
| 4 Generator           | Done: fuse, start-up sheet in another room, three switches                           |
| 5 Pumps               | Done: valve and panel need two people at once, rising water                          |
| 6 Round system        | Done: clock, flood, override, evacuation, win and loss                               |
| 7 Multiplayer testing | Done with three browsers; not yet with 4 to 8 people                                 |
| 8 Polish              | In progress, see below                                                               |

## Design decisions

- **The server decides everything about a round.** `FacilityRound`
  (`apps/server/src/game`) is a plain class with its own clock and random source, so tests play
  whole rounds in milliseconds. The Colyseus room only passes messages to it.
- **One layout for both sides.** `packages/shared/src/game/layout.ts` places rooms, doors and
  machines. The client builds geometry from it and the server checks reach and doors against it.
- **Two floors.** `GROUND` in `layout.ts` lists every piece of floor, so `groundAt(x, z, feet)` can tell the
  floors apart. Never look up a room or a floor by x and z alone. Stairs are smooth slopes for collision and
  only look like steps. `world/walker.ts` moves the player (slopes, ladder, falling), `eyes.ts` steadies the
  camera, `packages/shared/src/game/stairs.ts` holds the speeds for both sides. The server follows with
  `wayThrough`: from room to room only through an opening, or over the railing of the gallery.
- **Names.** `SECTORS` and `ROOM_PLACES` give each room its letter and floor: "B2" is Power, upper floor.
  The signs (`facility/signs.ts`) and the screens (`screens.ts`) read them from there. "Level" is only for the
  levels of a run.
- **Colours in puzzles have shapes** (`world/color-shapes.ts`): red triangle, yellow square, blue circle, white
  diamond, green hexagon, black cross. The 16 symbols of the relays are in `world/symbols.ts`.
- **Every round has a plan** (`apps/server/src/game/plan.ts`), made from one seed that the server logs. To play
  that round again, start the server with `ROUND_SEED=<seed>` (browser tests: `E2E_SEED`). Before a round starts, `planProblems` proves that it can
  be completed, without the injured worker and with the time their death costs. `nextPlan` avoids the last few.
- **Answers stay on the server.** Only `plan.setup` is for everybody: what the machine, the walls and the
  lockers show. The start-up sheet or manual goes to whoever holds it, a file to those at the computer once it
  is opened, the needle to those in the switch room, and the worker's words to those near them. The client
  sends what somebody did and hears whether it was right.
- **Puzzles** (`apps/server/src/game/puzzles`): `manual.ts`, `relays.ts` and `shift.ts` each make a problem with
  exactly one answer and can solve it from what players see. `files.ts` writes the seven files on the
  computer in both languages.
- **Tasks** plug into the round through `TaskHost` (`host.ts`): `pumps.ts` (wheel, gauge, switch, lever),
  `terminal.ts` (the computer, one keyboard), `worker.ts` (the injured worker), `hints.ts` (the intercom).
- **Things to work on with the mouse** (relay board, code lock, computer) lie over the running game. The server
  opens and closes them, so a power cut also shuts the computer in front of somebody.
- **Practice** is the same round without clock and flood, with a stand-in for the second pair of hands.
- **Test players** (`bots.ts`) walk along `ROUTES` in `packages/shared/src/game/routes.ts`. New rooms need new
  points there. They are off in production.
- **The building** is put together in `facility/building.ts` from `parts.ts` (walls and trim) and `upstairs.ts`
  (the rooms of milestone 2).
- **Other players** are drawn 100 ms in the past, up to 250 ms while the connection stutters
  (`net/interpolation.ts`). When late updates arrive, a figure hurries after them along its real way.
- **Everything visible and audible is made in code**: textures, models and sound. The exceptions are
  the breathing, all steps, the ladder, the click of the flashlight and the calls of the injured worker: real
  CC0 recordings in
  `apps/client/src/world/audio/recordings`, listed in [CREDITS.md](CREDITS.md). A file put into that
  folder is picked up by its name. Announcements use the browser's speech voices, always with captions.
- **A fixed number of real lights** moves to the nearest fixtures, which keeps the frame cost steady.
- **Frame rate**: rounds run at the screen's refresh rate; menus, the lobby and results are capped
  near 60 fps, and the pause menu near 10. Browsers without a graphics card get the Low preset and a
  still menu picture.
- **All balance numbers** are in `packages/shared/src/game/balance.ts`.
- **Radio only during a round.** `TeamRadio` (`apps/server/src/game/radio.ts`) decides who is
  talking and counts every battery. `VoiceGate`
  (`apps/server/src/voice/gate.ts`) passes that on to LiveKit as permissions: a radio at zero can
  neither publish nor subscribe, so a changed client gains nothing.
- **Sound in the building** (`apps/client/src/world/audio`): `graph.ts` is the chain every sound goes
  through, `packages/shared/src/game/acoustics.ts` works out distance, walls, doors and water. Voices are played
  only through this chain. Every change glides, because jumps are heard as clicks.
- **Flashlight.** `Flashlights` (`apps/server/src/game/flashlights.ts`) decides whether one shines and
  counts its battery; the client only answers the key at once (`net/torch-store.ts`). By the laws of
  physics a light burns out everything close to it, so `facility/beam.ts` gives flashlights their own
  falloff, for every pixel: never brighter than `FLASHLIGHT.brightness`, which keeps white paper below the
  bloom threshold. `facility/TorchBeam.tsx` is the beam others see; it sits in the worker's hand and
  tells `Torches` where the light goes.
- **Dark, but never black.** In a blackout only lamps with `backup` (`facility/fixtures.ts`) go on
  glowing. A test makes sure that every room has one.
- **Steps** (`audio/steps.ts`): one `Feet` per player counts what was really covered. A boot lands at every
  whole number, on the ladder a hand halfway between, and `Worker.tsx` draws the legs and arms from the same
  count. `StepPicker` never repeats the last three recordings; the numbers are `STEPS` in `balance.ts`.
  `stepLog` keeps what was played. `/dev/sound` plays every recording one by one.
- **Breathing** (`audio/breath.ts`) picks single breaths by how hard somebody breathes. `breathLog` keeps
  what was played, for the tests.
- **Stamina** has one set of rules (`packages/shared/src/game/stamina.ts`). The client steers its own
  bar every frame, so movement stays smooth. The server counts from the distance covered, never from
  what the client claims (`apps/server/src/realtime/movement.ts`), and is slightly more generous, so
  only a cheat is ever corrected. `apparentStamina` is what others hear as breathing, and what
  enemies will hear.
- **Charging stations** are drawn from `STATION_SPOTS` in `layout.ts`, each in a different part of
  the building. `ChargingStations` (`apps/server/src/game/stations.ts`) charges one device of one player at
  a time: the emptier one first, unless the player chooses (E).
- **Crash screen.** Errors inside React show `Crash.tsx`. If the app can't even start,
  `apps/client/public/crash.js` shows the message. It is a separate plain script so that a broken
  build can't break it too.
- **Online playtest** (`apps/server/src/playtest`, started by `scripts/playtest.mjs`): friends → Cloudflare →
  `gateway.ts` → game server → database. The gateway is the only thing the public address reaches. It serves
  the built client from memory by a list of known files and passes `/api` on; a new kind of file in the build
  has to be added to its `TYPES`. `host.ts` runs in the background and starts everything, `cli.ts` talks to it
  over a named pipe, `supervisor.ts` starts the server again after a crash. The server runs as in production,
  with settings of its own: never let it start in the project's folder, or it reads `.env`.
- **Invited players.** With `INVITE_CODE` the server registers people by code and username, and the routes
  that need an email address don't exist. The client asks `/auth/signup` which kind of server it is on. Texts
  whose name starts with `invited.` then replace the normal ones (`useT`).
- **PostgreSQL** for `services:local` and the playtest comes from `packages/db/src/local-server.ts`. It is ended
  with `pg_ctl`: killing it on Windows can leave a process behind that keeps the port.
- `react-hooks/immutability` is off for `apps/client/src/world/**/*.tsx` only: three.js objects are
  changed every frame by design.

## Tests

- Browser tests start their own server and client with the database `deadair_e2e`, wiped every run
  (`e2e/stack.ts`). They never use the database you play on. Sound is muted. One player can start a round there;
  `E2E_MIN_PLAYERS=3` is the real minimum. `E2E_SHOTS=<folder>` keeps pictures of every stage in both languages.
- `apps/server/test/plan.test.ts`: 1500 plans, each with one answer and a way to finish.
  `tasks.test.ts`: tasks, computer, worker, hints and practice without a network. `team.test.ts`: who may start
  what, and that no answer leaves the server. `bots.test.ts`: the test players.
- `apps/server/test/round.test.ts`: rules, races, disconnects. `game-round.test.ts`: bots over the
  real network layer.
- `apps/client/src/world/facility/reachable.test.ts`: walks the real colliders and checks that every
  item and machine can be reached from the spawn, and every clue on a wall can be read. `routes.test.ts`: the
  ways of the test players are free of furniture. `texts.test.tsx`: every rule and every line, in both languages.
- `apps/server/test/floors.test.ts`: bots on the stairs, the ladder and the railing over the network layer.
- `walker.test.ts` walks the stairs in the real physics engine. `signs.test.ts`: every sign can be read in
  full from where people stand. `building.test.ts`: nothing of a room sticks into the next one.
- `e2e/stairs.spec.ts`: three browsers on the stairs, one with a bad connection. The test driver finds its own
  way (`driver.go`, `driver.reach`), over both floors and through doors.
- `?netsim=120,0.033` behind the address of a room (or `&netsim=`, development only) simulates a bad
  connection: 120 ms delay each way, and one message in 30 is lost and sent again.
- `e2e/round.spec.ts`: three browsers win a round with real keys and physics, with every task, the computer and
  the injured worker. `e2e/solve.ts` works out the answers from what is on the screen, like a player.
  `practice.spec.ts`: practice alone, and test players. `loss.spec.ts`: a loss and a reload during the round.
  `multiplayer.spec.ts`: rooms, chat, reconnection, kick, voice. `radio.spec.ts`: talking, an empty battery and
  voice in the lobby, over a real LiveKit server. `crash.spec.ts`: the crash screen. `sprint.spec.ts`: running
  empty, frame by frame, and the breathing. `flashlight.spec.ts`: off at the start, the hint, the battery, and
  what a team mate sees.
- `apps/server/test/playtest.test.ts`: what the public address must not give away, the real address of
  visitors, WebSockets, the settings file, restarts. `invite.test.ts`: signing up with a code.
- `E2E_STACK=1` (2, 3, …) gives a run its own ports and database, so specs can run at the same time. Two at
  once is comfortable, but `round`, `stairs` and `sprint` measure timing: run those with nothing beside them.
  Take `test` from `e2e/helpers.ts`: it closes the players' pages after each test, which would otherwise go on
  rendering. `E2E_SECOND=msedge` puts the second player in Edge.
- `/dev/sound` (development only) plays every sound situation on a floor plan, breathing included, and
  the radio down to an empty battery, for checking alone with headphones.
- `/dev/scene?quality=low|medium|high` (development only) is the facility with a free camera.
  `window.__scene` moves it, switches the flashlight, sets a blackout and puts a team mate somewhere.
- In development, `window.__deadairGame` lets the browser tests aim the view. It is not in builds.

## Remaining

- Play with 4 to 8 people and tune the round length, water speed and incidents.
- Measure frame rates on a weak laptop and with many players. On an RTX 4060 at 1080p an empty
  facility runs at 200 fps (the screen's limit) on Low and Medium, and at 166 fps on High.
- Listen to the whole sound mix with headphones, now also from floor to floor and with the calls of the injured
  worker (`/dev/sound`). It has only been measured, in Chrome and Firefox.
- Try live voice in Firefox with two people. The Firefox that comes with Playwright can't open voice
  connections on the development machine, so only Chrome and Edge are tested.
- Have the Albanian game texts reviewed by a native speaker.
- The session cookie and the Redis prefix still use the old `kos` name. Renaming the cookie signs
  everyone out, so do it before launch.
- The profile column for the old OJRO currency is unused and hidden.
