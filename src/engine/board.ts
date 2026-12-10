/**
 * 7×7 Dhayam board geometry.
 *
 * Rows 0..6 top→bottom, cols 0..6 left→right. Home squares sit at the middle of each side.
 * Side 0 = bottom (6,3), 1 = right (3,6), 2 = top (0,3), 3 = left (3,0).
 *
 * Route for side 0 (others are the same route rotated 90° anticlockwise per side):
 *   steps 0–23  outer ring, anticlockwise, starting on home (6,3) and ending at (6,2), one behind home
 *   steps 24–39 second ring, clockwise, entered from (6,2) → (5,2)
 *   steps 40–47 third ring, anticlockwise, entered from (5,3) → (4,3)
 *   step 48     centre (3,3) — home/goal ("pazham")
 * The route visits all 49 squares exactly once, spiralling in with alternating direction.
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
  ...ring(1, [5, 2], 'cw'),
  ...ring(2, [4, 3], 'ccw'),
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

export type BoardKind = 'square' | 'plus';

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

export interface Geometry {
  kind: BoardKind;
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
    kind: 'square', size: N, center: CENTER, outerLen: OUTER_LEN, paths: PATHS,
    cells: Array.from({ length: N * N }, (_, i) => [Math.floor(i / N), i % N] as Cell),
    safe: [[6, 3], [3, 6], [0, 3], [3, 0], [1, 1], [1, 5], [5, 1], [5, 5]],
  },
  plus: {
    kind: 'plus', size: PG, center: PLUS_CENTER, outerLen: 8 * PL + 4, paths: PLUS_PATHS,
    cells: Array.from({ length: PG * PG }, (_, i) => [Math.floor(i / PG), i % PG] as Cell).filter(inPlus),
    // the four homes, plus the square eight steps along from each home
    safe: [0, 1, 2, 3].flatMap((s) => [PLUS_PATHS[s][0], PLUS_PATHS[s][8]]),
  },
};

export function geometry(kind?: BoardKind): Geometry {
  return GEOMETRY[kind ?? 'square'] ?? GEOMETRY.square;
}

export function cellOf(side: number, step: number, kind?: BoardKind): Cell {
  const g = geometry(kind);
  return step === FINISH_STEP ? g.center : g.paths[side][step];
}

export function homeCell(side: number, kind?: BoardKind): Cell {
  return geometry(kind).paths[side][0];
}

export const key = ([r, c]: Cell) => r * 32 + c;
export const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];

/** Which ring a cell is on (0 outer, 1, 2, 3 = centre). */
export function ringOf([r, c]: Cell): number {
  return Math.min(r, c, N - 1 - r, N - 1 - c);
}

/** Sides used for a given player count, so players sit opposite where possible. */
export function sidesFor(count: number): number[] {
  if (count === 2) return [0, 2];
  if (count === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}
