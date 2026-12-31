# Dhayam (தாயம்) — rules as implemented, sources and open questions

All rules live in one place: [`src/engine/rules.ts`](../src/engine/rules.ts). The client, the bots and
the server all import the same engine, so the same state always gives the same legal moves.

## A note on the name "Saa Boo Three"

The brief called the game "Dhayam – Saa Boo Three". **Saa Boo Three is not a board game.** It is the
Tamil playground hand toss (everyone shows palm or back of the hand; the odd one out is picked) used to
decide who goes first, who is "it", and so on ([Wikipedia: Saa Boo Three](https://en.wikipedia.org/wiki/Saa_Boo_Three)).
The app therefore treats the game as **Dhayam / Thayam on the 7×7 board**, and uses Saa Boo Three for its
real purpose: choosing the starting player (`turnOrder: 'saaBooThree'`, default).

## Reference image

No board image was attached to the brief. The board was built from the documented 7×7 Thayam layout
(homes at the middle of each side, crossed safe squares, centre goal). If your reference board differs —
especially which squares carry an ✕ — change `safeSquares` in `rules.ts`; the board, bots and server all
follow it. The route is generated in [`src/engine/board.ts`](../src/engine/board.ts).

## Sources consulted

| Tag | Source |
| --- | --- |
| PO | [playonlinedicegames.com — Thayam (Dayakattai) rules](https://www.playonlinedicegames.com/thayam) |
| DW | [Wikipedia — Dayakattai](https://en.wikipedia.org/wiki/Dayakattai) |
| BP | [Board and Pieces — Thayaam](https://sites.google.com/site/boardandpieces/list-of-games/thayaam) |
| CW | [Wikipedia — Chowka bhara](https://en.wikipedia.org/wiki/Chowka_bhara) (closely related Karnataka game) |
| SBT | [Wikipedia — Saa Boo Three](https://en.wikipedia.org/wiki/Saa_Boo_Three) |

No single source is a complete, authoritative rulebook, and families play differently. Where sources
agree, we follow them; where they disagree we picked the most common Tamil Nadu rule **and made it a
setting**. Each decision is listed below.

## Rules (defaults)

| Rule | Default | Basis | Configurable |
| --- | --- | --- | --- |
| Board | 7×7 grid; four homes at the middle of each side; centre is the goal | PO, BP | — |
| Players | 2–4; with 2 players they sit opposite (5–6 only on the Big table, see below) | PO | room seats |
| Tokens | 4 each | PO, BP, CW (DW mentions 6/8/12 in long formats) | `tokensPerPlayer` 2 / 4 / 6 |
| Throw | Two 4-sided dayakattai with faces 0,1,2,3; value = sum; two blanks = 12 → values 1–6 and 12 | PO, DW | `doubleBlankValue` |
| Entry | A **1 ("thayam")** or a **5** brings a token onto its home square | 1: PO, DW; 5: house rule | `entryValues` |
| Extra throws | 1, 5, 6 and 12 earn another throw; values accumulate and are then spent one by one on any tokens | PO, DW | `bonusValues` |
| Unusable throws | If no pending value can be used, the turn passes | DW, CW | — |
| Route | Outer ring anticlockwise → 2nd ring clockwise → 3rd ring clockwise → centre from the square on your own side (every square once, 49 steps) | PO/CW (anticlockwise outside, clockwise inside), confirmed by the owner's drawing; DW says clockwise | edit `board.ts` |
| Turn-in point | From the square **one behind your home**, through the **crossed corner** of the 2nd ring (7×7: a diagonal step along the ✕). There is no other way in | PO (where), house rule (crossed square) | — |
| Capture ("cut") | Land exactly on an opponent on a non-safe square → it returns to its yard | PO, DW, CW | — |
| Safe squares | The four homes + the four crossed corners of the 2nd ring (8 total, matching PO's count of 8) | PO ("8 safe places"), BP ("corners crossed in the next layer") | `safeSquares` |
| Sharing squares | Any tokens may share a safe square; your own tokens may not share a plain square | PO | `allowOwnStacking` |
| Inner gate | A player must cut at least once before any token may enter the inner rings | PO, CW | — (always on) |
| Before cutting | Tokens that reach the gate keep circling the outer ring | CW | `innerGate`: circle / block |
| Extra throw for a cut | Off | only CW grants it | `captureBonusThrow` |
| Finish | Exact throw needed to reach the centre | BP, CW, DW | `exactFinish` |
| Win | First to bring all tokens to the centre | PO, DW, CW | `playUntil`: first / all |
| Who starts | Saa Boo Three toss; then play passes anticlockwise | SBT | `turnOrder` |
| Draw | Not in any source. Optional safety valve only | — | `maxTurns` (0 = off) |

## Unresolved assumptions (please confirm with your family's rules)

1. **Safe-square positions.** PO says there are 8 but lists only the homes; BP mentions crossed corners of
   the second ring. We combined them. Some boards also cross the outer corners.
2. **Direction.** DW says clockwise; PO and CW say anticlockwise outside and clockwise inside. We use PO/CW.
3. **Third ring direction.** Settled: clockwise, like the second ring, from the owner's drawing (2026-12-31).
4. **Saa Boo Three tie-break with two players left.** SBT's text is unclear; we let the palm go first.
5. **Pairs/"twins".** BP and CW describe doubled tokens that move at half speed or block. These vary a lot
   and are **not implemented**; with `allowOwnStacking` on, own tokens simply share a square.
6. **Throw caps.** No source caps repeated bonus throws (e.g. three 12s), so there is no cap.
7. **Cowrie-shell variant** (BP/CW: 4 shells, values 1–4 and 8) is not offered, because the brief asked for
   the dayakattai game and the shell mapping differs between sources.

## Player count and the Big table (5–6 players)

Thaayam is played by 2–4 people, one per side (with four, sometimes as two teams). We found no source
for a traditional five- or six-player board: the sources above describe square boards (5×5, 7×7, and
larger odd sizes) and the four-armed cross, all with four homes. So the 7×7 and plus boards stay at 2–4.

For 5 or 6 players the app offers the **Big table**, labelled in the app as our own variant. It keeps the
7×7 board's structure and changes only the shape:

| | 7×7 square | Big table |
| --- | --- | --- |
| Board | 49 squares, 4 sides | 61 hexagonal squares (hexagon of radius 4), 6 sides |
| Homes | middle of each side | middle of each side |
| Outer ring | 24 squares, homes 6 apart | 24 squares, homes 4 apart |
| Route | outer ring anticlockwise → inner rings clockwise → centre (49 steps) | the same spiral: outer 24 anticlockwise, then 18, 12 and 6 clockwise, centre (61 steps) |
| Turn-in | from the square one behind home, through the crossed corner | the same |
| Safe squares | 4 homes + 4 corners of the 2nd ring | 6 homes + 6 corners of the 2nd ring |
| Seats | 2 opposite, 3, 4 | 2 opposite, 3 on alternate sides, 4, 5, 6 |

Every other rule (throws, entry on a 1 or 5, extra throws, cutting, the cut-before-going-inside gate, exact
finish, Saa Boo Three, house-rule switches) is unchanged. Each side's route is the same route turned 60°,
so every seat is equally far from the centre. With 5 players one home is left empty. Because the route
is 61 steps, a Big table game is longer than a 7×7 game.

## Paramapadham (separate mode)

Paramapadham (பரமபதம்) is the Tamil snakes-and-ladders board, traditionally played through the night of
Vaikunta Ekadasi; its ladders stand for virtues and its snakes for vices, and square 100 is Paramapadham,
the highest abode. Printed sheets differ, so the layout here is our own (7 ladders, 8 snakes, each named
in Tamil). House rules we picked, all in [`src/engine/paramapadham.ts`](../src/engine/paramapadham.ts):

- Throw the same two dayakattai (1–6, double blank = 12).
- A 1 (thayam) brings you onto square 1, as in Thaayam.
- 1, 5, 6 and 12 give another throw, as in Thaayam.
- You need the exact number to land on 100; a throw that would overshoot is lost.
- First to 100 wins.
