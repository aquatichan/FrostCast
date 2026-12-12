"use client";
import { useCallback, useEffect, useState } from "react";
import {
  initialEstimator,
  type Activity,
  type CrewMember,
  type EstimatorState,
  type GearMap,
  type RiskFactor,
} from "@frostcast/engine";

export interface ValidatorEvent {
  at: number;
  source: "llm" | "fallback";
  reason: string | null;
  rejections: Array<{ code: string; detail: string }>;
  excerpt: string | null;
}

export interface AppState {
  env: { airTempC: number; windMs: number; wetness: number; activity: Activity };
  gear: GearMap;
  riskFactors: RiskFactor[];
  /** Epoch ms when the exposure started, or null if not started. */
  startedAt: number | null;
  baselineScores: number[];
  estimator: EstimatorState;
  crew: CrewMember[];
  voice: boolean;
  validatorFeed: ValidatorEvent[];
}

export const DEFAULT_STATE: AppState = {
  env: { airTempC: -5, windMs: 4, wetness: 0, activity: "light" },
  gear: { hands: "light", feet: "medium", ears: "bare", nose: "bare" },
  riskFactors: [],
  startedAt: null,
  baselineScores: [],
  estimator: initialEstimator(true),
  crew: [],
  voice: true,
  validatorFeed: [],
};

const KEY = "frostcast.app.v1";

/** State lives in localStorage on this device only. Nothing is sent anywhere except the advice request. */
export function useAppState() {
  const [state, setState] = useState<AppState>(DEFAULT_STATE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setState({ ...DEFAULT_STATE, ...(JSON.parse(raw) as Partial<AppState>) });
    } catch {
      /* unreadable storage: start fresh */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked: keep working in memory */
    }
  }, [state, ready]);

  const update = useCallback((patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => {
    setState((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) }));
  }, []);

  return { state, update, ready };
}
