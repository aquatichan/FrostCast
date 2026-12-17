import { memo } from 'react';
import type { PartId } from '../model/params';

/*
  Small low-poly illustrations in the same flat-shaded style as the figure: each shape is a
  handful of triangles, each triangle one of four tones of a base color (light from the top
  left). Used as the picture beside every diagram's title.
*/

type P = [number, number];
type Tri = [P, P, P, number];

const mix = (hex: string, to: number, f: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * f));
  return `rgb(${c.join(',')})`;
};
/** tone 0 = lit, 1 = soft, 2 = base, 3 = shade */
const tone = (base: string, t: number) => (t === 0 ? mix(base, 255, 0.5) : t === 1 ? mix(base, 255, 0.22) : t === 2 ? base : mix(base, 11, 0.28));

const quad = (a: P, b: P, c: P, d: P, t1: number, t2: number): Tri[] => [[a, b, c, t1], [a, c, d, t2]];
const fan = (o: P, ring: P[], tones: number[]): Tri[] =>
  ring.map((p, i) => [o, p, ring[(i + 1) % ring.length], tones[i % tones.length]] as Tri);

const ICE = '#a9c6e2';
const INK = '#36506e';
const RED = '#d9533a';
const BLUE = '#2f74c0';

interface Shape { tris: Tri[]; base: string; extra?: (base: string) => React.ReactNode }

function hand(base: string): Shape {
  return {
    base,
    tris: [
      ...quad([15, 9.5], [18, 9], [18.5, 24], [14, 24], 0, 1),
      ...quad([19.5, 6], [23.5, 6], [24, 24], [19, 24], 0, 2),
      ...quad([25, 8], [28.5, 8], [29, 24], [24.5, 24], 1, 2),
      ...quad([30, 13], [33, 13], [33.5, 24], [29.5, 24], 1, 3),
      ...quad([8, 23], [14, 30], [14, 36], [6, 26.5], 1, 3),
      ...fan([24, 32], [[14, 24], [34, 24], [33, 40], [15, 40]], [0, 2, 3, 1]),
      ...quad([17, 40], [31, 40], [30, 46], [18, 46], 2, 3),
    ],
  };
}

function foot(base: string): Shape {
  return {
    base,
    tris: [
      ...quad([16, 4], [27, 4], [27.5, 26], [15, 27], 0, 1),
      ...fan([25, 34], [[15, 27], [27.5, 26], [40, 31], [44, 37], [43, 42], [12, 42], [11, 33]], [1, 0, 2, 2, 3, 3, 1]),
    ],
  };
}

function ear(base: string): Shape {
  return {
    base,
    tris: [
      ...fan([25, 21], [[24, 5], [33, 8], [38, 16], [36, 26], [30, 32], [27, 41], [20, 43], [16, 38], [20, 31], [16, 23], [15, 14], [18, 8]], [0, 1, 2, 2, 3, 3, 2, 3, 1, 1, 0, 0]),
      [[22, 13], [30, 13], [27, 25], 3],
      [[22, 13], [27, 25], [23, 28], 2],
    ],
  };
}

function nose(base: string): Shape {
  return {
    base: ICE,
    tris: fan([19, 20], [[12, 4], [26, 4], [28, 14], [28, 27], [28, 33], [22, 37], [12, 37]], [0, 1, 1, 2, 3, 3, 2]),
    extra: () => (
      <>
        <polygon points="28,13 37,27 28,27" fill={tone(base, 1)} stroke={tone(base, 1)} strokeWidth={0.4} />
        <polygon points="28,27 37,27 31,31" fill={tone(base, 3)} stroke={tone(base, 3)} strokeWidth={0.4} />
      </>
    ),
  };
}

const PART_SHAPES: Record<PartId, (c: string) => Shape> = { hands: hand, feet: foot, ears: ear, nose };

const SHAPES: Record<string, () => Shape> = {
  phone: () => ({
    base: INK,
    tris: [
      ...fan([24, 24], [[14, 4], [34, 4], [34, 44], [14, 44]], [0, 2, 3, 1]),
    ],
    extra: () => (
      <>
        <polygon points="17,8 31,8 31,37 17,37" fill="#dbe9f6" />
        <polygon points="17,8 31,8 17,24" fill="#f2f8fd" />
        <polygon points="20,28 28,28 28,32 20,32" fill="none" stroke={INK} strokeWidth={1.2} />
        <polygon points="20.8,28.8 23.5,28.8 23.5,31.2 20.8,31.2" fill={RED} />
        <polygon points="22,40 26,40 26,41.5 22,41.5" fill={tone(INK, 0)} />
      </>
    ),
  }),
  thermometer: () => ({
    base: RED,
    tris: [
      ...quad([21, 6], [27, 6], [27, 32], [21, 32], 0, 1),
      ...fan([24, 38], [[24, 30], [30, 33], [31, 39], [28, 45], [20, 45], [17, 39], [18, 33]], [0, 1, 2, 3, 3, 2, 1]),
    ],
    extra: () => <polygon points="22.5,8 25.5,8 25.5,30 22.5,30" fill="#f4f8fc" opacity={0.75} />,
  }),
  clock: () => ({
    base: BLUE,
    tris: fan([24, 24], [[24, 4], [38, 10], [44, 24], [38, 38], [24, 44], [10, 38], [4, 24], [10, 10]], [0, 1, 2, 3, 3, 2, 1, 0]),
    extra: () => (
      <>
        <circle cx={24} cy={24} r={13} fill="#eef5fc" />
        <path d="M24 24V15M24 24l7 4" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
      </>
    ),
  }),
  calendar: () => ({
    base: BLUE,
    tris: [...quad([6, 10], [42, 10], [42, 18], [6, 18], 1, 2), ...fan([24, 31], [[6, 18], [42, 18], [42, 44], [6, 44]], [0, 1, 3, 1])],
    extra: () => (
      <>
        <polygon points="9,21 39,21 39,41 9,41" fill="#eef5fc" />
        {[0, 1, 2, 3].map((i) => [0, 1].map((j) => (
          <polygon key={`${i}${j}`} points={`${12 + i * 7},${25 + j * 8} ${17 + i * 7},${25 + j * 8} ${17 + i * 7},${30 + j * 8} ${12 + i * 7},${30 + j * 8}`}
            fill={i === 1 && j === 0 ? RED : tone(BLUE, 1)} />
        )))}
        <path d="M15 6v8M33 6v8" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
      </>
    ),
  }),
  crew: () => ({
    base: BLUE,
    tris: [
      ...fan([16, 15], [[16, 8], [22, 12], [21, 20], [11, 20], [10, 12]], [0, 1, 3, 2, 0]),
      ...fan([16, 33], [[9, 24], [23, 24], [27, 40], [5, 40]], [1, 2, 3, 0]),
      ...fan([32, 17], [[32, 10], [38, 14], [37, 22], [27, 22], [26, 14]], [0, 2, 3, 1, 0]),
      ...fan([33, 35], [[26, 26], [39, 26], [44, 42], [24, 42]], [2, 3, 3, 1]),
    ],
  }),
  cross: () => ({
    base: RED,
    tris: [
      ...quad([18, 5], [30, 5], [30, 18], [18, 18], 0, 1),
      ...quad([5, 18], [18, 18], [18, 30], [5, 30], 0, 1),
      ...fan([24, 24], [[18, 18], [30, 18], [30, 30], [18, 30]], [1, 2, 3, 2]),
      ...quad([30, 18], [43, 18], [43, 30], [30, 30], 2, 3),
      ...quad([18, 30], [30, 30], [30, 43], [18, 43], 2, 3),
    ],
  }),
  book: () => ({
    base: BLUE,
    tris: [
      ...quad([4, 10], [23, 14], [23, 42], [4, 38], 0, 1),
      ...quad([25, 14], [44, 10], [44, 38], [25, 42], 2, 3),
    ],
    extra: () => <path d="M9 18l10 2M9 24l10 2M9 30l10 2M29 20l10-2M29 26l10-2" stroke="#f4f8fc" strokeWidth={1.4} strokeLinecap="round" />,
  }),
  people: () => ({
    base: ICE,
    tris: [0, 1, 2].flatMap((i) => [0, 1].flatMap((j) => fan([10 + i * 14, 13 + j * 22], [[10 + i * 14, 6 + j * 22], [15 + i * 14, 10 + j * 22], [14 + i * 14, 20 + j * 22], [6 + i * 14, 20 + j * 22], [5 + i * 14, 10 + j * 22]], i === 1 && j === 0 ? [5, 5, 5, 5, 5] : [0, 1, 3, 2, 0]))) as Tri[],
  }),
  scales: () => ({
    base: BLUE,
    tris: [
      ...quad([23, 6], [25, 6], [25, 40], [23, 40], 1, 2),
      ...quad([6, 12], [42, 12], [42, 15], [6, 15], 0, 1),
      ...fan([10, 27], [[3, 25], [17, 25], [14, 31], [6, 31]], [1, 2, 3, 2]),
      ...fan([38, 27], [[31, 25], [45, 25], [42, 31], [34, 31]], [1, 2, 3, 2]),
      ...quad([16, 40], [32, 40], [34, 45], [14, 45], 2, 3),
    ],
    extra: () => <path d="M8 15L4 25M8 15l9 10M40 15l-9 10M40 15l5 10" stroke={INK} strokeWidth={1} />,
  }),
  snow: () => ({
    base: BLUE,
    tris: [0, 60, 120, 180, 240, 300].flatMap((a, i) => {
      const r = (d: number, deg: number): P => [24 + d * Math.cos((deg * Math.PI) / 180), 24 + d * Math.sin((deg * Math.PI) / 180)];
      return [[r(5, a - 30), r(20, a), r(5, a + 30), i % 2 ? 1 : 0], [r(5, a - 30), r(5, a + 30), [24, 24] as P, i % 2 ? 3 : 2]] as Tri[];
    }),
  }),
};

function draw(s: Shape) {
  return (
    <>
      {s.tris.map(([a, b, c, t], i) => {
        const fill = t === 5 ? RED : tone(s.base, t);
        return <polygon key={i} points={`${a[0]},${a[1]} ${b[0]},${b[1]} ${c[0]},${c[1]}`} fill={fill} stroke={fill} strokeWidth={0.4} strokeLinejoin="round" />;
      })}
      {s.extra?.(s.base)}
    </>
  );
}

export const PartArt = memo(function PartArt({ part, color, size = 40 }: { part: PartId; color: string; size?: number }) {
  return <svg className="lp-art" width={size} height={size} style={{ width: size, height: size }} viewBox="0 0 48 48" aria-hidden="true">{draw(PART_SHAPES[part](color))}</svg>;
});

const GEM: Record<'go' | 'careful' | 'stop', { base: string; glyph: string }> = {
  go: { base: '#2a8276', glyph: 'M15 24.5l6 6 12-13' },
  careful: { base: '#c98a12', glyph: 'M24 13v13M24 33v1.5' },
  stop: { base: '#d9533a', glyph: 'M17 17l14 14M31 17L17 31' },
};

/** Faceted hexagonal gem with a check, "!" or cross: the trip verdict's badge. */
export const VerdictGem = memo(function VerdictGem({ level, size = 44 }: { level: 'go' | 'careful' | 'stop'; size?: number }) {
  const g = GEM[level];
  const ring: P[] = [[24, 3], [42, 13.5], [42, 34.5], [24, 45], [6, 34.5], [6, 13.5]];
  const shape: Shape = { base: g.base, tris: fan([24, 24], ring, [0, 1, 2, 3, 2, 1]) };
  return (
    <svg className="lp-art" width={size} height={size} style={{ width: size, height: size }} viewBox="0 0 48 48" aria-hidden="true">
      {draw(shape)}
      <path d={g.glyph} fill="none" stroke="#fff" strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
});

export type ArtName = keyof typeof SHAPES;
export const Art = memo(function Art({ name, size = 40 }: { name: ArtName; size?: number }) {
  return <svg className="lp-art" width={size} height={size} style={{ width: size, height: size }} viewBox="0 0 48 48" aria-hidden="true">{draw(SHAPES[name]())}</svg>;
});
