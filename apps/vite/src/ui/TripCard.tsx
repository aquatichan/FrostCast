import { useEffect, useMemo, useState } from 'react';
import type { Personal } from '../model/forecast';
import { PART_SPECS, type Conditions } from '../model/params';
import { tripCheck, type TripBase } from '../model/trip';
import { shareForecast } from '../services';
import { tripReturn } from './tripShare';
import { GearChecklist } from './GearChecklist';
import { Icon, useNarrow } from './bits';
import { Art, VerdictGem } from './LowPolyIcons';

const PLANS = [10, 20, 30, 45, 60, 90, 120];
const KEY = 'frostcast.planMin';
const fmt = (m: number) => (!isFinite(m) || m >= 150 ? 'more than 2 hours' : m >= 90 ? `${Math.round(m / 15) * 15} min` : `${Math.max(1, Math.round(m))} min`);

interface Props {
  c: Conditions;
  personal: Personal;
  caution: number;
  cautious: TripBase;
  outside: boolean;
  now: number;
  pending: boolean;
  elapsedMin: number;
  setConditions: (c: Conditions) => void;
  onToggleOutside: () => void;
}

export function TripCard(p: Props) {
  const [plan, setPlan] = useState<number>(() => Number(localStorage.getItem(KEY)) || 30);
  useEffect(() => { localStorage.setItem(KEY, String(plan)); }, [plan]);
  const remainingPlan = Math.max(0, plan - p.elapsedMin);
  const r = useMemo(() => tripCheck(p.c, p.personal, remainingPlan, p.caution, p.cautious), [p.c, p.personal, remainingPlan, p.caution, p.cautious]);
  const mobile = useNarrow();
  const part = PART_SPECS[r.limitPart].label.toLowerCase();
  const { limit: safeMin, left, clock, verdict, message } = tripReturn(r, plan, p.elapsedMin, p.now, p.outside);
  const share = <FriendShare message={message} pending={p.pending} />;

  if (p.outside) {
    return (
      <section className={`slab t1 reveal span-all trip trip-${left <= 5 ? 'stop' : left <= 15 ? 'careful' : 'go'}`}>
        <h2><Art name="clock" /> <span>On your trip</span></h2>
        <div className="trip-count">
          {left > 0 ? <><b>{Math.ceil(left)}</b><span>min until you should head in</span></> : <><b>Now</b><span>head inside and warm up</span></>}
        </div>
        {left > 0 && <p className="trip-line" style={{ marginBottom: 20 }}>Be inside by {clock}.{r.level !== 'go' && ` Your ${r.level === 'stop' ? part : 'hands'} set the limit.`}</p>}
        <div className="trip-actions">
          <button className="btn primary" onClick={p.onToggleOutside}><Icon name="door" /> I'm back inside</button>
          {share}
        </div>
      </section>
    );
  }

  return (
    <section className={`slab t1 reveal span-all trip trip-${r.level}`}>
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
        <div className="trip-head"><VerdictGem level={r.level} /><span className={`trip-tag ${r.level}`}>{verdict}</span></div>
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

      <GearChecklist conditions={p.c} />
      <div className="trip-actions">
        <button className="btn primary" onClick={p.onToggleOutside}>
          <Icon name="door" /> Start my {plan < 60 ? `${plan}-minute` : `${plan / 60}-hour`} trip
        </button>
        {share}
        <span className="trip-sub">Be back by {clock}. You'll get warnings at 10 and 5 minutes.</span>
      </div>
    </section>
  );
}

function FriendShare({ message, pending }: { message: string; pending: boolean }) {
  const [result, setResult] = useState<'copied' | 'manual' | null>(null);
  useEffect(() => { setResult(null); }, [message]);
  const send = async () => {
    setResult(null);
    try {
      // No location prompt or personal data in a check-in.
      if (await shareForecast(message, false) === 'copied') setResult('copied');
    } catch { setResult('manual'); }
  };
  return (
    <>
      <button className="btn ghost" onClick={send} disabled={pending}><Icon name="share" /> Bring a friend</button>
      {result === 'copied' && <span className="trip-sub" role="status">Copied. Paste it into a message to your friend.</span>}
      {result === 'manual' && <label className="friend-copy">Copy this message for your friend
        <textarea readOnly value={message} rows={4} onFocus={(e) => e.target.select()} />
      </label>}
    </>
  );
}
