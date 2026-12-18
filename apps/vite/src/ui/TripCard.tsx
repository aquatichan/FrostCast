import { useEffect, useMemo, useState } from 'react';
import type { Personal } from '../model/forecast';
import { PART_SPECS, type Conditions } from '../model/params';
import { tripCheck, type TripBase, type TripLevel } from '../model/trip';
import { Icon, useNarrow } from './bits';
import { Art, VerdictGem } from './LowPolyIcons';

const PLANS = [10, 20, 30, 45, 60, 90, 120];
const KEY = 'frostcast.planMin';
const fmt = (m: number) => (!isFinite(m) || m >= 150 ? 'more than 2 hours' : m >= 90 ? `${Math.round(m / 15) * 15} min` : `${Math.max(1, Math.round(m))} min`);
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const VERDICT: Record<TripLevel, { tag: string; cls: string }> = {
  go: { tag: 'Good to go', cls: 'go' },
  careful: { tag: 'Go, with one change', cls: 'careful' },
  stop: { tag: 'Change before you go', cls: 'stop' },
};

interface Props {
  c: Conditions;
  personal: Personal;
  caution: number;
  cautious: TripBase;
  outside: boolean;
  elapsedMin: number;
  setConditions: (c: Conditions) => void;
  onToggleOutside: () => void;
}

export function TripCard(p: Props) {
  const [plan, setPlan] = useState<number>(() => Number(localStorage.getItem(KEY)) || 30);
  useEffect(() => { localStorage.setItem(KEY, String(plan)); }, [plan]);
  const r = useMemo(() => tripCheck(p.c, p.personal, plan, p.caution, p.cautious), [p.c, p.personal, plan, p.caution, p.cautious]);
  const v = VERDICT[r.level];
  const mobile = useNarrow();
  const part = PART_SPECS[r.limitPart].label.toLowerCase();
  const safeMin = r.level === 'stop' ? r.frostMin : Math.min(r.frostMin, r.clumsyMin);

  if (p.outside) {
    const left = Math.min(plan - p.elapsedMin, safeMin); // safeMin already counts from now
    const backBy = Date.now() + Math.max(0, left) * 60_000;
    return (
      <section className={`slab t1 reveal span-all trip trip-${left <= 5 ? 'stop' : left <= 15 ? 'careful' : 'go'}`}>
        <h2><Art name="clock" /> <span>On your trip</span></h2>
        <div className="trip-count">
          {left > 0 ? <><b>{Math.ceil(left)}</b><span>min until you should head in</span></> : <><b>Now</b><span>head inside and warm up</span></>}
        </div>
        <p className="trip-line" style={{ marginBottom: 20 }}>{left > 0 ? `Be inside by ${clock(backBy)}. ` : ''}FrostCast will warn you at 10 and 5 minutes{r.level !== 'go' ? `; your ${r.level === 'stop' ? part : 'hands'} set the limit` : ''}.</p>
        <div className="trip-actions">
          <button className="btn primary" onClick={p.onToggleOutside}><Icon name="door" /> I'm back inside</button>
        </div>
      </section>
    );
  }

  return (
    <section className={`slab t1 reveal span-all trip trip-${v.cls}`}>
      <h2><Art name="clock" /> <span>Before you go</span></h2>
      <div className="trip-ask">
        <span>How long will you be outside?</span>
        <div className="chips" role="radiogroup" aria-label="Planned time outside">
          {PLANS.map((m) => (
            <button key={m} role="radio" aria-checked={plan === m} className={`chip-btn ${plan === m ? 'on' : ''}`} onClick={() => setPlan(m)}>
              {m < 60 ? `${m} min` : `${m / 60} h`.replace('1.5 h', '1½ h')}
            </button>
          ))}
        </div>
      </div>

      <div className="trip-verdict">
        <div className="trip-head"><VerdictGem level={r.level} /><span className={`trip-tag ${v.cls}`}>{v.tag}</span></div>
        <p className="trip-line">
          {r.level === 'go' && <>Dressed like this, most people stay safe for {fmt(safeMin).startsWith('more') ? '' : 'about '}{fmt(safeMin)}. That covers your {plan} minutes.</>}
          {r.level === 'careful' && <>No frostbite risk in {plan} minutes, but your hands get clumsy after about {fmt(r.clumsyMin)}. Fine for walking, hard for keys, zips or first aid.</>}
          {r.level === 'stop' && <>Your {part} could reach frostbite risk after about {fmt(r.frostMin)}, before your {plan} minutes are up.</>}
        </p>
      </div>

      {r.level !== 'go' && (
        <div className="trip-fixes">
          <span className="trip-sub">Tap a fix to apply it</span>
          {r.fixes.slice(0, mobile ? 2 : 3).map((f) => (
            <button key={f.label} className={`fix ${f.covers ? 'covers' : ''}`} onClick={() => p.setConditions({ ...p.c, ...f.patch })}>
              <span className="fix-label">{f.label}</span>
              <span className="fix-gain">{f.covers ? `covers ${plan} min` : `safe for ${fmt(f.okMin)}`}</span>
            </button>
          ))}
          <button className="fix" onClick={() => setPlan(PLANS.filter((m) => m <= safeMin).pop() ?? 10)}>
            <span className="fix-label">Keep it shorter</span>
            <span className="fix-gain">{safeMin >= 10 ? `under ${Math.round(safeMin)} min` : 'a few minutes at most'}</span>
          </button>
        </div>
      )}

      <div className="trip-actions">
        <button className="btn primary" onClick={p.onToggleOutside}>
          <Icon name="door" /> Start my {plan < 60 ? `${plan}-minute` : `${plan / 60}-hour`} trip
        </button>
        <span className="trip-sub">Be back by {clock(Date.now() + Math.min(plan, safeMin) * 60_000)}. You'll get warnings at 10 and 5 minutes.</span>
      </div>
    </section>
  );
}
