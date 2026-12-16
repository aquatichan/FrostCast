import {
  ACTIVITY_PERF, BLOOD_C, BOOT_R, EAR_R, GLOVE_R, H_RAD, NOSE_R, PART_SPECS, WIND_10M_TO_BODY,
  type Conditions, type PartId,
} from './params';

/** Per-run random draws. 1 means "typical". */
export interface Draw {
  perfusion: number; // multiplies warm perfusion (person, personalization, risk factors)
  insulation: number; // multiplies gear insulation (fit, compression, age of gear)
  windExposure: number; // multiplies wind at the part (shelter, facing away, walking into it)
  wetness: number; // 0 dry … 1 soaked; only used when conditions.wet
  civd: number; // 0 none … ~0.35: perfusion floor (fraction of warm) once skin is cold
}

export const TYPICAL: Draw = { perfusion: 1, insulation: 1, windExposure: 1, wetness: 0.7, civd: 0.1 };

export function gearR(part: PartId, c: Conditions): number {
  switch (part) {
    case 'hands': return GLOVE_R[c.gloves];
    case 'feet': return BOOT_R[c.boots];
    case 'ears': return EAR_R[c.headwear];
    case 'nose': return NOSE_R[c.headwear];
  }
}

export interface SurfaceBreakdown {
  /** Wind speed reaching the part, m/s (10 m wind × 0.67 × part exposure × draw). */
  vPart: number;
  /** Dry gear insulation before wind and wetness, m²·K/W. */
  rDry: number;
  /** Gear insulation after wind pumping and wetness, m²·K/W. */
  rEff: number;
  /** Natural + forced convection, W/(m²·K). */
  hConv: number;
  /** Linearized radiation, W/(m²·K). */
  hRad: number;
  /** Evaporative add-on when wet, W/(m²·K). */
  hEvap: number;
  /** Overall skin → air conductance U = 1 / (R + 1/h), W/(m²·K). */
  U: number;
}

export function surfaceBreakdown(part: PartId, c: Conditions, d: Draw): SurfaceBreakdown {
  const s = PART_SPECS[part];
  const vPart = Math.max(0, c.windMs) * WIND_10M_TO_BODY * s.windExposure * d.windExposure;
  const rDry = gearR(part, c) * d.insulation;
  // Gear blocks part of the wind: a covered part only sees wind on its outer layer, and windy air
  // pumps through knit and fleece, cutting insulation (3% per m/s, floor 55%).
  let rEff = rDry > 0 ? rDry * Math.max(0.55, 1 - 0.03 * vPart) : 0;
  const hConv = s.natConv + s.convCoef * Math.pow(vPart, 0.62);
  const hDry = hConv + H_RAD;
  let hEvap = 0;
  if (c.wet) {
    // Wet gear loses up to 65% of its insulation; wet skin or fabric adds evaporative cooling (+≤50% of h).
    rEff *= 1 - 0.65 * d.wetness;
    hEvap = hDry * 0.5 * d.wetness;
  }
  const U = 1 / (rEff + 1 / (hDry + hEvap));
  return { vPart, rDry, rEff, hConv, hRad: H_RAD, hEvap, U };
}

/** Effective outward conductance from skin to air, W/(m²·K). */
export function outwardConductance(part: PartId, c: Conditions, d: Draw): number {
  return surfaceBreakdown(part, c, d).U;
}

export interface SimOptions {
  minutes: number;
  dtSec?: number;
  /** Record skin temperature every minute (index = minute). */
  trace?: boolean;
  /** Stop once both thresholds are crossed (default true). Off when the final temperature matters. */
  stopEarly?: boolean;
}

export interface SimResult {
  /** Minutes until skin first reaches each threshold, or Infinity if not within horizon. */
  tImpair: number;
  tFrost: number;
  tFrostEarly: number;
  skin?: Float32Array;
  finalSkin: number;
}

/**
 * Two-node model of one body part.
 *   Cc·dTc/dt = w(Ts)·(Tblood − Tc) − Kcs·(Tc − Ts)
 *   Cs·dTs/dt = Kcs·(Tc − Ts) − U·(Ts − Tair)
 * w falls from warm perfusion toward a floor as skin cools (vasoconstriction); the floor is
 * raised by cold-induced vasodilation in some people (drawn per run, not modeled as cycles).
 */
export function simulatePart(
  part: PartId, c: Conditions, d: Draw, opts: SimOptions, thresholds: { impair: number; frost: number; frostEarly: number },
): SimResult {
  const s = PART_SPECS[part];
  const dt = opts.dtSec ?? 5;
  const steps = Math.round((opts.minutes * 60) / dt);
  const perMin = Math.round(60 / dt);
  const U = outwardConductance(part, c, d);
  // Got wet partway through: dry conductance until then, wet after.
  const wetStep = c.wet && c.wetFromMin != null && c.wetFromMin > 0 ? Math.round((c.wetFromMin * 60) / dt) : 0;
  const Udry = wetStep ? outwardConductance(part, { ...c, wet: false }, d) : U;
  const act = ACTIVITY_PERF[c.activity];
  const wWarm = s.wWarm * d.perfusion * act;
  // Activity also keeps vessels more open at a given skin temperature.
  const floorFrac = Math.min(0.6, s.wMinFrac * (0.6 + 0.4 * act) + d.civd);
  let Tc = s.Tc0;
  let Ts = s.Ts0;
  let tImpair = Ts <= thresholds.impair ? 0 : Infinity;
  let tFrost = Infinity;
  let tFrostEarly = Infinity;
  const skin = opts.trace ? new Float32Array(opts.minutes + 1) : undefined;
  if (skin) skin[0] = Ts;
  const air = c.airC;

  let TsPrev = Ts;
  for (let i = 1; i <= steps; i++) {
    // Vasoconstriction: full warm flow at skin ≥ 32 °C, down to the floor by 18 °C.
    const x = Math.min(1, Math.max(0, (Ts - 18) / 14));
    const w = wWarm * (floorFrac + (1 - floorFrac) * x * x);
    const qBlood = w * (BLOOD_C - Tc);
    const qCs = s.Kcs * (Tc - Ts);
    const qOut = (i <= wetStep ? Udry : U) * (Ts - air);
    Tc += ((qBlood - qCs) * dt) / s.Cc;
    Ts += ((qCs - qOut) * dt) / s.Cs;
    if (Ts < air) Ts = air;
    // Crossing times are linearly interpolated inside the step, so resolution is not limited to dt.
    const cross = (th: number) => (((i - 1) + (TsPrev - th) / (TsPrev - Ts)) * dt) / 60;
    if (tImpair === Infinity && Ts <= thresholds.impair) tImpair = cross(thresholds.impair);
    if (tFrostEarly === Infinity && Ts <= thresholds.frostEarly) tFrostEarly = cross(thresholds.frostEarly);
    if (tFrost === Infinity && Ts <= thresholds.frost) tFrost = cross(thresholds.frost);
    TsPrev = Ts;
    if (skin && i % perMin === 0) skin[i / perMin] = Ts;
    if (!skin && opts.stopEarly !== false && tFrost !== Infinity && tImpair !== Infinity) break;
  }
  return { tImpair, tFrost, tFrostEarly, skin, finalSkin: Ts };
}
