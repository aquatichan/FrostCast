import { memo, useMemo } from 'react';
import type { PartId } from '../model/params';

/*
  A low-poly human, built procedurally: every body segment is a tube of cross-sections,
  each section split into a few columns with a fake depth (z), triangulated, and shaded
  flat from one light. Ears, nose, hands and feet take a color from their forecast skin
  temperature; the rest of the body is ice.
*/

type V3 = [number, number, number];
type Zone = PartId | 'body';
interface Tri { pts: [V3, V3, V3]; zone: Zone }
interface Sec { x: number; y: number; w: number }

const COLS4 = [-1, -0.35, 0.35, 1];
const COLS6 = [-1, -0.62, -0.22, 0.22, 0.62, 1];

/** Deterministic small noise so the facets look hand-modeled rather than lathed. */
function noise(a: number, b: number, c: number) {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

function tube(secs: Sec[], cols: number[], depth: number, zone: Zone, seed: number): Tri[] {
  const grid: V3[][] = secs.map((s, i) => {
    const a = secs[Math.max(0, i - 1)], b = secs[Math.min(secs.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    // perpendicular, pointing to +x for a downward axis
    const px = dy >= 0 ? dy : -dy, py = dy >= 0 ? -dx : dx;
    return cols.map((u, j) => {
      const edge = Math.abs(u) === 1;
      const jx = edge ? 0 : noise(seed, i, j) * 0.5;
      const jz = edge ? 0 : noise(seed + 9, i, Math.abs(u) * 10) * s.w * 0.12;
      return [s.x + px * u * s.w + jx, s.y + py * u * s.w, depth * s.w * Math.sqrt(Math.max(0, 1 - u * u)) + jz] as V3;
    });
  });
  const tris: Tri[] = [];
  for (let i = 0; i < grid.length - 1; i++) {
    for (let j = 0; j < cols.length - 1; j++) {
      const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
      if ((i + j) % 2 === 0) { tris.push({ pts: [a, b, c], zone }, { pts: [a, c, d], zone }); }
      else { tris.push({ pts: [a, b, d], zone }, { pts: [b, c, d], zone }); }
    }
  }
  return tris;
}

const mirror = (secs: Sec[]): Sec[] => secs.map((s) => ({ ...s, x: 120 - s.x }));

const HEAD: Sec[] = [
  { x: 60, y: 9, w: 2 }, { x: 60, y: 13, w: 8 }, { x: 60, y: 19, w: 12.5 }, { x: 60, y: 26, w: 14 },
  { x: 60, y: 33, w: 13.5 }, { x: 60, y: 40, w: 11.5 }, { x: 60, y: 46, w: 8 }, { x: 60, y: 50, w: 4 },
];
const NECK: Sec[] = [{ x: 60, y: 45, w: 5.5 }, { x: 60, y: 52, w: 6.5 }, { x: 60, y: 59, w: 8.5 }];
const TORSO: Sec[] = [
  { x: 60, y: 55, w: 11 }, { x: 60, y: 60, w: 21 }, { x: 60, y: 66, w: 23 }, { x: 60, y: 80, w: 21 },
  { x: 60, y: 96, w: 18 }, { x: 60, y: 112, w: 16.5 }, { x: 60, y: 126, w: 18 }, { x: 60, y: 140, w: 19 }, { x: 60, y: 147, w: 12 },
];
const ARM: Sec[] = [
  { x: 79, y: 60, w: 2.5 }, { x: 83, y: 66, w: 6 }, { x: 87, y: 82, w: 5.8 }, { x: 91, y: 100, w: 5 },
  { x: 94, y: 116, w: 4.6 }, { x: 97, y: 131, w: 4 }, { x: 99, y: 139, w: 3.6 },
];
const HAND: Sec[] = [{ x: 99, y: 138, w: 3.8 }, { x: 101, y: 145, w: 5 }, { x: 102, y: 152, w: 5.3 }, { x: 102, y: 158, w: 4.2 }, { x: 101, y: 164, w: 1.6 }];
const LEG: Sec[] = [
  { x: 67, y: 138, w: 9 }, { x: 69, y: 158, w: 9.5 }, { x: 70, y: 178, w: 8 }, { x: 71, y: 196, w: 6.5 },
  { x: 71.5, y: 214, w: 6.5 }, { x: 72, y: 232, w: 5 }, { x: 72, y: 244, w: 4.2 },
];
const FOOT: Sec[] = [{ x: 72, y: 242, w: 4.4 }, { x: 72.5, y: 248, w: 6 }, { x: 73.5, y: 255, w: 7.5 }, { x: 74, y: 260, w: 7.3 }, { x: 74, y: 264, w: 5 }];
const EAR: Sec[] = [{ x: 73.5, y: 22, w: 1 }, { x: 75.5, y: 26, w: 2.6 }, { x: 76.2, y: 31, w: 2.8 }, { x: 75.2, y: 36, w: 2 }, { x: 73.5, y: 40, w: 0.8 }];
const NOSE: Sec[] = [{ x: 60, y: 26, w: 0.8 }, { x: 60, y: 30, w: 1.8 }, { x: 60, y: 33.5, w: 2.2 }, { x: 60, y: 36, w: 1.9 }, { x: 60, y: 37.5, w: 0.7 }];

/** Back to front: what is drawn later covers what came before. */
function buildMesh(): Tri[] {
  return [
    ...tube(LEG, COLS4, 0.8, 'body', 1), ...tube(mirror(LEG), COLS4, 0.8, 'body', 2),
    ...tube(FOOT, COLS4, 0.7, 'feet', 3), ...tube(mirror(FOOT), COLS4, 0.7, 'feet', 4),
    ...tube(EAR, COLS4, 0.6, 'ears', 5), ...tube(mirror(EAR), COLS4, 0.6, 'ears', 6),
    ...tube(TORSO, COLS6, 0.55, 'body', 7),
    ...tube(NECK, COLS4, 0.7, 'body', 8),
    ...tube(HEAD, COLS6, 0.9, 'body', 9),
    ...tube(NOSE, COLS4, 1.8, 'nose', 10),
    ...tube(ARM, COLS4, 0.9, 'body', 11), ...tube(mirror(ARM), COLS4, 0.9, 'body', 12),
    ...tube(HAND, COLS4, 0.8, 'hands', 13), ...tube(mirror(HAND), COLS4, 0.8, 'hands', 14),
  ];
}

// Light from upper left, in front.
const L = (() => { const v: V3 = [-0.45, -0.65, 0.9]; const n = Math.hypot(...v); return v.map((x) => x / n) as V3; })();

function shadeOf([a, b, c]: [V3, V3, V3]) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
  const len = Math.hypot(...n) || 1;
  return Math.max(0, (n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / len);
}

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const ICE = hex('#cfe0ef');

function lit(base: RGB, k: number) {
  const f = 0.62 + 0.5 * k;
  const spec = k > 0.9 ? (k - 0.9) * 2.2 : 0; // a glint on faces turned to the light
  const ch = (x: number) => Math.round(Math.min(255, x * f + 255 * spec * 0.35));
  return `rgb(${ch(base[0])},${ch(base[1])},${ch(base[2])})`;
}

/**
 * Skin temperature to color, relative to each part's own impairment threshold.
 * Warm skin reads as the ice body, the threshold is glacier blue, 2 °C is deep ink, and the
 * frostbite threshold (−0.55 °C) is frostbite red, so red on the body matches the red numbers.
 */
export function tempColor(tC: number, impairC: number): RGB {
  const stops: [number, RGB][] = [
    [30, ICE],
    [impairC, hex('#3a86d4')],
    [2, hex('#1b406c')],
    [-0.55, hex('#e0533a')],
  ];
  if (tC >= stops[0][0]) return stops[0][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i], [t1, c1] = stops[i + 1];
    if (tC <= t0 && tC >= t1) {
      const f = (t0 - tC) / (t0 - t1);
      return [0, 1, 2].map((k) => c0[k] + (c1[k] - c0[k]) * f) as RGB;
    }
  }
  return stops[stops.length - 1][1];
}

const MESH = buildMesh();
const SHADE = MESH.map((t) => shadeOf(t.pts));

export type { RGB };
/** Lit polygons in figure units (120 × 272), back to front. Shared by the page and the share image. */
export function figurePolygons(colors: Record<PartId, RGB>) {
  return MESH.map((t, i) => {
    const base = t.zone === 'body' ? ICE : colors[t.zone];
    return { pts: t.pts.map((p) => [p[0], p[1]] as [number, number]), fill: lit(base, SHADE[i]), zone: t.zone };
  });
}

export const LowPolyFigure = memo(function LowPolyFigure({ colors, onPick, labels }: {
  colors: Record<PartId, RGB>;
  onPick?: (p: PartId) => void;
  labels: Record<PartId, string>;
}) {
  const polys = useMemo(() => figurePolygons(colors).map((p) => ({
    d: p.pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '), fill: p.fill, zone: p.zone,
  })), [colors]);
  return (
    <svg viewBox="0 0 120 272" role="img" aria-label={`Low-poly body. ${(['hands', 'feet', 'ears', 'nose'] as PartId[]).map((p) => labels[p]).join('. ')}`}>
      <ellipse cx="60" cy="266" rx="30" ry="3.5" fill="rgba(11,36,66,.12)" />
      {polys.map((p, i) => (
        <polygon key={i} points={p.d} fill={p.fill} stroke={p.fill} strokeWidth={0.35} strokeLinejoin="round"
          className={p.zone === 'body' ? undefined : 'lp-zone'}
          onClick={p.zone !== 'body' && onPick ? () => onPick(p.zone as PartId) : undefined} />
      ))}
    </svg>
  );
});
