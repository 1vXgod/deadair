# Plan

What gets built next, in order. Work stops after every milestone so it can be played, and every
milestone is committed and pushed. Balance values live in one file:
`packages/shared/src/game/balance.ts`.

| #   | Milestone                                                                                | State   |
| --- | ---------------------------------------------------------------------------------------- | ------- |
| 1   | Radio as the only way to talk, 3D sound                                                  | Done    |
| 1b  | Limited sprint, straight after milestone 1                                               | Done    |
| 2   | Teamwork test: two sectors, three split tasks, puzzles, one computer, one injured worker | Planned |
| 3   | Infected workers, tools, downed players, the other injured workers                       | Planned |
| 4   | The full map: six sectors                                                                | Planned |
| 5   | Levels: one facility that gets worse                                                     | Planned |

**Before milestone 2 starts, the owner sees and approves:** the sector plan, 5 example split tasks
and 3 example puzzles with full solutions.

## Rules for every milestone

- **Players:** 3 to 8, best with 4 to 6. Tasks and enemies scale with the number of players. If
  someone drops out during a round, the round goes on.
- **No solo versions** of tasks and no solo self-revive. Learning alone happens in a separate
  practice mode, testing alone in a development mode with bots. Both come with milestone 2; until
  then rounds still start with fewer than 3 players. The one exception comes with the levels: when
  teammates were lost, the next level must be possible for whoever is left, even for one survivor.
- **Every task is possible without the radio** by walking to the clue. That is only slower and more
  dangerous.
- **Losing** sends the team back to level 1, with everything different.
- **Controls:** R is the radio during a round. V talks in the lobby and on the results screen.
- Every level has its own clock.
- Test with several players. Automated tests run muted and on their own database.

## 1 Radio and sound

**Radio only.** During a round the walkie-talkie is the only way to communicate: no text chat and no
voice through the air. In the lobby and on the results screen voice and chat are free.

- It works at any distance, even side by side, and always uses battery. It sounds thin and crackly
  and has no direction.
- One speaker at a time. Everyone alive with a working radio hears it.
- A full battery is about 30 seconds of talking. Listening is free. It never recharges by itself and
  there are no spare batteries.
- At zero a player can neither talk nor hear until the radio has been charged. The server counts the
  battery and takes the microphone away, so a changed client gains nothing.

**Charging stations** are the only way to recharge.

- The player has to stand there, about 20 seconds for a full charge, one player at a time. A station
  makes noise and needs power in its sector.
- They are in different sectors, far apart, at other places every round.
- Level 1 has 3, levels 2 and 3 have 2, level 4 has 1, level 5 has none.

**3D sound** (direction, distance, walls, echo) is for footsteps, machines, enemies and injured
workers.

**For later enemies** only a loudness number is sent, never audio. Muted players and players who are
not holding the talk key make no voice noise.

## 1b Limited sprint

A small change, done straight after milestone 1.

**Stamina**

- A full bar gives about 8 seconds of sprinting. After stopping it waits 1.5 seconds, then refills in
  about 12 seconds, faster standing still than walking.
- At zero the player is exhausted: no sprinting until the bar is back to 30%, and slightly slower
  walking for 3 seconds.
- Jumping uses a little. Whoever carries a person or a heavy item can't sprint.
- A thin bar shows only while it is being used or refilling. It can also be heard: heavier breathing
  as it drops, loud panting when exhausted.
- Sprint footsteps and panting are noise that enemies can hear, once there are enemies (milestone 3).
- The server checks stamina and speed. Movement stays smooth: no snapping back when the bar runs out.

**Balance**

- Normal walking is fast enough that crossing the map is not boring: 4 m/s (it was 3.4). Sprinting is
  6.2 m/s.
- Basic infected are slower than a sprint but slightly faster than a walk, 4.4 m/s, so players hide,
  close doors or work together instead of just running (milestone 3).
- The spare fuse is a heavy item: it takes both hands.
- The map crossing time and the lift's arrival time, worked out again with limited sprint. A player in
  the farthest sector reaches the lift if they leave at once, even when out of breath:

| Way                                | Length | Sprint key held | Out of breath at the start | Only walking |
| ---------------------------------- | ------ | --------------- | -------------------------- | ------------ |
| Today's map, control to generator  | 66 m   | 13 s            | 15 s                       | 17 s         |
| Today's map, farthest room to lift | 41 m   | 7 s             | 10 s                       | 10 s         |
| Full map, longest way (at most)    | 400 m  | 88 s            | 90 s                       | 100 s        |
| Full map, longest way to the lift  | 230 m  | 49 s            | 53 s                       | 58 s         |

So the lift keeps its 60 seconds, plus 15 seconds with open doors for detours and shut doors. The two
lengths for the full map are upper limits for milestone 4; a test checks them against the speeds.

## 2 Teamwork test

### Split tasks

- The problem, the code or the instructions are in one sector and the fix is in another. Some tasks
  need two sectors at the same moment. Several problems run at once.

### Puzzles

- Generator, pumps, doors and relays need an answer found in another sector and passed on by radio,
  or seen by walking there. Puzzles are templates filled with random values.
- Types: environment riddles; symbols; manual and machine; split codes with a clue for the order;
  hidden clues (UV light, behind objects, under water, audio logs, visible only without power).
- Every puzzle has one clear answer, can be solved from clues on the map, and works in English and
  Albanian. A wrong answer costs something: noise, time or a power surge. Guessing through all
  answers must not pay off.
- A team that is stuck for some minutes gets a small hint over the intercom, for a time penalty.
- Later levels have longer chains, false clues and less time.

### Computers

First version in milestone 2: **one working computer with one hidden clue and one password.**

- Some computers in each sector can be used. Players sit down at a simple old-style desktop with
  folders, notes, emails, photos, audio logs, camera stills and a recycle bin.
- They are another way to deliver the puzzle clues above, from the same templates and the same seed.
  Examples: a photo with a code or symbol in the background, a worker's note about where a key is
  hidden, a shift list that shows whose locker is whose, a deleted email with half of a code, a map
  with a shortcut marked.
- Some computers or folders are locked. The password comes from the world: a sticky note, an ID
  badge, a birthday on a photo, or an injured worker.
- About 5 to 10 short files each. Most add story, one or two matter. Searching one takes 30 to 60
  seconds.
- A computer needs power in its sector. A power cut switches it off, even while someone is reading.
- The game never pauses. The screen fills most of the view, everything around stays audible, and one
  key leaves at once.
- One player uses the keyboard. Others nearby see the same screen.
- Files, passwords and places change every round. A client receives the contents of a file only
  after opening it.
- Names, notes and photos of workers match each other, and the injured or infected workers of that
  sector.
- All text in English and Albanian, readable at normal screen sizes.

### Different every round

- Each attempt has a new seed, made and logged by the server. It decides tasks, puzzle types,
  answers, places of clues and items, locked doors and routes. The last few attempts are remembered
  so that they do not repeat.
- Answers never go to the clients. The server checks them.
- Before a round starts the server proves that it can be completed: no clue is locked behind its own
  answer, and **the level can be finished even if every injured worker dies**, with the time that
  costs taken off the clock.

### Injured worker, first simple version

One worker with one condition: ask or save, and what it does to the clock. The rules are under
milestone 3.

## 3 Infected and injured workers

### All infected

- Original designs: infected facility workers. The server runs their thinking, health and damage.
  They find real paths around walls and doors.
- States: wander, investigate, chase, attack, stunned, dead.
- They hear running, tools, generators, charging stations, and radios at either end: whoever talks and
  whoever listens. Louder carries further.
- They attack players, interrupt repairs, and damage or switch off systems. They can down and kill
  players.
- Each has a clear warning sound and a weakness that can be found in its own sector.

| Sector  | Uniform and behaviour                         |
| ------- | --------------------------------------------- |
| Power   | Electric shock; drains radio batteries nearby |
| Water   | Hides under water and grabs players           |
| Medical | Fast; goes for downed players first           |
| Storage | Slow and very strong; breaks barricades       |
| Labs    | Leaves toxic gas behind                       |
| Control | Switches off lights and locks doors           |

This is the base list. Runner, armoured, mimic and the boss are harder variants on later levels.

### Players against them

- Limited tools: melee, flare, stun tool, and traps with doors, steam and electricity. Ammunition and
  charges for tools are scarce.
- Teammates revive downed players. If everyone is down, the round is lost.
- Dead players watch their living teammates until the round is over. They can't use the radio, ping
  or affect the game, and talk only to other spectators.

### Injured workers

- 1 to 3 per level in random places. Players find them by calls for help, knocking, blood trails or
  weak radio signals.
- Each has a visible condition. His life timer starts only when a player first comes near him, so
  workers nobody found never cost time.

**Ask or save.** The team can't have both.

- **Save:** he needs medicine, which is always somewhere in the same sector, about 20 to 30 seconds
  away. Someone brings it to him, or one player carries him there while another protects them. The
  carrier is slow and cannot use tools. Saving him adds 15 seconds to the level clock, but he gives
  no information.
- **Ask:** he tells something about his sector: part of a code, where a clue is, a shortcut, or the
  weakness of an infected. It costs his life: once he has been asked anything, he can't be saved.
- If he dies for any reason, the level clock loses 30 seconds. This never takes it below 60 seconds.
- "+15" or "-30" shows on every player's clock with a clear sound, so the whole team knows.

**He may know nothing.**

- About 1 in 4 knows nothing. Asked, he says something like "I don't know... I just got here..." and
  dies immediately.
- Observant players get hints before they ask: a visitor or new-employee badge, a uniform from another
  sector, or confused mumbling. The hints are never certain.
- He never lies. The server decides who knows what when the round starts, not when he is asked, and
  it always matches the real answers of that round.

**Also**

- If he dies, the level can still be completed, but the same information has to be found the slow way,
  through more dangerous areas. A body that is left behind may come back as an infected.
- Their calls attract enemies. On later levels some calls are a trap set by the mimic.
- Dialogue is short and has subtitles in English and Albanian.
- Still open: how many questions he can answer, and how fast asking kills him.

## 4 The full map

- One large facility with six sectors: Power, Water, Medical, Storage, Labs, Control. Each has its own
  look and landmark. Running across takes about 90 seconds, at most 400 m, and the lift is at most
  230 m from anywhere; shortcuts can be unlocked. No empty walking.
- Signs, and a map that has to be found.
- 60 fps on a normal laptop: instancing, culling, and loading only nearby areas.

## 5 Levels

- The same facility in a worse state each time: new areas open, others flood or lose power, tasks get
  harder, new variants of the infected appear.
- The ride in the lift between levels is a short, safe break to heal and choose one team upgrade.
- Later variants: runner, armoured, one that cuts the lights, a mimic that fakes intercom messages,
  and a final boss that needs teamwork.

### Evacuation lift

- It can be called only when the required tasks of the level are done.
- Calling it starts a 60-second arrival. The intercom announces it in every sector, an alarm sounds and
  lights guide players to it. The noise attracts enemies.
- When it arrives, the doors stay open for 15 seconds, with a visible countdown and beeps that speed
  up. Then they close and can't be held or reopened.
- Only players who are fully inside go to the next level. Downed players can be carried in.
- If nobody is inside when the doors close, it leaves empty and has to be called again, with another
  60-second wait.
- The server decides the timer and who is inside. All times are set per level, so later levels can be
  shorter.
- Still open: what happens when the level clock runs out while the lift is on its way. Unless the owner
  decides otherwise, the clock stops when the lift is called and only the times of the lift count.

### Left behind

- Anyone alive outside is lost: a short death scene, then they watch their living teammates under the
  rules for dead players in milestone 3.
- They stay out until the run ends. If the whole team dies, everyone starts again from level 1.
- The next level scales its tasks, enemies and puzzles to the players still alive, so it can always be
  completed, even by one survivor.
- A player who disconnects while the doors are closing can reconnect only if their character was
  inside.
