/// <reference lib="webworker" />
// Planning jobs off the main thread. Day plans stream back one hour at a time.
import { planCrew, planHour, type CrewMember, type HourWx } from './plan';
import type { Personal } from './forecast';
import type { Conditions, PartId } from './params';
import { modelGrid, planShift, type ShiftNeed } from './shift';

export type PlanReq =
  | { id: number; kind: 'day'; hours: HourWx[]; base: Conditions; personal: Personal }
  | { id: number; kind: 'crew'; members: CrewMember[]; env: Pick<Conditions, 'airC' | 'windMs' | 'wet'>; youPerfusion: number }
  | { id: number; kind: 'shift'; c: Conditions; personal: Personal; need: ShiftNeed }
  | { id: number; kind: 'grid'; gear: Pick<Conditions, 'gloves' | 'boots' | 'headwear'> };

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
let current = 0;

self.onmessage = async (e: MessageEvent<PlanReq>) => {
  const r = e.data;
  current = r.id;
  if (r.kind === 'shift') {
    post({ id: r.id, kind: 'shift', result: { typical: planShift(r.c, r.personal, r.need, 0.5), cautious: planShift(r.c, r.personal, r.need, 0.9) } });
    return;
  }
  if (r.kind === 'grid') {
    const noNose: PartId[] = ['hands', 'feet', 'ears'];
    post({ id: r.id, kind: 'grid', result: { all: modelGrid(r.gear, 0.5), noNose: modelGrid(r.gear, 0.5, 32, noNose) } });
    return;
  }
  if (r.kind === 'crew') { post({ id: r.id, kind: 'crew', plan: planCrew(r.members, r.env, r.youPerfusion) }); return; }
  for (let i = 0; i < r.hours.length; i++) {
    if (current !== r.id) return; // a newer request arrived
    post({ id: r.id, kind: 'hour', index: i, hour: planHour(r.hours[i], r.base, r.personal) });
    await new Promise((res) => setTimeout(res, 0)); // let newer requests in
  }
  post({ id: r.id, kind: 'done' });
};
