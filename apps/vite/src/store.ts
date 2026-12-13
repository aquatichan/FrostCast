import { useEffect, useState } from 'react';
import type { Conditions, RiskFactor } from './model/params';
import type { EstimatorUpdate } from './model/estimator';
import type { TapScore, TapSession } from './tap/scoring';
import type { FeedEntry } from './advice/client';
import type { UnitSystem } from './services';

export function usePersistent<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`frostcast.${key}`);
      return raw ? ({ ...(initial as object), ...JSON.parse(raw) } as T) : initial;
    } catch { return initial; }
  });
  useEffect(() => {
    try { localStorage.setItem(`frostcast.${key}`, JSON.stringify(value)); } catch { /* storage full */ }
  }, [key, value]);
  return [value, setValue];
}

export interface AppState {
  conditions: Conditions;
  conditionsFromWeather: boolean;
  perfusionMult: number;
  riskFactors: RiskFactor[];
  units: UnitSystem;
  voice: boolean;
  useClaude: boolean;
  shareLocation: boolean;
  /** Epoch ms when the outdoor session started, or null. */
  outsideSince: number | null;
  practiceRounds: number;
  baseline: { score: TapScore; sessionId: string } | null;
  sessions: TapSession[];
  checks: (EstimatorUpdate & { at: number; sessionId: string })[];
  feed: FeedEntry[];
}

export const INITIAL: AppState = {
  conditions: {
    airC: -12, windMs: 6, wet: false,
    gloves: 'liner', boots: 'insulated', headwear: 'hat', activity: 'walking',
  },
  conditionsFromWeather: false,
  perfusionMult: 1,
  riskFactors: [],
  units: 'us',
  voice: true,
  useClaude: true,
  shareLocation: true,
  outsideSince: null,
  practiceRounds: 0,
  baseline: null,
  sessions: [],
  checks: [],
  feed: [],
};
