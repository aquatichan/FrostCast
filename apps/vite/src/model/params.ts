// Body parts and the thresholds this app names. The physics (heat capacities, perfusion, gear
// insulation, wind and wet coefficients) lives in @frostcast/engine; see model/thermal.ts.

export type PartId = 'hands' | 'feet' | 'ears' | 'nose';
export const PARTS: PartId[] = ['hands', 'feet', 'ears', 'nose'];

export interface PartSpec {
  label: string;
  /** First threshold, °C skin, and how we name it. Hands use the engine's clumsy threshold. */
  impairC: number;
  impairLabel: string;
}

export const PART_SPECS: Record<PartId, PartSpec> = {
  hands: { label: 'Hands', impairC: 15, impairLabel: 'clumsy hands' },
  feet: { label: 'Feet', impairC: 10, impairLabel: 'numb toes' },
  ears: { label: 'Ears', impairC: 10, impairLabel: 'numb ears' },
  nose: { label: 'Nose', impairC: 10, impairLabel: 'numb nose' },
};

/** Reported wind is at 10 m. NWS wind chill uses about 2/3 of it at face height. */
export const WIND_10M_TO_BODY = 0.67;

/** Thresholds (°C skin). */
export const CLUMSY_C = 15; // Heus, Daanen & Havenith 1995: minimum finger skin temp for hand function.
export const FROSTBITE_C = 2; // Frostbite risk: highest skin temperature with reported injury (Handford et al. 2014). Same as the engine.
export const FREEZE_C = -0.55; // Tissue typically freezes at -0.55 °C.

export type Gloves = 'none' | 'liner' | 'insulated' | 'mittens';
export type Boots = 'sneakers' | 'insulated' | 'winter';
export type Headwear = 'none' | 'hat' | 'hatMask';
export type Activity = 'rest' | 'walking' | 'active';



export const GEAR_LABELS = {
  gloves: { none: 'Bare', liner: 'Liner', insulated: 'Insulated', mittens: 'Mittens' },
  boots: { sneakers: 'Sneakers', insulated: 'Insulated', winter: 'Winter boots' },
  headwear: { none: 'Nothing', hat: 'Hat', hatMask: 'Hat + mask' },
  activity: { rest: 'Standing', walking: 'Walking', active: 'Shoveling' },
} as const;

/** Gear in running text, for sentences and the share image. */
export const GEAR_PHRASE = {
  gloves: { none: 'bare hands', liner: 'liner gloves', insulated: 'insulated gloves', mittens: 'mittens' },
  boots: { sneakers: 'sneakers', insulated: 'insulated boots', winter: 'winter boots' },
  headwear: { none: 'no hat', hat: 'hat', hatMask: 'hat and face mask' },
  activity: { rest: 'standing', walking: 'walking', active: 'shoveling' },
} as const;

export interface Conditions {
  airC: number;
  /** Wind at 10 m, m/s (what weather services report). */
  windMs: number;
  wet: boolean;
  /** If set while wet, gear was dry until this many minutes after stepping out. */
  wetFromMin?: number;
  gloves: Gloves;
  boots: Boots;
  headwear: Headwear;
  activity: Activity;
}

export type RiskFactor = 'raynauds' | 'diabetes' | 'smoking' | 'betaBlockers' | 'priorFrostbite' | 'alcohol';

/** Perfusion ranges each factor applies (multiplied). Wider and lower = earlier, more uncertain. */
export const RISK_FACTORS: Record<RiskFactor, { label: string }> = {
  raynauds: { label: "Raynaud's" },
  diabetes: { label: 'Diabetes' },
  smoking: { label: 'Smoking' },
  betaBlockers: { label: 'Beta blockers' },
  priorFrostbite: { label: 'Earlier frostbite' },
  alcohol: { label: 'Alcohol today' },
};
