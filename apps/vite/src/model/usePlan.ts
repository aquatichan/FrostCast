import { useEffect, useRef, useState } from 'react';
import { planCrew, planHour, type CrewMember, type CrewPlan, type HourPlan, type HourWx } from './plan';
import type { Personal } from './forecast';
import type { Conditions } from './params';
import type { PlanReq } from './planWorker';

// Results survive leaving and re-entering the Plan tab.
const cache = new Map<string, unknown>();

function useJob() {
  const worker = useRef<Worker | null>(null);
  const latest = useRef(0);
  useEffect(() => {
    try { worker.current = new Worker(new URL('./planWorker.ts', import.meta.url), { type: 'module' }); } catch { worker.current = null; }
    return () => worker.current?.terminate();
  }, []);
  return { worker, latest };
}

export function useDayPlan(hours: HourWx[] | null, base: Conditions, personal: Personal) {
  const key = hours ? JSON.stringify(['day', hours, base, personal]) : '';
  const [plan, setPlan] = useState<(HourPlan | null)[]>(() => (cache.get(key) as HourPlan[]) ?? []);
  const [done, setDone] = useState(!!cache.get(key));
  const { worker, latest } = useJob();
  useEffect(() => {
    if (!hours) { setPlan([]); setDone(true); return; }
    const hit = cache.get(key) as HourPlan[] | undefined;
    if (hit) { setPlan(hit); setDone(true); return; }
    const id = ++latest.current;
    const acc: (HourPlan | null)[] = hours.map(() => null);
    setPlan([...acc]); setDone(false);
    const w = worker.current;
    if (!w) {
      const t = setTimeout(() => { const all = hours.map((h) => planHour(h, base, personal)); cache.set(key, all); setPlan(all); setDone(true); }, 0);
      return () => clearTimeout(t);
    }
    w.onmessage = (e: MessageEvent<{ id: number; kind: string; index: number; hour: HourPlan }>) => {
      if (e.data.id !== id) return;
      if (e.data.kind === 'hour') { acc[e.data.index] = e.data.hour; setPlan([...acc]); }
      if (e.data.kind === 'done') { cache.set(key, acc); setDone(true); }
    };
    w.postMessage({ id, kind: 'day', hours, base, personal } satisfies PlanReq);
    return () => { w.onmessage = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { plan, done };
}

export function useCrewPlan(members: CrewMember[], env: Pick<Conditions, 'airC' | 'windMs' | 'wet'>, youPerfusion: number) {
  const key = JSON.stringify(['crew', members, env, youPerfusion]);
  const [plan, setPlan] = useState<CrewPlan | null>(() => (cache.get(key) as CrewPlan) ?? null);
  const [pending, setPending] = useState(false);
  const w = useRef<Worker | null>(null);
  const latest = useRef(0);
  useEffect(() => {
    try { w.current = new Worker(new URL('./planWorker.ts', import.meta.url), { type: 'module' }); } catch { w.current = null; }
    return () => w.current?.terminate();
  }, []);
  useEffect(() => {
    const hit = cache.get(key) as CrewPlan | undefined;
    if (hit) { setPlan(hit); setPending(false); return; }
    const id = ++latest.current;
    setPending(true);
    if (!w.current) { const p = planCrew(members, env, youPerfusion); cache.set(key, p); setPlan(p); setPending(false); return; }
    w.current.onmessage = (e: MessageEvent<{ id: number; plan: CrewPlan }>) => {
      if (e.data.id !== latest.current) return;
      cache.set(key, e.data.plan); setPlan(e.data.plan); setPending(false);
    };
    w.current.postMessage({ id, kind: 'crew', members, env, youPerfusion } satisfies PlanReq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { plan, pending };
}

/** One-shot worker job with caching, for the shift planner and the evidence grid. */
export function useWorkerResult<T>(req: Record<string, unknown> | null): { result: T | null; pending: boolean } {
  const key = req ? JSON.stringify(req) : '';
  const [result, setResult] = useState<T | null>(() => (cache.get(key) as T) ?? null);
  const [pending, setPending] = useState(false);
  const w = useRef<Worker | null>(null);
  const latest = useRef(0);
  useEffect(() => {
    try { w.current = new Worker(new URL('./planWorker.ts', import.meta.url), { type: 'module' }); } catch { w.current = null; }
    return () => w.current?.terminate();
  }, []);
  useEffect(() => {
    if (!req) { setResult(null); return; }
    const hit = cache.get(key) as T | undefined;
    if (hit) { setResult(hit); setPending(false); return; }
    const id = ++latest.current;
    setPending(true); setResult(null);
    if (!w.current) return;
    w.current.onmessage = (e: MessageEvent<{ id: number; result: T }>) => {
      if (e.data.id !== latest.current) return;
      cache.set(key, e.data.result); setResult(e.data.result); setPending(false);
    };
    w.current.postMessage({ ...req, id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { result, pending };
}
