/**
 * Festival decorations drawn round the board in code (no images):
 *  - Pongal: the clay pongal paanai boiling over, with a turmeric plant tied at its neck and a
 *    small fire below; crossed purple sugarcane (karumbu); white rice-flour pulli kolam.
 *  - Deepavali: clay agal vilakku (oil lamps) and a flower rangoli kolam with a lamp at its heart.
 * Coordinates are the board's own (grid 0..700, frame margin 92). Drawn upright whatever the
 * board's rotation.
 */
import { memo } from 'react';

type Kind = 'pongal' | 'deepavali';

const FRAME_CORNERS: [number, number][] = [[-46, -46], [746, -46], [-46, 746], [746, 746]];
const QUADRANTS: [number, number][] = [[135, 135], [565, 135], [135, 565], [565, 565]];
const EDGES: [number, number][] = [[60, -46], [640, -46], [60, 746], [640, 746], [-46, 60], [-46, 640], [746, 60], [746, 640]];

/** Pulli kolam: a 3×3 dot grid with a looping line drawn round the dots. */
function Kolam({ color = '#fffaf0' }: { color?: string }) {
  const d = 15;
  const dots: [number, number][] = [];
  for (const y of [-d, 0, d]) for (const x of [-d, 0, d]) dots.push([x, y]);
  return (
    <g stroke={color} fill="none" strokeWidth={2.2} strokeLinecap="round" opacity={0.92}>
      <path d={`M 0 ${-2 * d} L ${2 * d} 0 L 0 ${2 * d} L ${-2 * d} 0 Z`} />
      {[[-d, -d], [d, -d], [d, d], [-d, d]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={9} />)}
      {[0, 90, 180, 270].map((a) => (
        <path key={a} transform={`rotate(${a})`} d={`M -6 ${-d - 4} Q 0 ${-2 * d - 16} 6 ${-d - 4}`} />
      ))}
      <circle r={7} />
      {dots.map(([x, y], i) => <circle key={`d${i}`} cx={x} cy={y} r={2.4} fill={color} stroke="none" />)}
    </g>
  );
}

/** The pongal paanai boiling over. Centred on the pot body. */
function PongalPot() {
  return (
    <g>
      {/* kolam under the pot */}
      <ellipse cy={40} rx={44} ry={9} fill="none" stroke="#fffaf0" strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" />
      {/* firewood and flames */}
      <g transform="translate(0 40)">
        <rect x={-26} y={-3} width={52} height={6} rx={3} fill="#5b2d14" transform="rotate(-10)" />
        <rect x={-26} y={-3} width={52} height={6} rx={3} fill="#6e3818" transform="rotate(12)" />
        {[-14, 0, 14].map((x) => <path key={x} d={`M ${x - 6} -2 Q ${x} -22 ${x + 6} -2 Z`} fill="url(#fxFlame)" />)}
      </g>
      {/* pot body */}
      <ellipse cy={10} rx={36} ry={28} fill="url(#fxClay)" stroke="#4a1a08" strokeWidth={2} />
      {/* painted kolam band */}
      <path d="M -33 4 Q 0 16 33 4" stroke="#fffaf0" strokeWidth={2.4} fill="none" strokeDasharray="1 6" strokeLinecap="round" />
      <path d="M -30 16 Q 0 28 30 16" stroke="#fffaf0" strokeWidth={1.6} fill="none" />
      {/* neck and rim */}
      <rect x={-17} y={-24} width={34} height={12} rx={3} fill="url(#fxClay)" stroke="#4a1a08" strokeWidth={2} />
      <ellipse cy={-25} rx={22} ry={6} fill="#c4632f" stroke="#4a1a08" strokeWidth={2} />
      {/* turmeric plant tied round the neck */}
      <g>
        <path d="M 10 -16 Q 30 -40 26 -58" stroke="#2f7a2a" strokeWidth={2.4} fill="none" />
        <ellipse cx={24} cy={-44} rx={5} ry={14} fill="#3f9a33" transform="rotate(25 24 -44)" />
        <ellipse cx={32} cy={-34} rx={4.5} ry={12} fill="#2f7f29" transform="rotate(55 32 -34)" />
        <ellipse cx={14} cy={-50} rx={4} ry={11} fill="#4fae3d" transform="rotate(-10 14 -50)" />
        <rect x={-17} y={-19} width={34} height={3.5} fill="#e6b51e" />
      </g>
      {/* boiling over: rice foam rising and spilling */}
      <g fill="#fffdf6" stroke="#e8dcc0" strokeWidth={0.8}>
        <circle cx={-12} cy={-32} r={8} />
        <circle cx={0} cy={-37} r={10} />
        <circle cx={12} cy={-32} r={8} />
        <circle cx={-4} cy={-46} r={6} />
        <circle cx={7} cy={-48} r={5} />
        <path d="M -20 -26 Q -26 -14 -21 -8 Q -16 -14 -15 -25 Z" />
        <path d="M 19 -26 Q 25 -12 20 -6 Q 15 -13 15 -25 Z" />
      </g>
    </g>
  );
}

/** Two crossed sugarcane stalks (karumbu) with their leaves. */
function Sugarcane() {
  const stalk = (rot: number) => (
    <g transform={`rotate(${rot})`}>
      <rect x={-4.5} y={-46} width={9} height={92} rx={4} fill="url(#fxCane)" stroke="#2a0f20" strokeWidth={1.2} />
      {[-30, -12, 6, 24].map((y) => <line key={y} x1={-4.5} y1={y} x2={4.5} y2={y} stroke="#e7c9a0" strokeWidth={1.6} opacity={0.8} />)}
      <path d="M 0 -44 Q -18 -66 -30 -62" stroke="#3f9a33" strokeWidth={4} fill="none" strokeLinecap="round" />
      <path d="M 0 -44 Q 14 -70 26 -70" stroke="#4fae3d" strokeWidth={4} fill="none" strokeLinecap="round" />
      <path d="M 0 -44 Q 4 -62 -4 -76" stroke="#2f7f29" strokeWidth={3.4} fill="none" strokeLinecap="round" />
    </g>
  );
  return (
    <g transform="translate(0 10) scale(0.82)">
      {stalk(-18)}
      {stalk(18)}
      <rect x={-12} y={8} width={24} height={6} rx={2} fill="#e6b51e" />
    </g>
  );
}

/** Agal vilakku: a clay oil lamp with its flame. */
function Diya({ s = 1 }: { s?: number }) {
  return (
    <g transform={`scale(${s})`}>
      <circle cy={-14} r={18} fill="url(#fxGlow)" />
      <path className="fx-flame" d="M 0 -30 C 7 -20 6 -12 0 -9 C -6 -12 -7 -20 0 -30 Z" fill="url(#fxFlame)" />
      <path d="M -20 -6 Q -18 10 0 12 Q 18 10 22 -6 Q 26 -9 30 -11 Q 22 -4 20 -6 Z" fill="url(#fxClay)" stroke="#4a1a08" strokeWidth={1.4} />
      <path d="M -20 -6 Q 0 -1 20 -6" stroke="#4a1a08" strokeWidth={1.2} fill="#f3c04c" />
      {[-12, -4, 4, 12].map((x) => <circle key={x} cx={x} cy={4} r={1.6} fill="#fffaf0" />)}
    </g>
  );
}

/** Flower rangoli with a lamp at its heart. */
function Rangoli() {
  const petals = (r: number, n: number, rx: number, ry: number, fill: string, off = 0) =>
    Array.from({ length: n }, (_, i) => <ellipse key={i} rx={rx} ry={ry} fill={fill} transform={`rotate(${(360 / n) * i + off}) translate(0 ${-r})`} />);
  return (
    <g>
      <circle r={44} fill="none" stroke="#fffaf0" strokeWidth={2} strokeDasharray="1 6" strokeLinecap="round" />
      {petals(28, 8, 9, 15, '#d63a7a')}
      {petals(22, 8, 7, 12, '#f08a1c', 22.5)}
      {petals(14, 8, 5, 9, '#f6c343')}
      {petals(36, 16, 2.6, 2.6, '#3fae5a')}
      <circle r={10} fill="#2457a6" />
      <g transform="translate(0 4)"><Diya s={0.42} /></g>
    </g>
  );
}

/** Small twinkles for the Deepavali night sky. */
const STARS: [number, number][] = [[-70, 200], [-20, 330], [770, 210], [720, 480], [300, -75], [420, 770], [180, 770], [520, -20], [-75, 520], [775, 330]];

export const FestiveDeco = memo(function FestiveDeco({ kind, plus, rotate }: { kind: Kind; plus: boolean; rotate: number }) {
  const corners = plus ? QUADRANTS : FRAME_CORNERS;
  const cornerScale = plus ? 2 : 0.7;
  return (
    <g className={`festive ${kind}`} transform={`rotate(${-rotate} 350 350)`} pointerEvents="none" aria-hidden>
      <defs>
        <radialGradient id="fxClay" cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#e08a4e" />
          <stop offset=".6" stopColor="#b5532a" />
          <stop offset="1" stopColor="#7a2f12" />
        </radialGradient>
        <linearGradient id="fxFlame" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#e2471a" />
          <stop offset=".55" stopColor="#f6a21e" />
          <stop offset="1" stopColor="#fff1a8" />
        </linearGradient>
        <radialGradient id="fxGlow">
          <stop offset="0" stopColor="#ffd36b" stopOpacity=".55" />
          <stop offset="1" stopColor="#ffd36b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="fxCane" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3b1630" />
          <stop offset=".5" stopColor="#7a3460" />
          <stop offset="1" stopColor="#3b1630" />
        </linearGradient>
      </defs>
      {kind === 'pongal' ? (
        <>
          {corners.map(([x, y], i) => (
            <g key={i} transform={`translate(${x} ${y}) scale(${cornerScale})`}>
              {plus && <g transform="scale(1.25)" opacity={0.5}><Kolam /></g>}
              {i === 0 || i === 3 ? <PongalPot /> : <Sugarcane />}
            </g>
          ))}
          {EDGES.map(([x, y], i) => <g key={`e${i}`} transform={`translate(${x} ${y}) scale(0.8)`}><Kolam /></g>)}
        </>
      ) : (
        <>
          {STARS.map(([x, y], i) => <path key={`s${i}`} className="fx-twinkle" style={{ animationDelay: `${i * 0.37}s` }} transform={`translate(${x} ${y})`} d="M 0 -6 L 1.5 -1.5 L 6 0 L 1.5 1.5 L 0 6 L -1.5 1.5 L -6 0 L -1.5 -1.5 Z" fill="#ffe9a8" />)}
          {corners.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y}) scale(${cornerScale})`}><Rangoli /></g>)}
          {EDGES.map(([x, y], i) => <g key={`e${i}`} transform={`translate(${x} ${y + 8})`}><Diya s={1.25} /></g>)}
          {plus && QUADRANTS.flatMap(([x, y], i) => [-1, 1].map((d) => <g key={`q${i}${d}`} transform={`translate(${x + d * 110} ${y + 110})`}><Diya s={1.3} /></g>))}
        </>
      )}
    </g>
  );
});
