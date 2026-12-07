import { makeScenario, type Environment, type GearMap, type Scenario } from "../src/index";

export const GEAR = (hands: GearMap["hands"], rest: GearMap["feet"] = "medium"): GearMap => ({
  hands,
  feet: rest,
  ears: rest,
  nose: rest,
});

export const ENV = (airTempC: number, windMs: number, wetness = 0, activity: Environment["activity"] = "rest"): Environment => ({
  airTempC,
  windMs,
  wetness,
  activity,
});

export function scenario(env: Environment, gear: GearMap, extra: Partial<Scenario> = {}): Scenario {
  return { ...makeScenario({ env, gear, runs: 120 }), ...extra };
}
