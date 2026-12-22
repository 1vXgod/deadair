# KOSGAMES — Complete Game Development Specification

## 1. Project vision

Build a complete online multiplayer social gaming platform called **KOSGAMES**, inspired by the reference game:

[https://mitropoly.onrender.com/?room=6F2J8](https://mitropoly.onrender.com/?room=6F2J8)

Do not simply clone its interface. Study its gameplay concept and improve the graphics, physics, UI, multiplayer experience, stability and amount of playable content.

The game should feel like a combination of:

- A 3D social hangout game.
- A multiplayer arcade.
- A virtual pub.
- A board-game collection.
- A childhood-games collection inspired by Kosovo and Albania.
- A party-game platform where friends can spend hours together.

**Branding:**

- Platform name: KOSGAMES.
- Monopoly-inspired game: SKENDER POLY.
- In-game currency: OJRO.
  - Loan provider inside SKENDER POLY: SAMI BABA.

The default experience should be fun, chaotic, social, polished and easy to understand.

## 2. Main 3D multiplayer world

Create a large shared 3D environment where players control their own characters.

The environment should contain:

1. Main central plaza.
2. PUB / BAR.
3. SKENDER POLY board-game area.
4. Bowling alley.
5. Billiards / pool room.
6. Arcade area.
7. Card-game tables.
8. Ping-pong area.
9. Mini-golf course.
10. Darts area.
11. Comedy stage.
12. Racing entrance.
13. Childhood games playground.
14. Private game rooms.

### Character controls

- WASD: Movement.
- Mouse: Camera control.
- Shift: Sprint.
- Space: Jump.
- E: Interact.
- F: Contextual interaction.
- C: Additional emote/action.
- Number keys: Emotes.

Support sitting, standing, walking, running, jumping, interacting with objects, entering games and using furniture.

### Character customization

Implement:

- Male and female adult characters.
- Different body types and proportions.
- Hairstyles.
- Clothing.
- Accessories.
- Shoes.
- Facial customization.
- Emotes and animations.
- Unlockable cosmetics.

Characters should have expressive animations and personality. Use attractive, funny and exaggerated cartoon aesthetics without sacrificing visual quality.

## 3. SKENDER POLY — Monopoly-inspired game

Create a complete multiplayer property-trading board game inspired by Monopoly.

The game should be named **SKENDER POLY**.

### Features

- Custom Kosovo/Albanian-inspired board.
- Buy properties.
- Upgrade properties.
- Houses and hotels.
- Rent collection.
- Auctions.
- Trading between players.
- Mortgages.
- Jail.
- Chance cards.
- Community cards.
- Bankruptcy.
- Turn management.
- Dice physics.
- Animated player tokens.
- Multiplayer support.
- Complete game rules.

Use OJRO as the currency.

### SAMI BABA — Loan system

Introduce an NPC called SAMI BABA.

If a player runs out of OJRO, they can request a loan from Sami Baba.

Features:

- Loan application.
- Loan amount.
- Repayment.
- Interest.
- Repayment deadlines.
- Debt tracking.
- Different loan conditions.
- Special funny dialogue and animations.

A player should not automatically become bankrupt just because they temporarily run out of money.

All financial calculations must be handled authoritatively by the server.

## 4. Complete minigame collection

Build a modular minigame system so additional games can be added without rewriting the entire platform.

### A. Sports and physical games

1. Bowling — realistic ball physics, pins, scoring and multiplayer matches.
2. Billiards — 8-ball, 9-ball and free-play modes.
3. Ping-pong — paddle physics, realistic ball bounces and scoring.
4. Darts — FIX AND IMPROVE the existing darts implementation. Accurate aiming, throwing physics, collision detection and proper scoring.
5. Mini Golf — multiple courses, obstacles, slopes and multiplayer competitions.
6. Jenga — realistic block physics and tower collapse.
7. Pinball — bumpers, flippers, multipliers and scoreboards.
8. Go-kart racing — Mario Kart-inspired gameplay, tracks, power-ups and multiplayer races.

### B. Card and casino games

1. Blackjack.
2. Texas Hold'em.
3. Poker variations.
4. UNO-inspired card game.
5. Crazy Eights.
6. Solitaire.
7. War.
8. Go Fish.
9. Okey.
10. Rummy.
11. Dominoes.
12. Other traditional card games.

Use virtual OJRO only. No real-money gambling.

### C. Kosovo and Albanian childhood games

These are a particularly important part of KOSGAMES.

**BZZZ**

A funny social game.

Rules:

- One player closes their eyes or wears a blindfold.
- Other players take turns delivering a harmless cartoon slap/tap animation.
- The blindfolded player must guess who did it.
- After the animation, the character performs a funny BZZZ sound effect.
- The character makes a peace-sign hand gesture.
- Award points for correct guesses.

Include funny sound effects, animations and reactions.

**PITPIDAK**

A traditional stick-throwing competition.

Rules:

- Each player receives a stick.
- Players throw it by striking it against the ground.
- The stick travels according to its angle, force and physics.
- The player whose stick travels the farthest wins.

Implement realistic ground collisions and distance measurement.

**KILIKERA**

A traditional marbles game.

Features:

- Different marble types.
- Realistic rolling and collision physics.
- Different playground surfaces.
- Multiplayer competitions.
- Different rules and challenges.
- Tournament leaderboard.

Add more traditional childhood games from Kosovo and Albania as the platform develops.

### D. Party and social games

1. Truth or Dare.
2. Never Have I Ever.
3. Would You Rather?
4. Charades.
5. Pictionary.
6. Word guessing.
7. Trivia.
8. Wordle-inspired game.
9. Guess the song.
10. Guess the movie.
11. Mafia / Werewolf.
12. Hide and Seek.
13. Prop Hunt.
14. Rock Paper Scissors.
15. Reaction-time competitions.
16. Memory games.
17. Stand-up Comedy.

**Truth or Dare:**

- Random questions.
- Random dares.
- Custom questions.
- Friends-only settings.
- Optional adult-oriented question packs.

**Prop Hunt:**

- Players hide by transforming into objects.
- Other players search for them.
- Timers, scoring and multiple maps.
- Only accessible inside private rooms, not the main public world.

**Wordle:**

- Daily challenges.
- Multiplayer races.
- Leaderboards.
- Word categories.
- Albanian and English support.

### E. Stand-up comedy

Create a comedy stage with a microphone, audience seating and reactions.

Gameplay:

- Players take turns performing jokes.
- The audience votes through reactions.
- If people dislike the joke, they throw tomatoes.
- If they enjoy the performance, they throw funny plastic novelty props as exaggerated cartoon rewards.
- Track audience reactions.
- Award OJRO for successful performances.
- Add a comedy leaderboard.

Allow players to submit their own jokes with moderation and appropriate content controls.

## 5. Pub / BAR

Create a fully interactive pub inspired by the reference.

Features:

- Bar counter.
- Bartender NPC.
- Tables and chairs.
- Drinks menu.
- Social interaction.
- Music.
- Dance animations.
- Emotes.
- Voice chat.
- Mini-games inside the pub.

### Drunk effect

Drinking should create an increasingly exaggerated drunk effect.

For example:

- First drink: Slight camera distortion.
- Second drink: Character becomes less coordinated.
- Third drink: Camera becomes unstable.
- More drinks: Exaggerated walking, stumbling and funny animations.

Implement this as a temporary visual/gameplay effect, not a control-breaking mechanic.

Include a toggle for motion-sensitive players.

## 6. Hide and Seek / Prop Hunt private-room mode

Create private rooms where the host can activate special game modes.

These should include:

- Hide and Seek.
- Prop Hunt.
- Custom maps.
- Round timers.
- Team selection.
- Spectator mode.
- Scoreboards.

These modes should not be accessible in public-world areas.

## 7. Multiplayer and room system

Online multiplayer is essential.

Players must be able to play together from different computers.

Features:

- Create account.
- Log in.
- Create a room.
- Join using a room code.
- Invite friends.
- Public rooms.
- Private rooms.
- Room password.
- Room capacity settings.
- Player list.
- Ready system.
- Host permissions.
- Kick and mute.
- Reconnection after disconnecting.
- Room persistence where appropriate.

Use the reference room code `6F2J8` only as an example of the room-code experience. Do not assume access to its original backend or source code.

Support proximity voice chat, push-to-talk, text chat and player mute/block controls.

Design the multiplayer architecture to support 20 players per room initially, with the ability to scale.

## 8. Leaderboards and progression

Every minigame must have its own leaderboard.

Include:

- Daily leaderboard.
- Weekly leaderboard.
- All-time leaderboard.
- Friends leaderboard.
- Room leaderboard.
- Tournament rankings.

Track:

- Wins.
- Losses.
- Best scores.
- Highest streaks.
- Total games played.
- Achievements.
- Playtime.
- OJRO earned through legitimate gameplay.

Create a global KOSGAMES player profile.

## 9. Authentication and database

Implement a proper authentication system.

Features:

- Registration.
- Login.
- Logout.
- Password hashing.
- Email verification.
- Password reset.
- User profiles.
- Avatar customization.
- Persistent statistics.
- Friends list.
- Achievements.
- Leaderboard records.
- Saved settings.
- Game history.

Use PostgreSQL as the main database.

Create a properly structured schema with relationships, migrations and indexes.

Never store passwords in plain text.

Use server-side authorization and validation. Never trust the client for currency, scores, game outcomes or inventory changes.

## 10. Graphics, physics and audio

Visual quality is a major priority.

The game should look like a polished commercial indie multiplayer game rather than a basic browser prototype.

### Graphics

- High-quality 3D models.
- Consistent art direction.
- Professional lighting.
- Shadows.
- Ambient occlusion where affordable.
- Reflections where appropriate.
- Attractive materials.
- Detailed environments.
- Smooth animations.
- Character expressions.
- Particle effects.
- Quality UI animations.
- Optimized textures.

### Physics

Improve:

- Character movement.
- Collision detection.
- Ball physics.
- Dice physics.
- Bowling pins.
- Pool balls.
- Marbles.
- Jenga blocks.
- Kart handling.
- Darts.
- Mini-golf balls.

Physics must be consistent and deterministic enough for competitive multiplayer gameplay.

### Audio

Add:

- Ambient room sounds.
- Footsteps.
- Game-specific sound effects.
- Character reactions.
- Pub atmosphere.
- Music.
- UI sounds.
- Voice chat.
- BZZZ sound effects.
- Funny reactions and emotes.

Use original or properly licensed assets.

## 11. Suggested technology architecture

First inspect the existing repository and identify its current stack before making technology decisions.

If starting from scratch, consider:

- Frontend: React / Next.js / TypeScript.
- 3D engine: Three.js with React Three Fiber, or Babylon.js.
- Physics: Rapier.
- Multiplayer: Colyseus or an equivalent authoritative multiplayer server.
- Backend: Node.js / TypeScript.
- Database: PostgreSQL.
- ORM: Prisma or Drizzle.
- Authentication: Auth.js or Clerk.
- Realtime communication: WebSockets.
- Voice: WebRTC with an appropriate voice infrastructure.
- Asset storage: S3-compatible storage.
- Deployment: A suitable persistent Node.js server and managed PostgreSQL.

Do not choose a technology simply because it is popular. Select the architecture that can reliably support a realtime multiplayer 3D world and many independent minigames.

## 12. Interface and design

The UI must feel professional and modern.

Create:

- Login screen.
- Registration screen.
- Main menu.
- Character selection.
- Character customization.
- World selection.
- Room browser.
- Private room creation.
- Friends panel.
- In-game settings.
- Game selection menu.
- Player profile.
- Leaderboards.
- Inventory.
- Achievements.

Avoid cluttered interfaces.

Use polished typography, consistent spacing, smooth transitions and readable menus.

The game world should remain the focus. HUD elements should not cover important gameplay.

## 13. Technical quality requirements

No fake features.

No buttons that do nothing.

No simulated multiplayer pretending to be real multiplayer.

No local-only leaderboard presented as global.

No client-authoritative currency.

No placeholder authentication presented as complete.

No broken physics.

No broken game interactions.

No duplicate accounts.

No lost game progress after reconnecting.

No exploitable game outcomes.

Implement:

- Unit tests.
- Integration tests.
- Multiplayer tests.
- Database tests.
- Game-rule tests.
- Authentication tests.
- Reconnection tests.
- Performance tests.

Make sure the project builds successfully after every major milestone.

## 14. Development roadmap

Do not attempt to implement all games in one massive untested change.

Build the platform in milestones.

**Milestone 1 — Foundation**

- Repository inspection.
- Architecture.
- Authentication.
- Database.
- User profiles.
- Main menu.
- Basic 3D world.

**Milestone 2 — Multiplayer**

- Real-time player movement.
- Room creation.
- Room codes.
- Player synchronization.
- Chat.
- Voice chat.
- Reconnection.

**Milestone 3 — Social World**

- Pub.
- Character customization.
- Interactions.
- Emotes.
- Music.
- Social systems.

**Milestone 4 — First Games**

- SKENDER POLY.
- Blackjack.
- Billiards.
- Darts.
- Bowling.
- Leaderboards.

**Milestone 5 — Childhood Games**

- BZZZ.
- PITPIDAK.
- KILIKERA.
- Jenga.
- Ping-pong.
- Additional traditional games.

**Milestone 6 — Party Games**

- Truth or Dare.
- Wordle.
- Trivia.
- Charades.
- Mafia.
- Hide and Seek.
- Prop Hunt.

**Milestone 7 — Advanced Games**

- Mini Golf.
- Pinball.
- Go-karts.
- Stand-up Comedy.
- Additional card games.

**Milestone 8 — Polish and Release**

- Graphics optimization.
- Physics improvements.
- Sound design.
- Security review.
- Multiplayer load testing.
- Browser compatibility.
- Deployment.
- Production monitoring.

## 15. Important instructions to Claude Code

Before writing code:

1. Inspect the entire existing project, if one exists.
2. Inspect the reference website and document its visible mechanics and design.
3. Identify what can be improved and what should be redesigned.
4. Propose the architecture and folder structure.
5. Create a detailed implementation plan.
6. Identify infrastructure and deployment requirements.
7. Identify risks and dependencies.

Then start implementation milestone by milestone.

Do not stop after producing a plan. Once the architecture and first milestone are agreed upon, actually build the project.

For every milestone:

- Implement the features.
- Run tests.
- Fix errors.
- Check browser functionality.
- Check multiplayer functionality.
- Update documentation.
- Record completed and remaining tasks.

Never mark an incomplete feature as completed.

**Final objective:**

KOSGAMES should become a complete online multiplayer gaming universe where friends can enter a shared 3D world, hang out in the pub, play SKENDER POLY using OJRO, borrow money from SAMI BABA, play childhood games from Kosovo and Albania, compete in sports and arcade games, and discover new games without ever leaving the platform.

Build it as a real, maintainable, expandable product — not a collection of disconnected prototypes.
