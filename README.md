# Dhayam — தாயம்

The traditional Tamil dayakattai race game on the 7×7 board: play friends online (with voice chat and
draw-on-the-board), bots at five levels, mixed humans + bots, pass-and-play on one device, private rooms
with codes/links, and quick match. One TypeScript rules engine is shared by the app, the bots and the
server.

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
| Mobile: Capacitor config for Android/iOS (same web build) | `capacitor.config.json` |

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

`npm test` runs 28 tests: board geometry (49-square route per side), dayakattai distribution, forged
faces, entry/bonus/turn flow, illegal and out-of-phase moves, cutting, safe squares, own-stacking, the
inner gate, exact finish and win, Saa Boo Three, complete 4-bot matches at every level, Expert vs
Beginner strength, client/server legal-move parity, room create/join/seat/kick/ban, host-only controls,
a full 2 humans + bot game with stale, out-of-turn and replayed actions, saved history/moves/ratings,
bots acting only when due, vs-bot rating, abandoning, turn-timer auto-play and away players, quick match
and bot fill, chat/voice limits, friend requests, and Elo.
