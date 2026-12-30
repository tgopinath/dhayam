/**
 * Draw-on-the-board overlay. Strokes are stored in board coordinates (0..1, unrotated) so every
 * player sees them on the same squares even when their board is turned to face them. Each stroke
 * holds for a moment and then fades away.
 */
import { useEffect, useRef } from 'react';
import type { Stroke } from '../net/protocol';

type Live = Stroke & { born: number; owner: string };

/** Turn a point (0..1 board space) round the board centre by `deg`, clockwise on screen. */
const turn = ([x, y]: [number, number], deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [0.5 + (x - 0.5) * c - (y - 0.5) * s, 0.5 + (x - 0.5) * s + (y - 0.5) * c];
};

export const annotationBus = {
  listeners: new Set<(s: Stroke, from: string) => void>(),
  emit(s: Stroke, from: string) {
    for (const l of this.listeners) l(s, from);
  },
};

export function Annotate({ active, color, rotateDeg, seconds, onStroke }: { active: boolean; color: string; /** board rotation in degrees (90 per side on the square boards, 60 on the Big table) */ rotateDeg: number; seconds: number; onStroke: (s: Stroke) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef(new Map<string, Live>());
  const drawing = useRef<Live | null>(null);
  const lastSent = useRef(0);
  const rot = useRef(rotateDeg);
  rot.current = rotateDeg;

  useEffect(() => {
    const off = (s: Stroke, from: string) => strokes.current.set(s.id, { ...s, born: performance.now(), owner: from });
    annotationBus.listeners.add(off);
    return () => void annotationBus.listeners.delete(off);
  }, []);

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const hold = seconds * 1000 * 0.65;
    const fade = seconds * 1000 * 0.35;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const now = performance.now();
      for (const [id, s] of strokes.current) {
        const age = s === drawing.current ? 0 : now - s.born;
        if (age > hold + fade) {
          strokes.current.delete(id);
          continue;
        }
        const alpha = age < hold ? 1 : 1 - (age - hold) / fade;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width * (w / 360);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.shadowColor = 'rgba(0,0,0,.45)';
        ctx.shadowBlur = 4;
        ctx.beginPath();
        s.points.forEach((p, i) => {
          const [x, y] = turn(p, rot.current);
          if (i === 0) ctx.moveTo(x * w, y * h);
          else ctx.lineTo(x * w, y * h);
        });
        if (s.points.length === 1) {
          const [x, y] = turn(s.points[0], rot.current);
          ctx.lineTo(x * w + 0.1, y * h);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [seconds]);

  const point = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    const p: [number, number] = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
    return turn(p, -rot.current);
  };

  const send = (final: boolean) => {
    const s = drawing.current;
    if (!s) return;
    const now = performance.now();
    if (!final && now - lastSent.current < 80) return;
    lastSent.current = now;
    onStroke({ id: s.id, color: s.color, width: s.width, points: s.points.slice(0, 400), done: final });
  };

  return (
    <canvas
      ref={canvas}
      className={`annotate ${active ? 'on' : ''}`}
      onPointerDown={(e) => {
        if (!active) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const s: Live = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, color, width: 5, points: [point(e)], done: false, born: performance.now(), owner: 'me' };
        drawing.current = s;
        strokes.current.set(s.id, s);
      }}
      onPointerMove={(e) => {
        const s = drawing.current;
        if (!s || s.points.length >= 400) return;
        s.points.push(point(e));
        send(false);
      }}
      onPointerUp={() => {
        const s = drawing.current;
        if (!s) return;
        s.born = performance.now();
        send(true);
        drawing.current = null;
      }}
      onPointerCancel={() => (drawing.current = null)}
      aria-hidden
    />
  );
}
