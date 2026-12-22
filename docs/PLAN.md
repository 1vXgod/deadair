# Plan

What gets built next, in order. Work stops after every milestone so it can be played, and every
milestone is committed and pushed. Balance values live in one file:
`packages/shared/src/game/balance.ts`.

| #   | Milestone                                                                                  | State                              |
| --- | ------------------------------------------------------------------------------------------ | ---------------------------------- |
| 1   | Radio as the only way to talk, 3D sound                                                    | Done                               |
| 1b  | Limited sprint, straight after milestone 1                                                 | Done                               |
| 1c  | Fixes: real breathing, flashlight with its own battery                                     | Done                               |
| 2a  | Two floors, one staircase, sector names and signs                                          | Done                               |
| 2b  | Teamwork test: three split tasks, puzzles, one computer, one injured worker, practice mode | Done                               |
| 2c  | Real darkness without power, a locked view while charging, and a new interface             | Next, once the owner has tested 2b |
| 3   | Infected workers, health, searching, hiding, tools, all injured workers                    | Planned                            |
| 4   | The full map: six sectors on two floors and a basement                                     | Planned                            |
| 5   | Levels: one facility that gets worse                                                       | Planned                            |

The owner has approved the sector plan, 5 split tasks and 3 puzzles for milestone 2:
[MILESTONE-2.md](MILESTONE-2.md).

## Rules for every milestone

- **Players:** 3 to 8, best with 4 to 6. Tasks and enemies scale with the number of players. If
  someone drops out during a round, the round goes on.
- **No solo versions** of tasks and no solo self-revive, with one exception: tasks 2 and 5 need two
  players at the same moment. If deaths or disconnects leave only one player, these two switch to a slower
  version for one, such as a lever that stays locked for 30 to 40 seconds. So a level can always be
  completed, even by one survivor.
- Learning alone happens in a separate practice mode, testing alone in a development mode with bots. A round
  itself needs 3 players.
- **Colours never stand alone.** In every puzzle each colour also has a symbol or a label, for colour-blind
  players and dark rooms.
- **Names:** every sector has a letter and a colour of its own: A Control, B Power, C Water, D Medical,
  E Storage, F Labs. The number behind the letter is the floor: 0 basement, 1 lower, 2 upper. Levels are
  numbered 1 to 5 and always called "level".
- **Every task is possible without the radio** by walking to the clue. That is only slower and more
  dangerous.
- **Losing** sends the team back to level 1, with everything different.
- **Controls:** R is the radio during a round, F the flashlight. V talks in the lobby and on the results
  screen.
- Every level has its own clock.
- Test with several players. Automated tests run muted and on their own database.
- **Separate data:** map layout, sectors, tasks, enemies and puzzles are kept as data, apart from each
  other and from the game's code (see Later: more maps).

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

- The player has to stand there, about 20 seconds for a full radio, one player and one device at a time
  (see the flashlight in 1c). A station makes noise and needs power in its sector.
- From 2c on a player who charges can't look behind, and from milestone 3 on enemies come to the noise.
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

| Way                               | Length | Sprint key held | Out of breath at the start | Only walking |
| --------------------------------- | ------ | --------------- | -------------------------- | ------------ |
| First map, control to generator   | 66 m   | 13 s            | 15 s                       | 17 s         |
| First map, farthest room to lift  | 41 m   | 7 s             | 10 s                       | 10 s         |
| Two floors (2a), farthest to lift | 96 m   | 19 s            | 22 s                       | 24 s         |
| Full map, longest way (at most)   | 400 m  | 88 s            | 90 s                       | 100 s        |
| Full map, longest way to the lift | 230 m  | 49 s            | 53 s                       | 58 s         |

So the lift keeps its 60 seconds, plus 15 seconds with open doors for detours and shut doors. The two
lengths for the full map are upper limits for milestone 4; a test checks them against the speeds. The
sector plan stays below them, with 326 m and 229 m, stairs included ([MILESTONE-2.md](MILESTONE-2.md)).

## 1c Breathing and flashlight

**Breathing** is recorded from real people, never made by the computer. Only CC0 or commercially licensed
recordings, all listed in [CREDITS.md](../CREDITS.md).

- Several separate inhales and exhales, never the same one twice in a row, with small changes in pitch,
  volume and timing.
- It builds up while sprinting, is heaviest when exhausted, and calms down over several seconds. Quiet
  enough that the radio stays clear. Other players hear it in 3D.

**Flashlight**

- Off by default, and never switched on automatically. F switches it, with a click. The first time a
  sector loses power, the hint "F Flashlight" shows for a moment.
- A battery of its own, about 3 minutes of light, used only while it is on, small on the screen. It
  flickers near the end. The server counts it.
- It never recharges by itself. It uses the same charging stations as the radio, one device at a time, so
  players choose between light and talking.
- Sectors without light keep a very dim emergency light: scary with an empty battery, but playable. Milestone
  2c takes this away and makes the battery last 5 minutes.
- Close to a surface it dims smoothly and never gets brighter than white paper can take, so notes and
  labels can be read from half a metre. Other players see the beam.

## 2 Teamwork test

The details, with the map, the tasks and the puzzles, are in [MILESTONE-2.md](MILESTONE-2.md).

### One staircase

Built as part 2a. Two floors are joined by one staircase, to test movement, sound and connection quality
early. The rules are under Stairs and floors in milestone 4.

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

### Injured worker, first version

One worker who can answer two questions: a clue for a task, and a shortcut. He calls for help, so players
can find him. Everything else about injured workers follows in milestone 3, where the rules are.

## 2c Darkness, charging and a new interface

All three come after part 2b and before milestone 3.

### Darkness

- The map is too bright overall. Even with power there are fewer lights: pools of light with dark areas
  between them, and some broken or flickering lamps.
- **A sector without power is pitch dark.** No emergency lighting and no ambient light there. Without a
  flashlight nobody sees walls, objects or enemies.
- Only tiny lights stay visible, and they don't light up the room: a green dot on exits, a red LED on machines,
  and light that comes from a sector that still has power.
- **The power cut is a moment.** Lamps die one after another with a loud clunk, the machines wind down, then
  silence. Power returns lamp by lamp.
- At the start of a round some sectors are already dark.
- The flashlight's battery lasts 5 minutes, because it is essential now. Its fix for brightness up close stays.
- Screen brightness settings must not make the dark visible, so black has to be real black. Check that.
- Show the owner screenshots of the same room with power, without power, and with the flashlight.

### Charging means not looking behind you

- While charging, the player faces the station with both hands on it and can look only about 30 degrees to each
  side, never behind.
- Pressing a key or moving lets go at any moment. The player is free in under half a second and keeps the charge
  so far.
- The station's light is the only light: the flashlight is off while charging. The radio being charged can't
  be used.
- The station hums, and gets louder the longer somebody charges. Footsteps and breathing behind the player must
  still be heard clearly, in 3D.
- It then starts with E, no longer by standing there, so nobody is caught by walking past.

### New interface

- **First three styles, then one.** The owner gets three different styles as screenshots of the real game with
  the HUD on top and chooses one. Only then is it built, everywhere: HUD, menus, lobby, settings, results.
- **Style:** modern, minimal, cinematic. Thin clean lines, a lot of empty space, one good font, white with a
  red accent, amber only for warnings. No thick borders, bevels, glossy icons, big boxes or bright blue buttons.
- **One new icon set** as SVG, every line equally thick: radio, flashlight, health, stamina, medkit, drink,
  map, gun.
- **Almost empty when nothing happens.** Each element fades in when it changes and out again after a few
  seconds. Low battery and low health stay visible.
- **In the world where possible:** the player holds a real radio with a battery light, and a real flashlight.
- Smooth, short animations. Readable at 1080p and 1440p, with a setting for the size of the HUD.

## 3 Infected and injured workers

### All infected

- Original designs: infected facility workers. The server runs their thinking, health and damage.
  They find real paths around walls and doors.
- States: wander, investigate, chase, attack, stunned, dead. They start in other places every round.
- They use stairs. The heavy type is slow on them.
- They hear running, tools, generators, charging stations, shots, injured workers calling for help, and
  radios at either end: whoever talks and whoever listens. Louder carries further.
- They attack players, interrupt repairs, and damage or switch off systems. They can down and kill
  players (see Health). They can't reach items or open drawers.
- Each has a clear warning sound and a weakness that can be found in its own sector.

| Sector  | Uniform and behaviour                         |
| ------- | --------------------------------------------- |
| Power   | Electric shock; drains radio batteries nearby |
| Water   | Hides under water and grabs players           |
| Medical | Fast; goes for downed players first           |
| Storage | Slow and very strong; breaks barricades       |
| Labs    | Leaves toxic gas behind                       |
| Control | Switches off lights and locks doors           |

This is the base list. Runner, armoured, mimic and the boss are harder variants on later levels. They get
harder mainly through new behaviour and combinations of tasks, with only a little more health.

### Enemies hear the charging stations

The locked view comes earlier, with 2c.

- Charging is a noise that enemies walk towards. The first 5 seconds reach only rooms nearby. After 15 seconds
  it is the whole sector and the next one.
- Every station remembers how much it has been used in the level. Each use makes it attract enemies faster and
  from further away. This drops slowly once nobody has used it for 2 minutes.
- The danger shows on the station itself: a warning lamp goes from green to amber to red. Each colour also
  blinks in its own rhythm, because colours never stand alone.
- Enemies must really walk there from where they are. None ever appears behind a player.
- They don't always come from behind and don't arrive every time, so players can't predict it.
- A noise lure in another room can pull them away.
- The hum gets slightly quieter when an enemy is close, so players can hear it coming.

### Players against them

- Limited tools: melee, what the workbenches make, and traps with doors, steam and electricity. Ammunition
  and charges for tools are scarce.
- Teammates revive downed players (see Health). If everyone is down, the round is lost.
- Dead players watch their living teammates until the round is over. They can't use the radio, ping
  or affect the game, and talk only to other spectators.

### Health

- Every player has 100 health. The server decides it, and every hit.
- A small bar next to stamina. It fades out when health is full and is always visible below 100.
- Damage shows in other ways too: blood at the screen edges, a short hit sound and a small camera shake.
  Below 30: heartbeat, a slight limp and less colour. A setting reduces shake and blood.
- **Hits:** a normal infected takes about 25, a heavy one about 40, with about 1 second between two hits, so
  nobody dies instantly. Falls, gas, electricity and steam also hurt.
- **Healing:** health doesn't come back by itself. A medkit restores 60, the lift ride between levels 30.
- **Downed, not dead:** at 0 a player can still crawl slowly and call for help, but can't use items. After 45
  seconds without help they die and watch the others.
- The third time a player goes down in one level, they die immediately.
- Teammates' health is never on the screen. Up close it can be seen: limping, blood, and a short label when
  looking at them. Otherwise they have to say it on the radio.

| Reviving a teammate | Takes     | Comes back with |
| ------------------- | --------- | --------------- |
| Without a medkit    | 8 seconds | 25 health       |
| With a medkit       | 4 seconds | 60 health       |

### Searching

- Every drawer, cabinet, locker and toolbox can be opened. It takes about 1 second, makes a small noise, and
  stays open, so the team can see that it was searched.
- What is inside is random every round and decided by the server. About 1 in 3 has something. A client never
  receives the contents before it is opened.
- Items fit the place: medkits mostly in Medical, tools in Storage, drinks in offices. Clues, gun parts and
  bullets can be inside too.
- A required item is never somewhere without a hint.
- Each player carries at most 3 small items, and can drop them or hand them over.

**Medkit**

- Restores 60 health: to yourself in 4 seconds, to a teammate in 3, standing still. Being hit interrupts it
  without using it up. Reviving with one is faster and gives more health (see Health).
- It is the same item that saves an injured worker. There is always one in his sector at the start.
- 2 to 4 per level, depending on the number of players, fewer on later levels.

**Energy drink**

- Doubles the sprint bar for 30 seconds and fills it at once. Afterwards the bar refills more slowly for 15
  seconds. It doesn't stack.
- Opening the can makes a noise. 1 to 3 per level.

### Hiding

- Players can hide in tall lockers, big cabinets and under some desks, one player each. They look out through
  a narrow gap.
- Enemies that didn't see somebody go in lose them. If they saw it, they pull the player out.
- The radio, the flashlight and heavy breathing can give a hidden player away. Holding a key holds the breath
  for a few seconds.
- Sometimes an enemy searches a hiding spot nearby, more often on later levels, so hiding forever isn't safe.

### Handgun and workbenches

- **Four parts:** frame, barrel, slide and magazine. They are hidden in different sectors, in random places.
  Computers and injured workers can give clues.
- One part per player, dropped on death.
- Fitted together at a workbench in about 10 seconds. No crafting grid, and the game doesn't pause.
- One gun per level for up to 4 players, two for 5 to 8. It can be handed over, and only reaches the next
  level if somebody carries it into the lift.
- 6 to 8 bullets per level, found separately. Shots are loud and attract enemies.
- Basic infected die after 2 to 3 hits. Stronger types need their weakness first, and the gun alone can't
  kill the boss.
- **Optional:** every level must be possible without it.
- Workbenches also make a flare, a stun baton, a door barricade and a noise lure, from 2 parts each.
- The server decides about parts, bullets and hits.

### Injured workers

- They call for help, so players can find them. The calls attract enemies.
- They can't be carried and don't turn into infected.
- 1 to 3 per level in random places. His life timer, about 90 seconds, starts when a player first comes
  near. Workers nobody found never cost time.
- **Ask or save, never both.** Once he has been asked anything, he can't be saved.
- **Save:** with a medkit. There is always one in his sector at the start, 20 to 30 seconds away. Saving him
  adds 15 seconds to the level clock, but gives no information.
- **Ask** about the task, weapons, enemies, or another way. Each question costs 20 to 25 seconds of his
  life, so 2 or 3 answers at most. If a question kills him, the answer is cut short but still useful.
- **About 1 in 4 knows nothing.** He says so and dies immediately. There are uncertain hints before anyone
  asks: a visitor badge, the wrong uniform, or confused mumbling.
- What he knows depends on his job. He never lies, and his answers match the real places of the round.
- If he dies for any reason, the clock loses 30 seconds, but it never drops below 60. "+15" or "-30" shows
  to the whole team.
- Only players near him hear him or see the subtitles (English and Albanian).
- The server decides everything about him when the round starts. The level can be completed even if all of
  them die.

### To decide before milestone 3

- Can a downed player still use the radio? Until the owner decides: no, it counts as an item, and the call for
  help is a sound of the game that others hear in 3D, like the calls of the injured workers.

## 4 The full map

- One large facility with six sectors: Power, Water, Medical, Storage, Labs, Control. Each has its own
  look and landmark. Running across takes about 90 seconds, at most 400 m, and the lift is at most
  230 m from anywhere; shortcuts can be unlocked. No empty walking.
- Connected rooms with loops, shortcuts, vents, locked areas and hiding places. Which doors are locked and
  where things lie changes every round.
- Signs, and a map that has to be found. The sector plan is in [MILESTONE-2.md](MILESTONE-2.md).
- 60 fps on a normal laptop: instancing, culling, and loading only nearby areas.

### Stairs and floors

- 2 main floors, plus a small basement under Water. Not every sector needs both floors.
- At least 3 staircases in different parts of the map, so nobody can be trapped by one blocked route. A
  few ladders and vents are shortcuts.
- Some rooms are open between the floors, with balconies or metal grates, so players can see or drop
  items to someone below.
- Going up uses a bit more stamina while sprinting. Carrying a person or a heavy item is slower on stairs.
- Flooding fills the basement first, then rises. A blackout makes staircases very dark.
- Sound works between floors: footsteps above are muffled, metal stairs are loud, and it is clear whether
  a sound is above or below.
- Movement on stairs is smooth: no bouncing camera, getting stuck or sliding. A simple ramp is used for
  collision.
- Falling from a high place hurts, but never puts a player outside the map.
- Wall signs and the map show the floor, for example "B2 - Power, upper floor".
- The lift is reachable from both floors.

## 5 Levels

- The same facility in a worse state each time: new areas open, others flood or lose power, tasks get
  harder, new variants of the infected appear.
- The ride in the lift between levels is a short, safe break: it restores 30 health, and the team chooses one
  upgrade and votes on the way ahead (see Level choices).
- Later variants: runner, armoured, one that cuts the lights, a mimic that fakes intercom messages,
  and a final boss that needs teamwork.

### Level choices

- During the lift ride the players vote between 2 routes for the next level. They have 20 seconds. A
  tie is decided at random.
- Each route is a modifier on the same map, with one clear risk and one clear reward: flooded,
  blackout, gas, more infected, or less time.
- Voice is free during the ride, so the team can discuss it. The radio is not needed.
- Level 5 is always the same final level: there is no vote before it.
- The server checks that every route it offers can be completed.

### Evacuation lift

- It can be called only when the required tasks of the level are done.
- Calling it starts a 60-second arrival. The intercom announces it in every sector, an alarm sounds and
  lights guide players to it. The noise attracts enemies.
- When it arrives, the doors stay open for 15 seconds, with a visible countdown and beeps that speed
  up. Then they close and can't be held or reopened.
- Only players who are fully inside go to the next level. Downed players can be carried in.
- If nobody is inside when the doors close, it leaves empty and has to be called again, with another
  60-second wait.
- The level clock stops once the lift is called. From then on only the times of the lift count.
- The server decides the timer and who is inside. All times are set per level, so later levels can be
  shorter.

### Left behind

- Anyone alive outside is lost: a short death scene, then they watch their living teammates under the
  rules for dead players in milestone 3.
- They stay out until the run ends. If the whole team dies, everyone starts again from level 1.
- The next level scales its tasks, enemies and puzzles to the players still alive, so it can always be
  completed, even by one survivor.
- A player who disconnects while the doors are closing can reconnect only if their character was
  inside.

## Later: more maps

After the release, or once the first map has proven to be fun. **None are built now.** What counts until
then: because map layout, sectors, tasks, enemies and puzzles are separate data, a new map can be added
without rewriting the game.
