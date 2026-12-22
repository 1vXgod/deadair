# Development

## State

The MVP is playable from start to finish: menu, room, lobby, round, results, play again.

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
- **The switch sequence is secret.** It is sent only to the player holding the sheet and is never
  part of the synced state.
- **Everything visible and audible is made in code**: textures, models and sound. There are no
  third-party art or audio files. Announcements use the browser's speech voices, always with captions.
- **A fixed number of real lights** moves to the nearest fixtures, which keeps the frame cost steady.
- **Frame rate**: rounds run at the screen's refresh rate; menus, the lobby and results are capped
  near 60 fps, and the pause menu near 10. Browsers without a graphics card get the Low preset and a
  still menu picture.
- **Voice through closed doors** is low-passed and quieter, per door in between.
- `react-hooks/immutability` is off for `apps/client/src/world/**/*.tsx` only: three.js objects are
  changed every frame by design.

## Tests

- Browser tests start their own server and client with the database `deadair_e2e`, wiped every run
  (`e2e/stack.ts`). They never use the database you play on. Sound is muted.
- `apps/server/test/round.test.ts`: rules, races, disconnects. `game-round.test.ts`: bots over the
  real network layer.
- `apps/client/src/world/facility/reachable.test.ts`: walks the real colliders and checks that every
  item and machine can be reached from the spawn.
- `e2e/round.spec.ts`: two browsers win a round with real keys and physics. `loss.spec.ts`: a loss and
  a reload during the round. `multiplayer.spec.ts`: rooms, chat, reconnection, kick, voice.
- In development, `window.__deadairGame` lets the browser tests aim the view. It is not in builds.

## Remaining

- Play with 4 to 8 people and tune the round length, water speed and incidents.
- Measure frame rates on a weak laptop and with many players. On an RTX 4060 at 1080p an empty
  facility runs at 200 fps (the screen's limit) on Low and Medium, and at 166 fps on High.
- Listen to the whole sound mix with headphones. It has only been checked in code.
- Have the Albanian game texts reviewed by a native speaker.
- The session cookie and the Redis prefix still use the old `kos` name. Renaming the cookie signs
  everyone out, so do it before launch.
- The profile column for the old OJRO currency is unused and hidden.
- Later, not in the MVP: radios, intercom, more maps.
