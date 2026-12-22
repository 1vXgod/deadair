# Milestone 2: sector plan, split tasks and puzzles

Approved by the owner on 22 December 2026. **Part 2a, the two floors and the staircase, is built.** Part 2b,
the teamwork, starts once the owner has tested 2a. The rules behind it are in [PLAN.md](PLAN.md). All values go
into `packages/shared/src/game/balance.ts` and are easy to change.

1. [Sector plan](#1-sector-plan)
2. [Five split tasks](#2-five-split-tasks)
3. [Three puzzles with solutions](#3-three-puzzles-with-solutions)
4. [What milestone 2 builds](#4-what-milestone-2-builds)
5. [What changes in today's game](#5-what-changes-in-todays-game)
6. [Open points](#6-open-points)

## 1 Sector plan

![Plan of the upper floor, the lower floor and the basement](sector-plan.svg)

Every sector has a letter and a colour, every floor a number: 0 basement, 1 lower floor, 2 upper floor.
Together they are the name on every sign: "B2 - Power, upper floor".

The lift hall in the middle stays as it is today and gets a balcony one floor up. It belongs to no sector and
has green signs without a letter. Six sectors lie around it.

| Sector    | Colour     | Floors                    | Look                             | Landmark                                               | Rooms                                                                                                            |
| --------- | ---------- | ------------------------- | -------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| A Control | Blue       | 2                         | Dark blue, glowing monitors      | Wall of screens, with a glass front over the lift hall | Control room, comms room, server room, archive                                                                   |
| B Power   | Yellow     | 1 and 2                   | Warm yellow light, copper, cable | Generator G-01, two floors high                        | Generator hall, transformer room, battery room, workshop. Upstairs: relay gallery, switch room, shift office     |
| C Water   | Light blue | 1 and 0                   | Wet blue-green tiles, pipes      | Two big filter tanks                                   | Filter hall, treatment, valve gallery, pump office. Basement: pump pit, cistern                                  |
| D Medical | Green      | 2                         | Mint tiles, white light          | The operating lamp, still switched on                  | Reception, X-ray room, ward, operating theatre, pharmacy                                                         |
| E Storage | Orange     | 1, its hall 2 floors high | Orange lamps, high racks         | Bridge crane with a hanging container                  | High-bay hall, loading dock, cold store, tool cage. Upstairs only the crane bridge, which joins Medical and Labs |
| F Labs    | Pink       | 1 and 2                   | White and violet, a lot of glass | Glass growth tank through both floors                  | Decontamination, wet lab, gas store. Upstairs: observation, dry lab, specimen archive                            |

### Stairs, ladders and ducts

| Staircase       | Where                       | Joins   | Character                        |
| --------------- | --------------------------- | ------- | -------------------------------- |
| S1 Lift stairs  | Right in front of the lift  | 1, 2    | Wide, steel                      |
| S2 Power stairs | East end of Power           | 1, 2    | Metal, loud                      |
| S3 Labs stairs  | North-west corner of Labs   | 1, 2    | Concrete, closed in, the darkest |
| S4 Water stairs | South, below the X-ray room | 0, 1, 2 | Concrete                         |

- **Ladders, always open:** L1 storage hall to crane bridge, L2 cistern to valve gallery (the second way out
  of the basement), L3 generator hall to relay gallery, L4 pump office to linen corridor.
- **Shortcuts to unlock:** the air ducts V1 (generator hall to server room) and V2 (cold store to operating
  theatre), and four doors: cable bridge, glass corridor, goods corridor, service passage. Which ones start
  locked changes every round.
- **Nobody can be trapped.** Calculated for every single case: with any one staircase, room or door
  blocked, everyone still reaches the lift. Only the lift's own door has no way round it. Whoever carries
  something can't climb out of the basement, so the Water stairs are never blocked for good.

### Open between the floors

Lift hall and its balcony, generator hall and relay gallery, wet lab and dry lab, storage hall and crane
bridge, filter hall and pump pit (through grates in the floor). People there can see and hear each other
and drop items to someone below.

### Rules for stairs and floors

| What                  | Value                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| One floor             | 5 m high (basement 4.5 m), about 15 m of steps, about 4 seconds                                      |
| Going up              | 15% slower; sprinting uses 1.5 times the stamina                                                     |
| Carrying on stairs    | 30% slower. No ladders and no ducts with full hands                                                  |
| Ladders, ducts        | 1.6 m/s and 1.8 m/s. The infected can't use them                                                     |
| Falling               | Hurts from 3 m on: 4 seconds of limping, and damage once there is health (milestone 3)               |
| Never outside the map | There is floor under every opening. Whoever still falls out is put back where they last stood safely |
| Flood                 | The basement fills first, then the lower floor. The upper floor always stays dry                     |
| Blackout              | Staircases become darker than the rooms                                                              |
| Sound from above      | Dull and heavy, like steps on your ceiling                                                           |
| Sound from below      | Thin, with an echo. Metal stairs carry half as far again as a normal floor                           |
| Signs                 | At every doorway and staircase: "B2 - Power, upper floor", "B2 - Energjia, kati i sipërm"            |

Collision on stairs is one smooth ramp. The steps are only seen, so nothing can bounce or get stuck.

### Crossing and lift times, worked out again

With the real running and stamina rules, from the farthest corner of one room to the farthest corner of the
other, including stairs. Opening doors comes on top, about a second each.

| Way                                                          | Length | Sprint key held | Out of breath at the start | Walking |
| ------------------------------------------------------------ | ------ | --------------- | -------------------------- | ------- |
| Longest way, shortcuts locked: battery room to loading dock  | 326 m  | 71 s            | 74 s                       | 82 s    |
| Longest way, shortcuts open: specimen archive to pump office | 294 m  | 64 s            | 66 s                       | 73 s    |
| To the lift from the lower floor: cold store                 | 229 m  | 49 s            | 53 s                       | 57 s    |
| To the lift from the upper floor: specimen archive           | 197 m  | 41 s            | 45 s                       | 49 s    |
| To the lift from the basement: cistern                       | 144 m  | 31 s            | 33 s                       | 37 s    |
| To the lift with the Lift stairs blocked: observation        | 256 m  | 57 s            | 60 s                       | 66 s    |
| Carrying something from the cold store to the lift           | 229 m  |                 |                            | 57 s    |

- With about nine doors on the longest way, crossing takes **80 to 90 seconds**, as planned.
- **The lift keeps 60 seconds plus 15 with open doors.** Everyone who leaves at once arrives in time, on
  both floors. It only gets tight for someone who walks all the way while the Lift stairs are blocked.

## 2 Five split tasks

Tasks 1 to 3 come with milestone 2, tasks 4 and 5 with the full map. In all of them the problem is in one
sector and the answer in another. Without a radio every one can still be done by walking, only slower. With
3 or 4 players two tasks run at once, with 5 to 8 players three.

### Task 1: Cold start (Power and Water)

- **Problem:** generator G-01 is dead. It needs the spare fuse, as today, and then the right settings for
  fuel, cooling and start button.
- **Answer:** the manual hangs in the pump office in Water. Which rule counts depends on what the machine
  shows: cables, serial number, temperature.
- **By radio:** one describes the machine, the other finds the rules that fit.
- **On foot:** look at the machine, walk to the manual, walk back. 72 m each way, 14 to 18 seconds.
- **Wrong:** a loud bang, 5% more water as today, and the starter is locked for 10 seconds.
- **New every round:** what the machine shows, the rules, where the manual hangs, where the fuse lies. The
  fuse can also lie upstairs, so someone has to carry it down the stairs.
- Puzzle A below.

### Task 2: Balance the pressure (Water and Power, at the same moment)

- **Problem:** the pumps only start at the right pressure. The valve wheel is in the pump room in Water. Its
  only gauge hangs in the switch room in Power, one floor up.
- **Answer:** the right range is in the computer in the shift office.
- **By radio:** one turns the wheel, the other calls out the needle. When it is right, both hold for 5
  seconds: one the wheel, the other the pump switch below the gauge.
- **On foot:** the needle stays where it is, so turn, walk up and look: 99 m, 20 to 25 seconds. For the last
  step both agree on a time. Both rooms have a wall clock.
- **Only one player left:** the valve wheel gets a lever that locks it for 35 seconds. That is enough to run or
  walk up to the pump switch (20 to 25 seconds) and hold it alone.
- **Wrong,** if both hold at the wrong pressure: too high and a pipe bursts, loud, with 5% more water. Too low
  and the pumps stall, and both start again.
- **New every round:** the range, where the needle starts, which way the wheel turns.

### Task 3: Reset the relays (Power and Water)

- **Problem:** the relay board in the switch room has three rows of four symbols. One cable per row has to
  join two of them.
- **Answer:** a wall in the pump room shows all symbols. Two belong together if they are neighbours there.
- **By radio:** describe symbols that look alike, such as a circle with its left or its right half filled.
- **On foot:** remember the three rows, walk to the wall, walk back. 99 m each way.
- **Wrong:** the breaker trips. 15 seconds less on the clock, new rows, and if the power is on, it goes off in
  Power for 10 seconds, the computer included.
- **New every round:** the wall, the rows, which room the wall is in.
- Puzzle B below.

### Task 4: The medicine store (Medical, Storage, Labs, Water)

- **Problem:** the lift stays sealed until the team has been disinfected. The chemical for that is in the
  pharmacy, behind a lock with four digits.
- **Answer:** four coloured digits in three sectors, one of them under water in the pump pit until it has been
  pumped out. The order of the colours is on the shift plan in the reception.
- **Example:** blue 6 on a crate in Storage, red 2 on a gas bottle in Labs, white 9 on the wall of the pump
  pit, yellow 4 in the container on the crane. The shift plan says white, blue, yellow, red. The code is
  **9642**.
- **Colours:** each colour also has its symbol, next to the digit and on the shift plan: blue circle, red
  triangle, white diamond, yellow square.
- **On foot:** collect the digits and take them along.
- **Wrong:** an alarm, 15 seconds less on the clock, and the lock stays shut for 20 seconds.
- **New every round:** digits, colours, places, and where the order is written.

### Task 5: Clear the gas (Labs and Control, at the same moment)

- **Problem:** gas blocks a corridor. The fans start in Control, with a code.
- **Answer:** the code is written on a wall in the wet lab in luminous paint. It can only be read in complete
  darkness, with every flashlight off. The light switch for Labs is in Control and springs back, so
  somebody has to hold it down while somebody else reads.
- **By radio:** "Light off." "Reading." Then the code goes back to Control.
- **On foot:** agree on a time by the wall clocks, then carry the code over: 184 m, 39 to 46 seconds.
- **Only one player left:** a lever keeps the light off for 40 seconds. The way from Control takes about as
  long, so this lever is at the entrance to Labs.
- **Wrong:** the fans push the gas into the next room for 20 seconds.
- **New every round:** the code, the wall, and which corridor is blocked.

## 3 Three puzzles with solutions

All three have exactly one answer, checked with a small program. They use numbers, colours and symbols, and
all sentences exist in English and Albanian. Every colour also has its own symbol or label (red triangle, yellow
square, blue circle, and so on), so nobody has to tell red from green. Players never receive an answer: the server only tells them whether they were right.

### Puzzle A: the manual and the machine

**G-01 shows** (Power):

- five cables from left to right: red, blue, red, yellow, black
- serial number 7352
- temperature 74 °C

**To set:** fuel valve 1 to 6, cooling open or shut, start button green, white or red.

**The manual says** (Water):

1. Fuel valve: count the red cables and add 1.
2. Cooling: above 60 °C open it, otherwise leave it shut.
3. Start button: green if the serial number ends in an even digit, white if it ends in an odd one. But if a
   yellow cable is right next to a black one, always press red.

**Solution: valve 3, cooling open, red button.**

- Two red cables, plus 1, is 3.
- 74 is more than 60, so the cooling is open.
- 7352 ends in an even digit, so the button would be green. But yellow is right next to black, so it is red.

There are 36 combinations. Trying them all would flood the facility first. A new round takes other cables,
numbers and 3 of about 12 kinds of rules.

### Puzzle B: the neighbours

![The wall with 16 symbols, the relay board with three rows, and the solution](puzzle-symbols.svg)

**The plate on the board says:** "Connect what touches on the wall." Touching means side by side or one above
the other, not diagonally.

**Solution:**

| Row | Connect                                              | Why                                        |
| --- | ---------------------------------------------------- | ------------------------------------------ |
| 1   | Circle filled on the left, and the X                 | Side by side in the second row of the wall |
| 2   | Circle filled at the top, and the square in a square | Side by side in the fourth row of the wall |
| 3   | Sun, and the circle filled at the bottom             | Side by side in the third row of the wall  |

In every row only this one pair touches. The board checks all three cables together and doesn't say which one
is wrong, so a guess is right once in 216 times.

### Puzzle C: the locked computer

**The screen in the shift office** (Power, upstairs) says: "User: ELIRA KODRA. Password hint: my locker, then
the year I started."

**In the pump office** (Water):

- three lockers: 14 A. KODRA, 27 E. KODRA, 31 B. DERVISHI
- the staff board: "A. KODRA, electrician, since 2009. E. KODRA, pump technician, since 2011. B. DERVISHI,
  pump technician, since 2015."

**Solution: 272011.** Elira is E. Kodra, not A. Kodra: locker 27, since 2011.

**Inside** are seven short files. Six tell the story of the shift. In the recycle bin lies a deleted email:
"The plate at the gauge has rusted away again. Below 62 the pumps stall, above 68 the old pipes burst. Keep it
in between." That is the range for task 2: **62 to 68.**

- Wrong three times: the computer beeps and stays locked for 30 seconds.
- It needs power, so G-01 comes first. The password can be found before that.
- A new round takes other people, lockers, years, hints and files.

## 4 What milestone 2 builds

![The test map: today's rooms, and the new ones on two floors](milestone-2-map.svg)

| Way (middle of the rooms)   | Shaft locked            | Shaft open             |
| --------------------------- | ----------------------- | ---------------------- |
| Shift office to pump office | 119 m, 24 to 30 seconds | 29 m, 12 to 13 seconds |
| Switch room to pump room    | 99 m, 20 to 25 seconds  | 63 m, 17 to 22 seconds |
| Generator to pump office    | 72 m, 14 to 18 seconds  | the same               |
| Farthest corner to the lift | 96 m, 19 to 24 seconds  | the same               |

**Part 2a: two floors (built)**

- The generator hall becomes two floors high. New: relay gallery (a metal grate), switch room, shift office,
  the Power stairs, the pump office and the service shaft.
- The service shaft is a ladder from the shift office to the pump office. Its hatch is bolted on the inside:
  whoever climbs down opens it, and it stays open for that round. 2b adds a code lock on the outside.
- Smooth stairs, sound between floors, falling, and the server's movement checks, all able to tell the floors
  apart. Tested with bots, and with three browsers, one of them on a bad connection.
- Signs at every doorway and staircase. Today's control room is on the lower floor, so it is A1 for now.
- The fuse and the start-up sheet can already lie in the new rooms. Each switch colour has its symbol.
- Pushed on its own, so movement, sound and connection can be tried early. Then work stops until the owner has
  tested it.

**Part 2b: teamwork**

- Tasks 1 to 3 with puzzles A to C, different every round: a seed made and logged by the server, the last
  attempts remembered, and proof before the start that the round can be completed. All three are needed: 1 and
  3 are open from the start, 2 follows once G-01 runs.
- One computer, as in puzzle C.
- One injured worker, in one of six places in Power or Water: a pump technician or an electrician. Two
  questions: one number for a task, or the code of the service shaft. Or save him with the medicine in the
  same sector. +15 or -30 seconds, shown to everyone. He calls for help, so players can find him. The same
  clues exist elsewhere, so the round can be completed if he dies.
- A hint over the intercom after 3 minutes without progress. It costs 15 seconds.
- Rounds need at least 3 players. **Practice mode** is for learning alone: no clock, no flood, and
  a stand-in holds the second switch. **Development mode with bots** is for testing alone: bots
  that walk, take the stairs, and hold a valve or a switch when told. It is not part of a public build.

**Not yet:** enemies, health, the other sectors, more workers, and the lift with its countdown.

## 5 What changes in today's game

- **Generator:** today's start-up sheet with four switches stays, as one of two ways to start it. The other
  one is puzzle A.
- **Pumps:** valve and switch are in the same room today. The switch moves upstairs to the switch room.
- **One player alone** can start the pumps today, with a longer time window. That exception goes; practice
  mode replaces it, and the slower version when only one player is left.
- **Fewer than 3 players** can start a round today. From 2b on they can't.
- **The lift** needs power and pumps today. From 2b on it also needs the relays. The switch in the control
  room stays.
- **Round time:** 6 minutes today, 8 minutes as the new default, because there is more to do. The
  host can still choose.

Nothing else is removed.

## 6 Open points

- Level choices: which reward belongs to which risk. Needed before milestone 5.
