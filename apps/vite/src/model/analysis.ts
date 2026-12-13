// Deterministic analyses for the Stats screen: heat balance per body part and one-at-a-time
// sensitivity. Both use the "typical person" draw (every random factor at its central value),
// scaled by the personal perfusion multiplier and the midpoint of any risk-factor ranges.
import {
  ACTIVITY_PERF, BLOOD_C, FROSTBITE_C, FROSTBITE_EARLY_C, PART_SPECS, PARTS, RISK_FACTORS,
  type Activity, type Boots, type Conditions, type Gloves, type Headwear, type PartId,
} from './params';
import { HORIZON_MIN, type Personal } from './forecast';
import { simulatePart, surfaceBreakdown, TYPICAL, type Draw, type SurfaceBreakdown } from './thermal';

export const CLO = 0.155; // m²·K/W per clo

export function typicalDraw(personal: Personal): Draw {
  let perfusion = personal.perfusionMult;
  for (const rf of personal.riskFactors) { const [lo, hi] = RISK_FACTORS[rf].perf; perfusion *= (lo + hi) / 2; }
  return { ...TYPICAL, perfusion, windExposure: 0.78 };
}

export interface HeatBalance extends SurfaceBreakdown {
  part: PartId;
  /** Initial heat loss to air at the starting skin temperature, W/m². */
  q0: number;
  /** Warm-state perfusion coefficient after activity and personal scaling, W/(m²·K). */
  wWarm: number;
  /** Initial heat delivered by blood, W/m² (warm vessels, starting core temperature). */
  qBlood0: number;
  /** Skin temperature after 240 min (≈ steady state), °C. */
  skin240: number;
  tImpair: number;
  tFrost: number;
}

export function heatBalance(c: Conditions, personal: Personal): HeatBalance[] {
  const d = typicalDraw(personal);
  return PARTS.map((part) => {
    const s = PART_SPECS[part];
    const b = surfaceBreakdown(part, c, d);
    const r = simulatePart(part, c, d, { minutes: HORIZON_MIN, stopEarly: false }, { impair: s.impairC, frost: FROSTBITE_C, frostEarly: FROSTBITE_EARLY_C });
    const wWarm = s.wWarm * d.perfusion * ACTIVITY_PERF[c.activity];
    return {
      part, ...b,
      q0: b.U * (s.Ts0 - c.airC),
      wWarm,
      qBlood0: wWarm * (BLOOD_C - s.Tc0),
      skin240: r.finalSkin,
      tImpair: r.tImpair,
      tFrost: r.tFrost,
    };
  });
}

function typicalTimes(c: Conditions, d: Draw) {
  const out = {} as Record<PartId, { impair: number; frost: number }>;
  for (const part of PARTS) {
    const s = PART_SPECS[part];
    const r = simulatePart(part, c, d, { minutes: HORIZON_MIN }, { impair: s.impairC, frost: FROSTBITE_C, frostEarly: FROSTBITE_EARLY_C });
    out[part] = { impair: r.tImpair, frost: r.tFrost };
  }
  return out;
}

export interface SensMetric { handsImpair: number; earliestFrost: number; earliestPart: PartId }
function metric(c: Conditions, d: Draw): SensMetric {
  const t = typicalTimes(c, d);
  const earliestPart = PARTS.reduce((a, p) => (t[p].frost < t[a].frost ? p : a), 'hands' as PartId);
  return { handsImpair: t.hands.impair, earliestFrost: t[earliestPart].frost, earliestPart };
}

export interface SensRow { factor: string; down: { label: string; m: SensMetric } | null; up: { label: string; m: SensMetric } | null }

const step = <T extends string>(order: T[], v: T, dir: -1 | 1): T | null => {
  const i = order.indexOf(v) + dir;
  return i >= 0 && i < order.length ? order[i] : null;
};

/**
 * One-at-a-time sensitivity: move each input one notch in each direction and re-run the typical
 * person. "down" is the colder / less protected direction.
 */
export function sensitivity(c: Conditions, personal: Personal): { base: SensMetric; rows: SensRow[] } {
  const d = typicalDraw(personal);
  const base = metric(c, d);
  const run = (patch: Partial<Conditions>, dd: Draw = d) => metric({ ...c, ...patch }, dd);
  const gl: Gloves[] = ['none', 'liner', 'insulated', 'mittens'];
  const bo: Boots[] = ['sneakers', 'insulated', 'winter'];
  const hw: Headwear[] = ['none', 'hat', 'hatMask'];
  const ac: Activity[] = ['rest', 'walking', 'active'];
  const gear = <T extends string>(name: string, order: T[], key: keyof Conditions, labels: Record<string, string>): SensRow => {
    const v = c[key] as T;
    const dn = step(order, v, -1), up = step(order, v, 1);
    return {
      factor: name,
      down: dn ? { label: labels[dn], m: run({ [key]: dn } as Partial<Conditions>) } : null,
      up: up ? { label: labels[up], m: run({ [key]: up } as Partial<Conditions>) } : null,
    };
  };
  const rows: SensRow[] = [
    { factor: 'Air temperature', down: { label: '−5 °C', m: run({ airC: c.airC - 5 }) }, up: { label: '+5 °C', m: run({ airC: c.airC + 5 }) } },
    { factor: 'Wind (10 m)', down: { label: '+3 m/s', m: run({ windMs: c.windMs + 3 }) }, up: { label: '−3 m/s', m: run({ windMs: Math.max(0, c.windMs - 3) }) } },
    { factor: 'Wetness', down: c.wet ? null : { label: 'wet', m: run({ wet: true }) }, up: c.wet ? { label: 'dry', m: run({ wet: false }) } : null },
    gear('Gloves', gl, 'gloves', { none: 'bare', liner: 'liner', insulated: 'insulated', mittens: 'mittens' }),
    gear('Boots', bo, 'boots', { sneakers: 'sneakers', insulated: 'insulated', winter: 'winter' }),
    gear('Headwear', hw, 'headwear', { none: 'none', hat: 'hat', hatMask: 'hat + mask' }),
    gear('Activity', ac, 'activity', { rest: 'standing', walking: 'walking', active: 'shoveling' }),
    { factor: 'Blood flow (person)', down: { label: '×0.7', m: run({}, { ...d, perfusion: d.perfusion * 0.7 }) }, up: { label: '×1.3', m: run({}, { ...d, perfusion: d.perfusion * 1.3 }) } },
  ];
  return { base, rows };
}
