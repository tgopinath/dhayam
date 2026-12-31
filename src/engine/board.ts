/**
 * 7×7 Dhayam board geometry.
 *
 * Rows 0..6 top→bottom, cols 0..6 left→right. Home squares sit at the middle of each side.
 * Side 0 = bottom (6,3), 1 = right (3,6), 2 = top (0,3), 3 = left (3,0).
 *
 * Route for side 0 (others are the same route rotated 90° anticlockwise per side):
 *   steps 0–23  outer ring, anticlockwise, starting on home (6,3) and ending at (6,2), one behind home
 *   steps 24–39 second ring, clockwise, entered through its crossed corner: (6,2) → (5,1), a diagonal
 *               step along the ✕. The crossed square is the only way in from the outer ring.
 *   steps 40–47 third ring, clockwise too, entered from (5,2) → (4,2) and ending at (4,3), just below the centre
 *   step 48     centre (3,3) — home/goal ("pazham")
 * The route visits all 49 squares exactly once: anticlockwise outside, clockwise inside.
 */

export const N = 7;
export const CENTER: Cell = [3, 3];
export const OUTER_LEN = 24;
export const PATH_LEN = 49; // steps 0..48
export const FINISH_STEP = 48;
export type Cell = [number, number];

function ring(k: number, start: Cell, dir: 'cw' | 'ccw'): Cell[] {
  // perimeter of square ring k (rows/cols k..N-1-k), walking from `start`
  const lo = k, hi = N - 1 - k;
  const cells: Cell[] = [];
  // clockwise listing from top-left
  for (let c = lo; c <= hi; c++) cells.push([lo, c]);
  for (let r = lo + 1; r <= hi; r++) cells.push([r, hi]);
  for (let c = hi - 1; c >= lo; c--) cells.push([hi, c]);
  for (let r = hi - 1; r > lo; r--) cells.push([r, lo]);
  const ordered = dir === 'cw' ? cells : [cells[0], ...cells.slice(1).reverse()];
  const i = ordered.findIndex(([r, c]) => r === start[0] && c === start[1]);
  return [...ordered.slice(i), ...ordered.slice(0, i)];
}

const BASE_PATH: Cell[] = [
  ...ring(0, [6, 3], 'ccw'),
  ...ring(1, [5, 1], 'cw'),
  ...ring(2, [4, 2], 'cw'),
  CENTER,
];

/** Rotate a cell 90° anticlockwise on screen (bottom side → right side). */
export function rotate([r, c]: Cell, times: number): Cell {
  let cell: Cell = [r, c];
  for (let t = 0; t < ((times % 4) + 4) % 4; t++) cell = [N - 1 - cell[1], cell[0]];
  return cell;
}

export const PATHS: Cell[][] = [0, 1, 2, 3].map((side) => BASE_PATH.map((cell) => rotate(cell, side)));

/* ---------------- Plus (cross) board ----------------
 *
 * A 13×13 grid with four arms (3 wide, 5 long) around a 3×3 centre block.
 * Side 0's arm is the bottom one; its home is the tip of the arm's middle lane (12,6).
 *   steps 0–43  the outer track, anticlockwise round the whole cross, ending at (12,5), one behind home
 *   steps 44–47 up the arm's own middle lane (11,6) → (8,6)
 *   step 48     centre (6,6) — the goal
 * Same 49-step length as the 7×7 board, so finishing and scoring work the same way.
 */

export type BoardKind = 'square' | 'plus' | 'hex';

const PL = 5; // arm length
const PG = 2 * PL + 3; // 13
const PLUS_CENTER: Cell = [PL + 1, PL + 1];

function plusBasePath(): Cell[] {
  const a = PL, b = PL + 1, c2 = PL + 2, e = PG - 1; // 5, 6, 7, 12
  const run = (from: Cell, dr: number, dc: number, n: number): Cell[] => Array.from({ length: n }, (_, i) => [from[0] + dr * i, from[1] + dc * i] as Cell);
  return [
    [e, b], [e, c2],
    ...run([e - 1, c2], -1, 0, PL - 1), // up the bottom arm's right column
    ...run([c2, c2 + 1], 0, 1, PL), // right along the right arm's bottom row
    [b, e], [a, e],
    ...run([a, e - 1], 0, -1, PL - 1), // back along its top row
    ...run([a - 1, c2], -1, 0, PL), // up the top arm's right column
    [0, b], [0, a],
    ...run([1, a], 1, 0, PL - 1), // down its left column
    ...run([a, a - 1], 0, -1, PL), // left along the left arm's top row
    [b, 0], [c2, 0],
    ...run([c2, 1], 0, 1, PL - 1), // back along its bottom row
    ...run([c2 + 1, a], 1, 0, PL), // down the bottom arm's left column
    ...run([e - 1, b], -1, 0, PL - 1), // home lane
    PLUS_CENTER,
  ];
}

function rotateIn(size: number, [r, c]: Cell, times: number): Cell {
  let cell: Cell = [r, c];
  for (let t = 0; t < ((times % 4) + 4) % 4; t++) cell = [size - 1 - cell[1], cell[0]];
  return cell;
}

const PLUS_BASE = plusBasePath();
const PLUS_PATHS: Cell[][] = [0, 1, 2, 3].map((side) => PLUS_BASE.map((cell) => rotateIn(PG, cell, side)));

/* ---------------- Big table: six-home hexagon (our extension, not a traditional board) ----------------
 *
 * Traditional Thaayam boards are square (5×5, 7×7, 9×9) or the four-armed cross, with one home per
 * side, so they seat four. For 5–6 players we keep the 7×7 board's idea — a home at the middle of
 * every side and a spiral route, anticlockwise outside and clockwise inside — and draw
 * it on a hexagon of hexagonal cells, radius 4 (61 cells, 9 across). Six sides → six homes.
 *
 * Cells are stored as [r + 4, q + 4] in axial hex coordinates (pointy-top cells, flat top/bottom edge).
 * Side 0's home is the middle of the bottom edge; sides 1–5 follow anticlockwise on screen.
 *   steps 0–23  outer ring (24 cells — the same as the 7×7 outer ring), anticlockwise, home first,
 *               ending one behind home
 *   steps 24–41 second ring (18), clockwise, entered through its crossed corner
 *   steps 42–53 third ring (12), clockwise
 *   steps 54–59 fourth ring (6), clockwise
 *   step 60     centre — the goal
 * Every route visits all 61 cells once; each side's route is the same route turned 60°, so all seats
 * are equal. Safe squares: the six homes and the six corners of the second ring (as on the 7×7, where
 * they are the four homes and the second ring's four corners).
 */

export const HEX_R = 4;
const AX_DIRS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]; // axial (q, r)
const hexCell = (q: number, r: number): Cell => [r + HEX_R, q + HEX_R];
const axialOf = ([row, col]: Cell): [number, number] => [col - HEX_R, row - HEX_R];
export const hexDistance = (a: Cell, b: Cell) => {
  const [q1, r1] = axialOf(a), [q2, r2] = axialOf(b);
  const dq = q1 - q2, dr = r1 - r2;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
};
/** Centre of a hex cell in units of the cell's circumradius, origin at the board centre, y down. */
export function hexPoint(cell: Cell): { x: number; y: number } {
  const [q, r] = axialOf(cell);
  return { x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r };
}
const HEX_CENTER: Cell = hexCell(0, 0);
const hexRingOf = (cell: Cell) => hexDistance(cell, HEX_CENTER);
/** Cells of ring k in anticlockwise screen order, starting from the bottom. */
function hexRing(k: number): Cell[] {
  const out: Cell[] = [];
  for (let q = -k; q <= k; q++) for (let r = -k; r <= k; r++) if (hexRingOf(hexCell(q, r)) === k) out.push(hexCell(q, r));
  const ang = (c: Cell) => {
    const { x, y } = hexPoint(c);
    return ((Math.atan2(-y, x) * 180) / Math.PI + 90 + 720) % 360;
  };
  return out.sort((a, b) => ang(a) - ang(b));
}
/** Turn a cell 60° anticlockwise on screen, `times` times. */
export function rotateHex(cell: Cell, times: number): Cell {
  let [q, r] = axialOf(cell);
  for (let t = 0; t < ((times % 6) + 6) % 6; t++) [q, r] = [q + r, -q];
  return hexCell(q, r);
}
const hexAdjacent = (a: Cell, b: Cell) => hexDistance(a, b) === 1;

function hexBasePath(): Cell[] {
  const path: Cell[] = [];
  for (let k = HEX_R; k >= 1; k--) {
    const ring = hexRing(k); // anticlockwise from the bottom
    const ordered = k === HEX_R ? ring : [ring[0], ...ring.slice(1).reverse()];
    let start = 0;
    if (path.length) {
      const last = path[path.length - 1];
      // Two cells touch the last one; step onto the one further along, which is the ring's corner
      // (on the second ring that is the crossed square).
      start = ordered.findIndex((c, i) => hexAdjacent(c, last) && !hexAdjacent(ordered[(i + 1) % ordered.length], last));
    }
    path.push(...ordered.slice(start), ...ordered.slice(0, start));
  }
  path.push(HEX_CENTER);
  return path;
}

const HEX_BASE = hexBasePath();
const HEX_PATHS: Cell[][] = [0, 1, 2, 3, 4, 5].map((side) => HEX_BASE.map((cell) => rotateHex(cell, side)));

export interface Geometry {
  kind: BoardKind;
  /** number of homes (sides) on this board */
  sides: number;
  /** step index of the centre (the goal): 48 on the square and plus boards, 60 on the hexagon */
  finish: number;
  /** grid size (cells per side) */
  size: number;
  center: Cell;
  /** steps on the outer track before the inner part of the route */
  outerLen: number;
  paths: Cell[][];
  /** every square drawn on the board */
  cells: Cell[];
  /** default safe squares for this board */
  safe: Cell[];
}

const inPlus = ([r, c]: Cell) => (r >= PL && r <= PL + 2) || (c >= PL && c <= PL + 2);

export const GEOMETRY: Record<BoardKind, Geometry> = {
  square: {
    kind: 'square', sides: 4, finish: FINISH_STEP, size: N, center: CENTER, outerLen: OUTER_LEN, paths: PATHS,
    cells: Array.from({ length: N * N }, (_, i) => [Math.floor(i / N), i % N] as Cell),
    safe: [[6, 3], [3, 6], [0, 3], [3, 0], [1, 1], [1, 5], [5, 1], [5, 5]],
  },
  plus: {
    kind: 'plus', sides: 4, finish: FINISH_STEP, size: PG, center: PLUS_CENTER, outerLen: 8 * PL + 4, paths: PLUS_PATHS,
    cells: Array.from({ length: PG * PG }, (_, i) => [Math.floor(i / PG), i % PG] as Cell).filter(inPlus),
    // the four homes, plus the square eight steps along from each home
    safe: [0, 1, 2, 3].flatMap((s) => [PLUS_PATHS[s][0], PLUS_PATHS[s][8]]),
  },
  hex: {
    kind: 'hex', sides: 6, finish: HEX_BASE.length - 1, size: 2 * HEX_R + 1, center: HEX_CENTER, outerLen: 6 * HEX_R, paths: HEX_PATHS,
    cells: [HEX_CENTER, ...[1, 2, 3, 4].flatMap((k) => hexRing(k))],
    // the six homes, then the six corners of the second ring
    safe: [...HEX_PATHS.map((p) => p[0]), ...AX_DIRS.map(([q, r]) => hexCell(q * (HEX_R - 1), r * (HEX_R - 1)))],
  },
};

/** Step index of the goal for a board. */
export function finishStep(kind?: BoardKind): number {
  return geometry(kind).finish;
}

/** Largest table a board seats. */
export function maxPlayersFor(kind?: BoardKind): number {
  return geometry(kind).sides;
}

export function geometry(kind?: BoardKind): Geometry {
  return GEOMETRY[kind ?? 'square'] ?? GEOMETRY.square;
}

export function cellOf(side: number, step: number, kind?: BoardKind): Cell {
  const g = geometry(kind);
  return step >= g.finish ? g.center : g.paths[side][step];
}

export function homeCell(side: number, kind?: BoardKind): Cell {
  return geometry(kind).paths[side][0];
}

export const key = ([r, c]: Cell) => r * 32 + c;
export const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];

/** Which ring a cell is on (0 outer … centre). On the hexagon, 0 = outer ring, 4 = centre. */
export function ringOf([r, c]: Cell, kind?: BoardKind): number {
  if (kind === 'hex') return HEX_R - hexRingOf([r, c]);
  return Math.min(r, c, N - 1 - r, N - 1 - c);
}

/** Sides used for a given player count, so players sit opposite / evenly spread where possible. */
export function sidesFor(count: number, kind?: BoardKind): number[] {
  if (kind === 'hex') {
    if (count === 2) return [0, 3];
    if (count === 3) return [0, 2, 4];
    if (count === 4) return [0, 1, 3, 4];
    if (count === 5) return [0, 1, 2, 3, 4];
    return [0, 1, 2, 3, 4, 5];
  }
  if (count === 2) return [0, 2];
  if (count === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}
