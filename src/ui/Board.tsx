import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PLAYER_MARKS, cellOf, geometry, hexPoint, isSafe, ringOf, targetStep, type Cell, type GameEvent, type GameState, type Move, type PlayerMark } from '../engine';
import { THEMES, type BoardTheme, type TokenStyle } from './store';
import { sfx } from './sound';
import { FestiveDeco } from './Festive';

const W = 700; // board grid width in SVG units (both layouts)
const M = 92; // margin around the grid for the yards
export const BOARD_VIEW = { x: -M, y: -M, size: W + 2 * M };

function yardPos(side: number, i: number, count: number) {
  const spread = 56;
  const off = (i - (count - 1) / 2) * spread;
  const mid = W / 2;
  const out = W + M / 2 - 4;
  switch (side) {
    case 0: return { x: mid + off, y: out };
    case 1: return { x: out, y: mid - off };
    case 2: return { x: mid - off, y: -M / 2 + 4 };
    default: return { x: -M / 2 + 4, y: mid + off };
  }
}

/* Big table (hex) layout: cell circumradius in board units, and how far out the yard trays sit. */
const HU = 48;
const HEX_APOTHEM = (6 + 0.87) * HU; // centre → middle of the board's outer edge
const HEX_TRAY = HEX_APOTHEM + 44;
const HEX_MARGIN = 66; // the hexagon and its trays need less frame than the square's corner yards
/** Unit vector from the centre towards side `s`'s home (side 0 = straight down, then anticlockwise). */
const hexDir = (s: number) => ({ x: Math.sin((s * Math.PI) / 3), y: Math.cos((s * Math.PI) / 3) });
function hexYardPos(side: number, i: number, count: number) {
  const d = hexDir(side);
  const off = (i - (count - 1) / 2) * 44;
  // along the edge = the normal turned 90°
  return { x: W / 2 + d.x * HEX_TRAY + d.y * off, y: W / 2 + d.y * HEX_TRAY - d.x * off };
}
const hexCorners = (cx: number, cy: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');

/** SVG path of the edges between ring `inner` (0 = outer ring) and the ring outside it. */
function hexRingBorder(cells: Cell[], inner: number, centerOf: (c: Cell) => { x: number; y: number }) {
  const ringSet = new Set(cells.filter((c) => ringOf(c, 'hex') === inner).map(([r, c]) => r * 32 + c));
  const dirs = [[0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0]]; // [drow, dcol]
  let d = '';
  for (const cell of cells) {
    if (ringOf(cell, 'hex') !== inner - 1) continue;
    const a = centerOf(cell);
    for (const [dr, dc] of dirs) {
      const nb: Cell = [cell[0] + dr, cell[1] + dc];
      if (!ringSet.has(nb[0] * 32 + nb[1])) continue;
      const b = centerOf(nb);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const px = (-(b.y - a.y) / len) * (HU / 2), py = ((b.x - a.x) / len) * (HU / 2);
      d += `M${(mx + px).toFixed(1)} ${(my + py).toFixed(1)}L${(mx - px).toFixed(1)} ${(my - py).toFixed(1)}`;
    }
  }
  return d;
}

/** Small shape that tells each side apart without relying on colour. */
export function MarkShape({ mark, r = 8, fill = '#fff8e6', stroke = '#2b120b' }: { mark: PlayerMark; r?: number; fill?: string; stroke?: string }) {
  const sw = Math.max(1.2, r * 0.22);
  switch (mark) {
    case 'circle': return <circle r={r * 0.8} fill={fill} stroke={stroke} strokeWidth={sw} />;
    case 'triangle': return <polygon points={`0,${-r} ${r * 0.95},${r * 0.7} ${-r * 0.95},${r * 0.7}`} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
    case 'square': return <rect x={-r * 0.72} y={-r * 0.72} width={r * 1.44} height={r * 1.44} fill={fill} stroke={stroke} strokeWidth={sw} />;
    case 'diamond': return <polygon points={`0,${-r} ${r * 0.8},0 0,${r} ${-r * 0.8},0`} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
    case 'plus': {
      const a = r * 0.34;
      return <polygon points={`${-a},${-r} ${a},${-r} ${a},${-a} ${r},${-a} ${r},${a} ${a},${a} ${a},${r} ${-a},${r} ${-a},${a} ${-r},${a} ${-r},${-a} ${-a},${-a}`} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
    }
    default: {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const rr = i % 2 ? r * 0.45 : r * 1.05;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        return `${(rr * Math.cos(a)).toFixed(1)},${(rr * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
    }
  }
}

const STACK_OFFSETS = [
  [[0, 0]],
  [[-17, -10], [17, 10]],
  [[-18, -14], [18, -14], [0, 16]],
  [[-18, -18], [18, -18], [-18, 18], [18, 18]],
];

interface Props {
  state: GameState;
  legal: Move[];
  canAct: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onMove: (m: Move) => void;
  theme: BoardTheme;
  tokenStyle: TokenStyle;
  speed: number;
  reducedMotion: boolean;
  events: GameEvent[];
  rotateSide: number;
  showRoute: boolean;
  /** draw each side's shape on its tokens (always on for the Big table) */
  shapeMarks?: boolean;
}

/** Displayed steps lag behind the real state so tokens hop square-by-square. */
function useAnimatedSteps(state: GameState, speed: number, reduced: boolean) {
  const FINISH_STEP = geometry(state.rules.board).finish;
  const [shown, setShown] = useState<Record<string, number>>(() => Object.fromEntries(state.tokens.map((t) => [t.id, t.step])));
  const target = useMemo(() => Object.fromEntries(state.tokens.map((t) => [t.id, t.step])), [state.tokens]);
  const ref = useRef(shown);
  ref.current = shown;
  useEffect(() => {
    if (reduced) return setShown(target);
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const cur = { ...ref.current };
      let moving = false;
      let changed = false;
      for (const id of Object.keys(target)) {
        const want = target[id];
        const have = cur[id] ?? want;
        if (have === want || want < 0 || have < 0 || want === FINISH_STEP && have === FINISH_STEP) continue;
        // forward one square (wrapping round the outer ring for the "keep circling" rule)
        moving = true;
        changed = true;
        cur[id] = have === geometry(state.rules.board).outerLen - 1 && want < have ? 0 : have + 1;
      }
      for (const id of Object.keys(target)) {
        const want = target[id];
        const have = cur[id] ?? want;
        if (have === want) continue;
        if (want < 0 && moving) continue; // captured tokens leave once the cutter lands
        if (want < 0 || have < 0) {
          cur[id] = want;
          changed = true;
        }
      }
      if (changed) {
        ref.current = cur;
        setShown(cur);
        if (moving) sfx.step();
        timer = setTimeout(tick, 150 / speed);
      }
    };
    let timer = setTimeout(tick, 30);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [target, speed, reduced]);
  return shown;
}

function Token({ color, style, x, y, glow, selected, dim, label, scale = 1, mark, rot = 0 }: { color: string; style: TokenStyle; x: number; y: number; glow: boolean; selected: boolean; dim: boolean; label?: string; scale?: number; mark?: PlayerMark; rot?: number }) {
  const r = 22;
  return (
    <g className={`token ${glow ? 'glow' : ''} ${selected ? 'sel' : ''}`} style={{ transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: dim ? 0.55 : 1 }}>
      {glow && <circle r={r + 10} className="token-halo" stroke={color} fill={color} fillOpacity={0.12} />}
      {glow && <circle r={r + 13} className="token-halo" stroke="#fff8e6" strokeWidth={1.5} />}
      <ellipse cx={2} cy={9} rx={r + 4} ry={r * 0.62} fill="url(#tokShadow)" />
      <g key={`${x},${y}`} className="tok-body">
      {style === 'shell' ? (
        <g>
          <ellipse rx={r} ry={r * 0.78} fill={color} stroke="#2b120b" strokeWidth={2} />
          <ellipse rx={r * 0.7} ry={r * 0.5} fill="#fbf1dc" opacity={0.92} />
          <path d={`M ${-r * 0.55} 0 Q 0 ${-4} ${r * 0.55} 0`} stroke="#5b3a1c" strokeWidth={2.4} fill="none" />
          {[-8, 0, 8].map((dx) => <line key={dx} x1={dx} y1={-3} x2={dx} y2={3} stroke="#5b3a1c" strokeWidth={1.4} />)}
        </g>
      ) : style === 'lotus' ? (
        <g>
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <ellipse key={a} rx={9} ry={r * 0.95} fill={color} stroke="#2b120b" strokeWidth={1.2} transform={`rotate(${a}) translate(0 ${-r * 0.35})`} />
          ))}
          <circle r={8} fill="#f6c343" stroke="#2b120b" strokeWidth={1.5} />
        </g>
      ) : style === 'brass' ? (
        <g>
          <circle r={r} fill="url(#brass)" stroke="#5e3b19" strokeWidth={2} />
          <circle r={r * 0.8} fill="none" stroke="#7a5410" strokeWidth={1} opacity={0.6} />
          <circle r={r * 0.62} fill={color} stroke="#2b120b" strokeWidth={1.5} />
          <circle r={r * 0.62} fill="url(#tokShade)" />
          <circle r={r * 0.22} fill="url(#brass)" />
        </g>
      ) : (
        <g>
          <circle r={r} fill={color} stroke="#2b120b" strokeWidth={2.2} />
          <circle r={r - 1.5} fill="url(#tokShade)" />
          <circle r={r * 0.68} fill="none" stroke="rgba(255,255,255,.5)" strokeWidth={2} />
          <circle r={r * 0.68 - 2} fill="none" stroke="rgba(0,0,0,.18)" strokeWidth={1.2} />
          <circle r={r * 0.3} fill="rgba(255,255,255,.22)" />
          <circle r={r - 1.5} fill="url(#tokShine)" />
        </g>
      )}
      {style !== 'classic' && <ellipse rx={r * 0.95} ry={r * 0.8} fill="url(#tokShine)" pointerEvents="none" />}
      </g>
      {mark && <g transform={`rotate(${-rot})`} pointerEvents="none"><MarkShape mark={mark} r={9} /></g>}
      {selected && <circle r={r + 4} fill="none" stroke="#fff8e6" strokeWidth={3} strokeDasharray="6 5" className="spin" />}
      {label && <text y={5} textAnchor="middle" className="token-label">{label}</text>}
    </g>
  );
}

function SafeMark({ x, y, color, k = 30 }: { x: number; y: number; color: string; k?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={color} strokeWidth={3.5} strokeLinecap="round" opacity={0.85}>
      <line x1={-k} y1={-k} x2={k} y2={k} />
      <line x1={k} y1={-k} x2={-k} y2={k} />
      {[[-k, -k], [k, -k], [-k, k], [k, k]].map(([a, b], i) => <circle key={i} cx={a} cy={b} r={3.2} fill={color} stroke="none" />)}
    </g>
  );
}

export const Board = memo(function Board(p: Props) {
  const t = THEMES[p.theme] ?? THEMES.rosewood;
  const { state } = p;
  const shown = useAnimatedSteps(state, p.speed, p.reducedMotion);
  const g = geometry(state.rules.board);
  const plus = g.kind === 'plus';
  const hex = g.kind === 'hex';
  const FINISH_STEP = g.finish;
  const SIDES = Array.from({ length: g.sides }, (_, i) => i);
  const S = W / g.size; // cell size (square / plus)
  const k = hex ? (HU * 1.5) / 100 : S / 100; // marker scale
  const tk = plus ? 0.74 : hex ? 0.86 : 1; // token scale
  const CENTER = g.center;
  const PATHS = g.paths;
  const centerOf = ([r, c]: Cell) => {
    if (hex) {
      const p0 = hexPoint([r, c]);
      return { x: W / 2 + p0.x * HU, y: W / 2 + p0.y * HU };
    }
    return { x: c * S + S / 2, y: r * S + S / 2 };
  };
  const yardAt = (side: number, i: number, count: number) => (hex ? hexYardPos(side, i, count) : yardPos(side, i, count));
  const marks = hex || !!p.shapeMarks;
  const m = hex && !t.deco ? HEX_MARGIN : M; // frame margin round the grid (festival boards keep room for their corner art)
  const markOf = (seat: number) => (marks ? PLAYER_MARKS[state.players[seat].side % PLAYER_MARKS.length] : undefined);
  const turnSeat = state.turn.seat;
  const turnSide = state.players[turnSeat].side;
  const sideColor = useMemo(() => {
    const m = new Map<number, string>();
    for (const pl of state.players) m.set(pl.side, pl.color);
    return m;
  }, [state.players]);

  // capture bursts
  const [bursts, setBursts] = useState<{ id: number; x: number; y: number }[]>([]);
  useEffect(() => {
    const cap = p.events.find((e) => e.kind === 'capture') as Extract<GameEvent, { kind: 'capture' }> | undefined;
    if (!cap) return;
    const tok = state.tokens.find((x) => x.id === cap.tokenId);
    if (!tok || tok.step < 0) return;
    const c = centerOf(cellOf(state.players[tok.seat].side, tok.step, state.rules.board));
    const id = Date.now();
    const delay = p.reducedMotion ? 0 : 150 * Math.max(1, (cap as any).steps ?? 3) / p.speed;
    const t1 = setTimeout(() => setBursts((b) => [...b, { id, ...c }]), delay);
    const t2 = setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), delay + 900);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [p.events]);

  // positions
  const movable = new Set<string>();
  const yardEnterable = new Set<number>();
  if (p.canAct) for (const m of p.legal) {
    if (m.enter) yardEnterable.add(Number(m.tokenId.split('-')[0]));
    else movable.add(m.tokenId);
  }
  const selTok = p.selected ? state.tokens.find((x) => x.id === p.selected) : null;
  const targets = selTok
    ? p.legal.filter((m) => (selTok.step < 0 ? m.enter && Number(m.tokenId.split('-')[0]) === selTok.seat : m.tokenId === selTok.id))
    : [];

  const groups = new Map<string, string[]>();
  const placed: { id: string; seat: number; x: number; y: number; step: number }[] = [];
  for (const tok of state.tokens) {
    const step = shown[tok.id] ?? tok.step;
    const side = state.players[tok.seat].side;
    if (step < 0) {
      const yard = state.tokens.filter((x) => x.seat === tok.seat && (shown[x.id] ?? x.step) < 0);
      const pos = yardAt(side, yard.indexOf(tok), yard.length);
      placed.push({ id: tok.id, seat: tok.seat, step, ...pos });
      continue;
    }
    const cell = step === FINISH_STEP ? CENTER : cellOf(side, step, state.rules.board);
    const k = `${cell[0]},${cell[1]}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(tok.id);
    placed.push({ id: tok.id, seat: tok.seat, step, ...centerOf(cell) });
  }
  for (const pl of placed) {
    if (pl.step < 0) continue;
    const cell = pl.step === FINISH_STEP ? CENTER : cellOf(state.players[pl.seat].side, pl.step, state.rules.board);
    const grp = groups.get(`${cell[0]},${cell[1]}`)!;
    const offs = STACK_OFFSETS[Math.min(4, grp.length) - 1];
    const i = grp.indexOf(pl.id);
    if (pl.step === FINISH_STEP) {
      const ang = (i / Math.max(1, grp.length)) * Math.PI * 2;
      const rr = grp.length > 1 ? (plus ? 44 : hex ? 30 : 26) : 0;
      pl.x += Math.cos(ang) * rr;
      pl.y += Math.sin(ang) * rr;
    } else if (i < offs.length) {
      pl.x += offs[i][0] * tk;
      pl.y += offs[i][1] * tk;
    }
  }
  // draw selected on top
  placed.sort((a, b) => (a.id === p.selected ? 1 : b.id === p.selected ? -1 : 0));

  const route = selTok && selTok.step >= 0 && p.showRoute && targets.length
    ? (() => {
        const side = state.players[selTok.seat].side;
        const maxV = Math.max(...targets.map((m) => m.value));
        const steps = [selTok.step];
        for (let v = 1; v <= maxV; v++) {
          const s2 = targetStep(state, selTok, v);
          if (s2 !== null) steps.push(s2);
        }
        return steps.map((st) => centerOf(st === FINISH_STEP ? CENTER : cellOf(side, st, state.rules.board)));
      })()
    : null;

  const rot = p.rotateSide * (hex ? 60 : 90);
  const tap = (id: string, seat: number, step: number) => {
    if (!p.canAct) return;
    const can = step < 0 ? yardEnterable.has(seat) : movable.has(id);
    if (!can) return p.onSelect(null);
    const opts = p.legal.filter((m) => (step < 0 ? m.enter && Number(m.tokenId.split('-')[0]) === seat : m.tokenId === id));
    const distinct = new Set(opts.map((m) => m.to));
    if (opts.length >= 1 && distinct.size === 1 && new Set(opts.map((m) => m.value)).size === 1) return p.onMove({ ...opts[0], tokenId: id });
    p.onSelect(id === p.selected ? null : id);
  };

  return (
    <svg className={`board ${bursts.length && !p.reducedMotion ? 'jolt' : ''}`} viewBox={`${-m} ${-m} ${W + 2 * m} ${W + 2 * m}`} role="img" aria-label={plus ? 'Dhayam plus-shaped board' : hex ? 'Dhayam Big table: six-sided board with six homes' : 'Dhayam 7 by 7 board'}>
      <defs>
        <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={t.frame} />
          <stop offset="1" stopColor={t.frame2} />
        </linearGradient>
        <radialGradient id="brass" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset=".45" stopColor="#d9a520" />
          <stop offset="1" stopColor="#7a5410" />
        </radialGradient>
        <pattern id="grain" width="56" height="34" patternUnits="userSpaceOnUse">
          <path d="M0 9 Q 14 4 28 9 T 56 9" stroke="rgba(255,255,255,.055)" strokeWidth={1.4} fill="none" />
          <path d="M0 22 Q 14 27 28 22 T 56 22" stroke="rgba(0,0,0,.12)" strokeWidth={2} fill="none" />
          <path d="M0 29 Q 18 26 34 30 T 56 29" stroke="rgba(255,255,255,.03)" fill="none" />
        </pattern>
        <radialGradient id="frameVignette" cx="50%" cy="45%" r="70%">
          <stop offset=".6" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".38" />
        </radialGradient>
        <linearGradient id="bevel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".35" />
        </linearGradient>
        <linearGradient id="cellHi" x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".38" />
          <stop offset=".45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#5a2a10" stopOpacity=".12" />
        </linearGradient>
        <radialGradient id="tokShine" cx="34%" cy="28%" r="62%">
          <stop offset="0" stopColor="#fff" stopOpacity=".75" />
          <stop offset=".35" stopColor="#fff" stopOpacity=".12" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tokShade" cx="40%" cy="35%" r="70%">
          <stop offset=".55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".38" />
        </radialGradient>
        <radialGradient id="tokShadow">
          <stop offset="0" stopColor="#000" stopOpacity=".45" />
          <stop offset=".6" stopColor="#000" stopOpacity=".2" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="goalGlow">
          <stop offset="0" stopColor={t.mark} stopOpacity=".32" />
          <stop offset="1" stopColor={t.mark} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="inlay" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6d57a" />
          <stop offset=".5" stopColor="#b8862a" />
          <stop offset="1" stopColor="#f0c860" />
        </linearGradient>
      </defs>
      <g transform={`rotate(${rot} ${W / 2} ${W / 2})`}>
        {/* the wooden frame stays upright whichever seat the board is turned to */}
        <g transform={`rotate(${-rot} ${W / 2} ${W / 2})`}>
          <rect x={-m + 6} y={-m + 6} width={W + 2 * m - 12} height={W + 2 * m - 12} rx={36} fill="url(#wood)" />
          <rect x={-m + 6} y={-m + 6} width={W + 2 * m - 12} height={W + 2 * m - 12} rx={36} fill="url(#grain)" />
          <rect x={-m + 6} y={-m + 6} width={W + 2 * m - 12} height={W + 2 * m - 12} rx={36} fill="url(#frameVignette)" />
          <rect x={-m + 7.5} y={-m + 7.5} width={W + 2 * m - 15} height={W + 2 * m - 15} rx={35} fill="none" stroke="url(#bevel)" strokeWidth={3} />
          <rect x={-m + 18} y={-m + 18} width={W + 2 * m - 36} height={W + 2 * m - 36} rx={26} fill="none" stroke="url(#inlay)" strokeWidth={1.6} opacity={0.4} strokeDasharray="1 7" strokeLinecap="round" />
        </g>
        {t.deco && <FestiveDeco kind={t.deco} plus={plus} rotate={rot} />}
        {/* yard trays */}
        {hex && SIDES.map((side) => {
          const color = sideColor.get(side);
          if (!color) return null;
          const c = hexYardPos(side, 0, 1);
          const ang = (-side * 60);
          const len = Math.max(4, state.rules.tokensPerPlayer) * 44 + 24;
          return (
            <g key={side} transform={`translate(${c.x} ${c.y}) rotate(${ang})`}>
              <rect x={-len / 2} y={-30} width={len} height={60} rx={30} fill="rgba(0,0,0,.3)" stroke={color} strokeWidth={side === turnSide ? 4 : 1.5} className={side === turnSide ? 'tray-active' : ''} />
            </g>
          );
        })}
        {!hex && [0, 1, 2, 3].map((side) => {
          const color = sideColor.get(side);
          if (!color) return null;
          const horiz = side % 2 === 0;
          const c = yardPos(side, 0, 1);
          return <rect key={side} x={c.x - (horiz ? 130 : 34)} y={c.y - (horiz ? 34 : 130)} width={horiz ? 260 : 68} height={horiz ? 68 : 260} rx={34} fill="rgba(0,0,0,.3)" stroke={color} strokeWidth={side === turnSide ? 4 : 1.5} className={side === turnSide ? 'tray-active' : ''} />;
        })}
        {hex ? (
          <>
            {/* hexagonal base */}
            <polygon points={hexCorners(W / 2, W / 2 + 6, 8.2 * HU)} fill="rgba(0,0,0,.35)" transform={`rotate(30 ${W / 2} ${W / 2 + 6})`} />
            <polygon points={hexCorners(W / 2, W / 2, 8.1 * HU)} fill={t.line} transform={`rotate(30 ${W / 2} ${W / 2})`} />
            <polygon points={hexCorners(W / 2, W / 2, 8.1 * HU)} fill="none" stroke="url(#inlay)" strokeWidth={2.5} opacity={0.75} transform={`rotate(30 ${W / 2} ${W / 2})`} />
            {g.cells.map((cell) => {
              const [r, c] = cell;
              const ring = ringOf(cell, 'hex'); // 0 outer … 4 centre
              const homeSide = SIDES.find((s2) => PATHS[s2][0][0] === r && PATHS[s2][0][1] === c);
              const fill = homeSide !== undefined && sideColor.get(homeSide) ? sideColor.get(homeSide)! : ring === 0 ? ((r + c) % 2 ? t.cell : t.cell2) : ring === 1 ? t.cell2 : ring === 4 ? t.inner : ring === 2 ? t.inner : t.cell2;
              const pt = centerOf(cell);
              return (
                <g key={`${r}-${c}`}>
                  <polygon points={hexCorners(pt.x, pt.y, HU - 3)} fill={fill} opacity={homeSide !== undefined ? 0.92 : 1} />
                  <polygon points={hexCorners(pt.x, pt.y, HU - 3)} fill="url(#cellHi)" />
                </g>
              );
            })}
            {/* zig-zag borders round the second and third rings (the inner gate) */}
            <path d={hexRingBorder(g.cells, 1, centerOf)} fill="none" stroke="url(#inlay)" strokeWidth={4} strokeLinecap="round" opacity={0.85} />
            <path d={hexRingBorder(g.cells, 2, centerOf)} fill="none" stroke="url(#inlay)" strokeWidth={3} strokeLinecap="round" opacity={0.6} />
            {/* home marks, so seats can be told apart without colour */}
            {SIDES.map((side) => {
              if (!sideColor.get(side)) return null;
              const pt = centerOf(PATHS[side][0]);
              const d = hexDir(side);
              return <g key={side} transform={`translate(${pt.x + d.x * 26} ${pt.y + d.y * 26}) rotate(${-rot})`} opacity={0.9}><MarkShape mark={PLAYER_MARKS[side]} r={8} /></g>;
            })}
          </>
        ) : plus ? (
          <>
            {/* cross-shaped base */}
            {[[5 * S, 0, 3 * S, W], [0, 5 * S, W, 3 * S]].map(([x, y, w, h], i) => (
              <g key={i}>
                <rect x={x - 10} y={y - 2} width={w + 20} height={h + 20} rx={14} fill="rgba(0,0,0,.35)" />
                <rect x={x - 6} y={y - 6} width={w + 12} height={h + 12} rx={10} fill={t.line} />
              </g>
            ))}
            {g.cells.map(([r, c]) => {
              const inCentre = r >= 5 && r <= 7 && c >= 5 && c <= 7;
              if (inCentre) return null;
              const homeSide = [0, 1, 2, 3].find((s) => PATHS[s][0][0] === r && PATHS[s][0][1] === c);
              const laneSide = [0, 1, 2, 3].find((s) => PATHS[s].slice(g.outerLen, FINISH_STEP).some(([a, b]) => a === r && b === c));
              const own = homeSide ?? laneSide;
              const fill = own !== undefined && sideColor.get(own) ? sideColor.get(own)! : (r + c) % 2 ? t.cell : t.cell2;
              return (
                <g key={`${r}-${c}`}>
                  <rect x={c * S + 2} y={r * S + 2} width={S - 4} height={S - 4} rx={6} fill={fill} opacity={homeSide !== undefined ? 0.95 : laneSide !== undefined ? 0.55 : 1} />
                  <rect x={c * S + 2} y={r * S + 2} width={S - 4} height={S - 4} rx={6} fill="url(#cellHi)" />
                </g>
              );
            })}
            {/* centre block, split into four triangles pointing at each side */}
            <rect x={5 * S + 2} y={5 * S + 2} width={3 * S - 4} height={3 * S - 4} rx={8} fill={t.inner} />
            {[0, 1, 2, 3].map((side) => {
              const col = sideColor.get(side);
              if (!col) return null;
              const a = 5 * S + 2, b = 8 * S - 2, m = W / 2;
              const tri = [`${a},${b} ${b},${b} ${m},${m}`, `${b},${b} ${b},${a} ${m},${m}`, `${b},${a} ${a},${a} ${m},${m}`, `${a},${a} ${a},${b} ${m},${m}`][side];
              return <polygon key={side} points={tri} fill={col} opacity={0.35} />;
            })}
            <rect x={5 * S + 2} y={5 * S + 2} width={3 * S - 4} height={3 * S - 4} rx={8} fill="none" stroke="url(#inlay)" strokeWidth={2.5} opacity={0.75} />
          </>
        ) : (
          <>
        <rect x={-10} y={-2} width={W + 20} height={W + 20} rx={14} fill="rgba(0,0,0,.35)" />
        <rect x={-6} y={-6} width={W + 12} height={W + 12} rx={10} fill={t.line} />
        <rect x={-6} y={-6} width={W + 12} height={W + 12} rx={10} fill="none" stroke="url(#inlay)" strokeWidth={2.5} opacity={0.75} />
        {g.cells.map(([r, c], i) => {
          const ring = ringOf([r, c]);
          const homeSide = [0, 1, 2, 3].find((s) => PATHS[s][0][0] === r && PATHS[s][0][1] === c);
          const fill = homeSide !== undefined && sideColor.get(homeSide) ? sideColor.get(homeSide)! : ring === 0 ? ((r + c) % 2 ? t.cell : t.cell2) : ring === 3 ? t.inner : ring === 1 ? t.cell2 : t.inner;
          return (
            <g key={i}>
              <rect x={c * S + 2} y={r * S + 2} width={S - 4} height={S - 4} rx={8} fill={fill} opacity={homeSide !== undefined ? 0.9 : 1} />
              <rect x={c * S + 2} y={r * S + 2} width={S - 4} height={S - 4} rx={8} fill="url(#cellHi)" />
            </g>
          );
        })}
        {/* inner rings border */}
        <rect x={S - 2} y={S - 2} width={5 * S + 4} height={5 * S + 4} fill="none" stroke={t.line} strokeWidth={5} rx={6} opacity={0.7} />
        <rect x={2 * S - 2} y={2 * S - 2} width={3 * S + 4} height={3 * S + 4} fill="none" stroke={t.line} strokeWidth={4} rx={6} opacity={0.6} />
          </>
        )}
        {state.rules.safeSquares.map(([r, c], i) => {
          const pt = centerOf([r, c]);
          const isHome = SIDES.some((s) => PATHS[s][0][0] === r && PATHS[s][0][1] === c);
          return <SafeMark key={i} x={pt.x} y={pt.y} color={isHome ? '#fff8e6' : t.mark} k={30 * k} />;
        })}
        {/* centre — the goal */}
        <g transform={`translate(${centerOf(CENTER).x} ${centerOf(CENTER).y})`}>
          <circle r={48} fill="url(#goalGlow)" />
          {Array.from({ length: 16 }, (_, i) => <circle key={i} cx={Math.cos((i / 16) * Math.PI * 2) * 40} cy={Math.sin((i / 16) * Math.PI * 2) * 40} r={2.2} fill={t.mark} opacity={0.45} />)}
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <ellipse key={a} rx={9} ry={36} fill={t.mark} opacity={0.22} transform={`rotate(${a}) translate(0 -18)`} />
          ))}
          <circle r={13} fill={t.mark} opacity={0.55} />
          <circle r={6} fill="#fff8e6" opacity={0.55} />
        </g>
        {route && <polyline points={route.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#fff8e6" strokeWidth={5} strokeDasharray="2 12" strokeLinecap="round" opacity={0.8} />}
        {targets.map((m) => {
          const side = state.players[selTok!.seat].side;
          const pt = centerOf(m.to === FINISH_STEP ? CENTER : cellOf(side, m.to, state.rules.board));
          // Two numbers can lead to the same square (a 1 and a 5 both enter): show them side by side.
          const same = targets.filter((x) => x.to === m.to);
          const dx = (same.indexOf(m) - (same.length - 1) / 2) * 74 * tk;
          const ts = same.length > 1 ? tk * 0.85 : tk;
          return (
            <g key={`${m.value}-${m.to}`} className="target" onClick={() => p.onMove({ ...m, tokenId: selTok!.id })} transform={`translate(${pt.x + dx} ${pt.y}) scale(${ts})`} style={{ cursor: 'pointer' }}>
              <circle r={42} fill="none" stroke={m.capture.length ? '#c0392b' : '#fff8e6'} strokeWidth={2} opacity={0.5} className="target-ring" />
              <circle r={36} fill={m.capture.length ? 'rgba(192,57,43,.35)' : 'rgba(255,248,230,.45)'} stroke={m.capture.length ? '#c0392b' : '#fff8e6'} strokeWidth={3} className="pulse" />
              <text y={9} textAnchor="middle" className="target-label">{m.value}</text>
            </g>
          );
        })}
        {bursts.map((b) => (
          <g key={b.id} transform={`translate(${b.x} ${b.y})`} className="burst">
            <circle r={20} fill="none" stroke="#ffcf4a" strokeWidth={6} />
            {[0, 60, 120, 180, 240, 300].map((a) => <line key={a} x1={0} y1={-26} x2={0} y2={-44} stroke="#c0392b" strokeWidth={5} strokeLinecap="round" transform={`rotate(${a})`} />)}
            {!p.reducedMotion && Array.from({ length: 10 }, (_, i) => (
              <g key={`s${i}`} transform={`rotate(${i * 36 + 18})`}>
                <circle cy={-18} r={i % 2 ? 4 : 5.5} fill={i % 3 ? '#ffcf4a' : '#fff8e6'} className="spark" style={{ animationDelay: `${(i % 3) * 30}ms` }} />
              </g>
            ))}
          </g>
        ))}
        {placed.map((pl) => {
          const pc = state.players[pl.seat];
          const can = p.canAct && (pl.step < 0 ? yardEnterable.has(pl.seat) : movable.has(pl.id));
          return (
            <g key={pl.id} onClick={() => tap(pl.id, pl.seat, pl.step)} style={{ cursor: can ? 'pointer' : 'default' }} role="button" aria-label={`${pc.name} token ${pl.step < 0 ? 'in yard' : pl.step === FINISH_STEP ? 'home' : `on square ${pl.step + 1}`}`}>
              <circle cx={pl.x} cy={pl.y} r={hex ? HU * 0.86 : 34 * tk} fill="transparent" />
              <Token color={pc.color} style={p.tokenStyle} x={pl.x} y={pl.y} glow={can} selected={p.selected === pl.id} dim={pl.step === FINISH_STEP} scale={tk} mark={markOf(pl.seat)} rot={rot} />
            </g>
          );
        })}
      </g>
    </svg>
  );
});

export function isSafeCell(state: GameState, cell: Cell) {
  return isSafe(state.rules, cell);
}
