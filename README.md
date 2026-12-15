# Dhayam — தாயம்

The traditional Tamil dayakattai race game on the 7×7 board: play friends online (with voice chat and
draw-on-the-board), bots at five levels, mixed humans + bots, pass-and-play on one device, private rooms
with codes/links, and quick match. Also: save-and-resume, daily goals with free rewards, Pongal and
Deepavali board themes, local knockout tournaments, and Paramapadham (Tamil snakes and ladders). One
TypeScript rules engine is shared by the app, the bots and the server.

Rules, sources and every assumption we had to make: **[docs/RULES.md](docs/RULES.md)**.
Deploying with Firebase + Vercel, and building Android/iOS: **[docs/DEPLOY.md](docs/DEPLOY.md)**.

## What's in it

| Area | Where |
| --- | --- |
| Deterministic engine: board geometry, dayakattai, turn/entry/bonus/capture/safe/gate/finish rules, central `RulesConfig` | `src/engine` (`GameState`, `PlayerState`, `TokenState`, `DiceState`, `TurnState`; `legalMoves`/`isLegal` = move validator; `applyAction` = engine; `endGame` = win evaluator) |
| Bots: Beginner (random), Easy (greedy), Medium (cuts + safe squares), Hard (plans all pending throws, threat model), Expert (deeper plan, exact hit odds incl. bonus chains, hunts the leader) | `src/ai/bot.ts` |
| Server (Vercel function `api/game.ts`): verifies Firebase ID tokens, generates every throw (crypto RNG), validates every action with the shared engine inside a Firestore transaction, `seq` numbers against replays/double moves, bots and turn timers via `tick`, reconnect window, host migration, replace-with-bot, quick match with bot fill, rematch, chat, ratings, results, achievements | `server/logic.ts`, `api/game.ts` |
| Data: Firestore collections `dhayam_users` (+ `friends`, `history`), `dhayam_rooms` (+ `strokes`, `signals`), `dhayam_games` (+ `moves`), `dhayam_queue`, `dhayam_invites`; security rules let clients read only what they should and write only their heartbeat, drawings and voice signals | `firestore.rules` |
| Sign-in: Firebase Auth — guest (anonymous), Google, Apple; guests can link an account later | `src/ui/firebase.ts` |
| Ratings: pairwise multi-player Elo for people, separate bot rating; abandoned games unrated; weekly/monthly/all-time boards | `server/rating.ts`, `server/logic.ts` |
| Web/PWA app (React + SVG): board with hop-by-hop token animation, route preview, move targets, capture bursts, dayakattai throw animation, Saa Boo Three opening toss, turn timer ring, emoji/quick chat, voice (WebRTC), fading annotations, pass-device screen, pause, results with rating/XP/achievements, share | `src/ui`, `src/App.tsx` |
| Screens: splash, welcome/login, dashboard, friends room (create/join), lobby, bot setup, local setup, quick match, game, pause, result, profile, history, leaderboard (global/friends × weekly/monthly/all-time × people/bots), settings, how to play | `src/ui/screens.tsx` |
| Original synthesised audio: dice, steps, capture, finish, turn bell, victory, defeat, tanpura-drone music; sound and music toggle separately | `src/ui/sound.ts` |
| Save and resume: every bot / pass-and-play / tournament game autosaves after each move (`dhayam.savedGame`); Home shows **Continue game**; the pause menu has Save & exit or Quit. Online rooms resume on their own: the user doc remembers the room, and reopening the app within the reconnect window puts you back in your seat (bot autoplay stops when you return) | `src/ui/savegame.ts`, `LocalController` (`resume`, `onState`), `server/logic.ts` |
| Board themes: Classic rosewood, Sandalwood, Temple granite, Banana leaf, and two festival boards drawn in SVG — **Pongal kolam** (kaavi-red floor, rice-flour pulli kolam, the pongal paanai boiling over with a turmeric plant tied at the neck, purple sugarcane) and **Deepavali lights** (night sky, clay agal vilakku, flower rangoli). Festival boards are free during their season (Pongal 10–20 Jan, Deepavali 10 Oct–20 Nov), or unlock by level or daily goals | `src/ui/Festive.tsx`, `src/ui/store.ts` (`THEMES`, `themeOpen`) |
| Daily goals: three a day from a fixed pool (win, cut 3, bring 4 home, finish 2 games, throw a 12, plus board, Paramapadham, beat Hard/Expert), the same for everyone on a date; claim for XP; all three = bonus XP, streaks; first full day unlocks Pongal, three full days unlock Deepavali. Local XP raises your level for cosmetics (the higher of local and online level counts) | `src/ui/progress.ts`, `src/ui/DailyGoals.tsx` |
| Tournament: 4- or 8-player knockout of one-on-one games, any mix of you, friends on the device and bots; random draw; bot-vs-bot matches play out instantly with the real engine; the bracket saves on the device | `src/engine/tournament.ts`, `src/ui/TournamentScreen.tsx` |
| Paramapadham (பரமபதம்): 10×10 snakes-and-ladders mode using the same dayakattai; ladders are virtues and snakes vices (named in Tamil); 1 to enter, 1/5/6/12 throw again, exact 100 to win; 2–4 players, people or bots | `src/engine/paramapadham.ts`, `src/ui/Paramapadham.tsx` |
| Baniantree account: trophies (first win, first cut, all home, Expert beaten, four-player win, ten wins, online, party, tournament champion, Paramapadham, daily sweep, festival boards), total wins as best score, and a cloud save of counters + XP, unlocks and tournament/Paramapadham wins (merged by max on load). Silent when the SDK isn't there | `src/ui/baniantree.ts`, `index.html` |
| Mobile: Capacitor config for Android/iOS (same web build) | `capacitor.config.json` |

## Not included, on purpose

- **5–6 players.** Traditional Thaayam seats one player per side of the board — both the 7×7 square and
  the plus board have exactly four homes, and the sources give 2–4 players (4 often as two teams). A 5th
  or 6th seat would need an invented board, so the game stays at 2–4.
- **Clubs / hang-out rooms.** Not built; friends, invites and public rooms cover playing together.
- **Ads.** None.

## Run it locally

```bash
npm install
npm run dev        # web app on :5180 — bots and pass-and-play work with no setup
npm test           # engine, bots and server-logic tests
vercel dev         # web app + /api/game together (needs the env vars below in .env.local)
```

## Environment variables

See [.env.example](.env.example) and [docs/DEPLOY.md](docs/DEPLOY.md).

| Variable | Purpose |
| --- | --- |
| `VITE_FIREBASE_CONFIG` | Firebase web config as one-line JSON (public). Without it the app runs offline-only |
| `VITE_SIGNIN_PROVIDERS` | `google` or `google,apple` |
| `FIREBASE_SERVICE_ACCOUNT` | Service-account JSON (secret, server only) |
| `VITE_ICE_SERVERS` | Optional WebRTC ICE servers (TURN) for voice |
| `VITE_API_URL` | API base for the Android/iOS builds |

## Tests

`npm test` runs 42 tests. New in `src/engine/modes.test.ts`: a full 8-player tournament played to a
champion, bracket guards, a saved game JSON round-trip that finishes exactly like the original,
Paramapadham entry/bonus/ladder/snake/exact-100 rules and full random games, daily-goal picking,
claiming, the Pongal unlock and cloud merge, and festival-theme season windows. The original tests cover: board geometry (49-square route per side), dayakattai distribution, forged
faces, entry/bonus/turn flow, illegal and out-of-phase moves, cutting, safe squares, own-stacking, the
inner gate, exact finish and win, Saa Boo Three, complete 4-bot matches at every level, Expert vs
Beginner strength, client/server legal-move parity, room create/join/seat/kick/ban, host-only controls,
a full 2 humans + bot game with stale, out-of-turn and replayed actions, saved history/moves/ratings,
bots acting only when due, vs-bot rating, abandoning, turn-timer auto-play and away players, quick match
and bot fill, chat/voice limits, friend requests, and Elo.
