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

export function cellOf(side: number, step: number): Cell {
  return PATHS[side][step];
}

export function homeCell(side: number): Cell {
  return PATHS[side][0];
}

export const key = ([r, c]: Cell) => r * N + c;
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
