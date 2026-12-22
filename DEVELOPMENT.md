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
| 7 Multiplayer testing | Done with two browsers; not yet with 4 to 8 people                                   |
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
- **Colours in puzzles have shapes** (`world/switch-shapes.ts`): red triangle, yellow square, blue circle.
- **The building** is put together in `facility/building.ts` from `parts.ts` (walls and trim) and `upstairs.ts`
  (the rooms of milestone 2).
- **Other players** are drawn 100 ms in the past, up to 250 ms while the connection stutters
  (`net/interpolation.ts`). When late updates arrive, a figure hurries after them along its real way.
- **The switch sequence is secret.** It is sent only to the player holding the sheet and is never
  part of the synced state.
- **Everything visible and audible is made in code**: textures, models and sound. The exceptions are
  the breathing, all steps, the ladder and the click of the flashlight: real CC0 recordings in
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
- `react-hooks/immutability` is off for `apps/client/src/world/**/*.tsx` only: three.js objects are
  changed every frame by design.

## Tests

- Browser tests start their own server and client with the database `deadair_e2e`, wiped every run
  (`e2e/stack.ts`). They never use the database you play on. Sound is muted.
- `apps/server/test/round.test.ts`: rules, races, disconnects. `game-round.test.ts`: bots over the
  real network layer.
- `apps/client/src/world/facility/reachable.test.ts`: walks the real colliders and checks that every
  item and machine can be reached from the spawn.
- `apps/server/test/floors.test.ts`: bots on the stairs, the ladder and the railing over the network layer.
- `walker.test.ts` walks the stairs in the real physics engine. `signs.test.ts`: every sign can be read in
  full from where people stand. `building.test.ts`: nothing of a room sticks into the next one.
- `e2e/stairs.spec.ts`: three browsers on the stairs, one with a bad connection. The test driver finds its own
  way (`driver.go`, `driver.reach`), over both floors and through doors.
- `?netsim=120,0.033` behind the address of a room (or `&netsim=`, development only) simulates a bad
  connection: 120 ms delay each way, and one message in 30 is lost and sent again.
- `e2e/round.spec.ts`: two browsers win a round with real keys and physics. `loss.spec.ts`: a loss and
  a reload during the round. `multiplayer.spec.ts`: rooms, chat, reconnection, kick, voice.
  `radio.spec.ts`: talking, an empty battery and voice in the lobby, over a real LiveKit server.
  `crash.spec.ts`: the crash screen. `sprint.spec.ts`: running empty, frame by frame, and the
  breathing. `flashlight.spec.ts`: off at the start, the hint, the battery, and what a team mate sees.
- `E2E_STACK=1` (2, 3, …) gives a run its own ports and database, so specs can run at the same time.
  Two at once is comfortable (about 6 minutes for everything). Take `test` from `e2e/helpers.ts`: it
  closes the players' pages after each test, which would otherwise go on rendering.
  `E2E_SECOND=msedge` puts the second player of the radio and flashlight tests in Edge.
- `/dev/sound` (development only) plays every sound situation on a floor plan, breathing included, and
  the radio down to an empty battery, for checking alone with headphones.
- `/dev/scene?quality=low|medium|high` (development only) is the facility with a free camera.
  `window.__scene` moves it, switches the flashlight, sets a blackout and puts a team mate somewhere.
- In development, `window.__deadairGame` lets the browser tests aim the view. It is not in builds.

## Remaining

- Play with 4 to 8 people and tune the round length, water speed and incidents.
- Measure frame rates on a weak laptop and with many players. On an RTX 4060 at 1080p an empty
  facility runs at 200 fps (the screen's limit) on Low and Medium, and at 166 fps on High.
- Listen to the whole sound mix with headphones, now also from floor to floor (`/dev/sound`). It has only been measured, in Chrome and Firefox.
- Try live voice in Firefox with two people. The Firefox that comes with Playwright can't open voice
  connections on the development machine, so only Chrome and Edge are tested.
- Have the Albanian game texts reviewed by a native speaker.
- The session cookie and the Redis prefix still use the old `kos` name. Renaming the cookie signs
  everyone out, so do it before launch.
- The profile column for the old OJRO currency is unused and hidden.
