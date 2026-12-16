// Small shared pieces so every chart in the app reads the same way:
// hairline grid, dashed reference lines in secondary ink with their name and value,
// 4px rounded data ends, 2px surface rings on markers, and a hover position helper.
import { useRef, useState } from 'react';

export const GRID = 'rgba(11,36,66,.08)';
export const SURFACE = '#f4f9fd';

/** Bar path with a rounded data end and a square baseline. Vertical bars grow up from y0. */
export function colPath(x: number, w: number, yTop: number, y0: number, r = 4) {
  const h = y0 - yTop;
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y0}V${yTop + rr}Q${x},${yTop} ${x + rr},${yTop}H${x + w - rr}Q${x + w},${yTop} ${x + w},${yTop + rr}V${y0}Z`;
}

/** Horizontal bar from a center baseline x0 to x1 (either side), rounded only at the far end. */
export function barPath(x0: number, x1: number, y: number, h: number, r = 4) {
  const w = Math.abs(x1 - x0);
  if (w < 0.5) return '';
  const rr = Math.min(r, w, h / 2);
  if (x1 > x0) return `M${x0},${y}H${x1 - rr}Q${x1},${y} ${x1},${y + rr}V${y + h - rr}Q${x1},${y + h} ${x1 - rr},${y + h}H${x0}Z`;
  return `M${x0},${y}H${x1 + rr}Q${x1},${y} ${x1},${y + rr}V${y + h - rr}Q${x1},${y + h} ${x1 + rr},${y + h}H${x0}Z`;
}

/** A horizontal threshold line across the plot, named at the right end. */
export function RefLine({ x1, x2, y, label, below }: { x1: number; x2: number; y: number; label: string; below?: boolean }) {
  return (
    <g className="refline">
      <line x1={x1} x2={x2} y1={y} y2={y} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="6 4" />
      <text x={x2} y={below ? y + 14 : y - 6} textAnchor="end">{label}</text>
    </g>
  );
}

/** Gradient that fades a band out to the right, for ranges that continue past the axis. */
export function FadeRight({ id, color }: { id: string; color: string }) {
  return (
    <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stopColor={color} stopOpacity={1} />
      <stop offset="0.55" stopColor={color} stopOpacity={0.7} />
      <stop offset="1" stopColor={color} stopOpacity={0} />
    </linearGradient>
  );
}

/** Track the pointer's x position in viewBox units over an SVG. */
export function useHoverX(W: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [hx, setHx] = useState<number | null>(null);
  const on = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setHx(((e.clientX - r.left) / r.width) * W);
  };
  return {
    hx,
    props: { ref, onPointerMove: on, onPointerDown: on, onPointerLeave: () => setHx(null), style: { touchAction: 'pan-y' as const } },
  };
}

/** A small floating label box inside an SVG, kept within [minX, maxX]. */
export function Tip({ x, y, lines, minX, maxX }: { x: number; y: number; lines: string[]; minX: number; maxX: number }) {
  const w = Math.max(...lines.map((l) => l.length)) * 6.6 + 16;
  const h = lines.length * 16 + 8;
  const left = x + 10 + w > maxX ? x - 10 - w : x + 10;
  const lx = Math.max(minX, left);
  return (
    <g className="tip" pointerEvents="none">
      <rect x={lx} y={y} width={w} height={h} rx={6} />
      {lines.map((l, i) => <text key={i} x={lx + 8} y={y + 17 + i * 16} className={i === 0 ? 'tip-h' : undefined}>{l}</text>)}
    </g>
  );
}

export function LegendKey({ kind, color, label }: { kind: 'bar' | 'line' | 'dash' | 'dot' | 'tick' | 'band' | 'fade' | 'strip'; color: string; label: string }) {
  const s: React.CSSProperties = {};
  if (kind === 'bar') Object.assign(s, { background: color, width: 10, height: 12, borderRadius: '3px 3px 0 0' });
  if (kind === 'band') Object.assign(s, { background: color, width: 18, height: 8, borderRadius: 3 });
  if (kind === 'fade') Object.assign(s, { background: `linear-gradient(90deg, ${color}, transparent)`, width: 22, height: 8, borderRadius: 3 });
  if (kind === 'line') Object.assign(s, { background: color, width: 18, height: 2, borderRadius: 1 });
  if (kind === 'dash') Object.assign(s, { background: 'none', borderTop: `2px dashed ${color}`, width: 18, height: 0, borderRadius: 0 });
  if (kind === 'dot') Object.assign(s, { background: color, width: 8, height: 8, borderRadius: 4, boxShadow: `0 0 0 2px ${SURFACE}` });
  if (kind === 'tick') Object.assign(s, { background: color, width: 3, height: 12, borderRadius: 1.5 });
  if (kind === 'strip') Object.assign(s, { background: color, width: 18, height: 3, borderRadius: 1.5 });
  return <span><i style={s} />{label}</span>;
}
