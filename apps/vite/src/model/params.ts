// Physical parameters for the two-node (core tissue + skin) model of each body part.
// All heat terms are per unit skin area: W/m², W/(m²·K), J/(m²·K).

export type PartId = 'hands' | 'feet' | 'ears' | 'nose';
export const PARTS: PartId[] = ['hands', 'feet', 'ears', 'nose'];

export interface PartSpec {
  label: string;
  /** Heat capacity of the core tissue node per skin area, J/(m²·K). */
  Cc: number;
  /** Heat capacity of the skin node per skin area, J/(m²·K). */
  Cs: number;
  /** Conductance core → skin, W/(m²·K). */
  Kcs: number;
  /** Warm perfusion heat-transfer coefficient (blood → core), W/(m²·K). */
  wWarm: number;
  /** Fraction of warm perfusion left at full cold vasoconstriction. */
  wMinFrac: number;
  /** Forced-convection coefficient: h_c = coef · v^0.62 (v in m/s at the part). */
  convCoef: number;
  /** Natural-convection floor, W/(m²·K). */
  natConv: number;
  /** How much of the body-height wind reaches this part (feet sit low, ears and nose stick out). */
  windExposure: number;
  /** Starting temperatures after time indoors, °C. */
  Tc0: number;
  Ts0: number;
  /** First threshold, °C skin, and how we name it. */
  impairC: number;
  impairLabel: string;
}

// Face skin (nose, ears) vasoconstricts far less than fingers, so it keeps a high perfusion floor.
// Nose and ear convection uses an effective face coefficient fitted to the NWS wind chill
// frostbite chart (which is built on bare face skin), not a small-cylinder correlation.
// Fingers ~2 cm diameter: forced-convection correlation for a cylinder gives h ≈ 18·v^0.62.
// Hands' capacities and perfusion were tuned so a bare hand in 10 °C still air drops from
// 29.9 °C to about 19.5 °C in 10 minutes (Budidha & Kyriacou 2018). See tests/model.test.ts.
export const PART_SPECS: Record<PartId, PartSpec> = {
  hands: {
    label: 'Hands',
    Cc: 6000, Cs: 1400, Kcs: 90, wWarm: 22, wMinFrac: 0.06,
    convCoef: 18, natConv: 4, windExposure: 1,
    Tc0: 32.5, Ts0: 29.9,
    impairC: 15, impairLabel: 'clumsy hands',
  },
  feet: {
    label: 'Feet',
    Cc: 12000, Cs: 2600, Kcs: 80, wWarm: 18, wMinFrac: 0.05,
    convCoef: 14, natConv: 4, windExposure: 0.35,
    Tc0: 31.5, Ts0: 29.5,
    impairC: 10, impairLabel: 'numb toes',
  },
  ears: {
    label: 'Ears',
    Cc: 4500, Cs: 2000, Kcs: 120, wWarm: 28, wMinFrac: 0.2,
    convCoef: 5.5, natConv: 4.5, windExposure: 1,
    Tc0: 32, Ts0: 30.5,
    impairC: 10, impairLabel: 'numb ears',
  },
  nose: {
    label: 'Nose',
    Cc: 7500, Cs: 2700, Kcs: 120, wWarm: 32, wMinFrac: 0.25,
    convCoef: 4, natConv: 4.5, windExposure: 1,
    Tc0: 33, Ts0: 31.5,
    impairC: 10, impairLabel: 'numb nose',
  },
};

export const BLOOD_C = 36.8;
/** Linearized radiative coefficient near 0 °C, W/(m²·K). */
export const H_RAD = 4.6;
/** Reported wind is at 10 m. NWS wind chill uses about 2/3 of it at face height. */
export const WIND_10M_TO_BODY = 0.67;

/** Thresholds (°C skin). */
export const CLUMSY_C = 15; // Heus, Daanen & Havenith 1995: minimum finger skin temp for hand function.
export const FROSTBITE_C = -0.55; // Tissue typically freezes at -0.55 °C (Handford et al. 2014).
export const FROSTBITE_EARLY_C = 2; // Injury can occur as high as 2 °C.

export type Gloves = 'none' | 'liner' | 'insulated' | 'mittens';
export type Boots = 'sneakers' | 'insulated' | 'winter';
export type Headwear = 'none' | 'hat' | 'hatMask';
export type Activity = 'rest' | 'walking' | 'active';

/** Dry insulation, m²·K/W (1 clo = 0.155). Values are typical ranges for consumer gear. */
export const GLOVE_R: Record<Gloves, number> = { none: 0, liner: 0.065, insulated: 0.13, mittens: 0.2 };
export const BOOT_R: Record<Boots, number> = { sneakers: 0.07, insulated: 0.16, winter: 0.26 };
export const EAR_R: Record<Headwear, number> = { none: 0, hat: 0.12, hatMask: 0.14 };
export const NOSE_R: Record<Headwear, number> = { none: 0, hat: 0, hatMask: 0.07 };

/** Activity raises extremity perfusion (warm central blood reaches the fingers and toes). */
export const ACTIVITY_PERF: Record<Activity, number> = { rest: 1, walking: 1.6, active: 2.3 };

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
export const RISK_FACTORS: Record<RiskFactor, { label: string; perf: [number, number] }> = {
  raynauds: { label: "Raynaud's", perf: [0.35, 0.9] },
  diabetes: { label: 'Diabetes', perf: [0.6, 1.0] },
  smoking: { label: 'Smoking', perf: [0.65, 1.0] },
  betaBlockers: { label: 'Beta blockers', perf: [0.65, 1.0] },
  priorFrostbite: { label: 'Earlier frostbite', perf: [0.6, 1.0] },
  alcohol: { label: 'Alcohol today', perf: [0.7, 1.2] },
};
