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

function fmtClock(min: number) {
  const s = Math.floor(min * 60);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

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
  onGotWet: () => void;
}

export function TripCard(p: Props) {
  const [plan, setPlan] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(KEY));
      return PLANS.includes(saved) ? saved : 30;
    } catch { return 30; }
  });
  useEffect(() => {
    try { localStorage.setItem(KEY, String(plan)); } catch { /* keep the in-memory plan */ }
  }, [plan]);
  const remainingPlan = Math.max(0, plan - p.elapsedMin);
  const r = useMemo(() => tripCheck(p.c, p.personal, remainingPlan, p.caution, p.cautious), [p.c, p.personal, remainingPlan, p.caution, p.cautious]);
  const mobile = useNarrow();
  const part = PART_SPECS[r.limitPart].label.toLowerCase();
  const { limit: safeMin, left, clock, verdict, message } = tripReturn(r, plan, p.elapsedMin, p.now, p.outside);
  const share = <FriendShare message={message} pending={p.pending} />;
  const shorter = PLANS.filter(m => m < plan && m <= safeMin).at(-1);

  if (p.outside) {
    return (
      <section className={`slab t1 reveal trip trip-${r.level}`}>
        <h2><Art name="clock" /> <span>On your trip</span><span className="hint">Outside for {fmtClock(p.elapsedMin)}</span></h2>
        <div className="trip-count">
          {left > 0 ? <><b>{Math.ceil(left)}</b><span>min until you should head in</span></> : <><b>Now</b><span>head inside and warm up</span></>}
        </div>
        {left > 0 && <p className="trip-line" style={{ marginBottom: 20 }}>Be inside by {clock}.{r.level === 'stop' && ` Watch for frostbite risk on your ${part}.`}{r.level === 'careful' && ' Your hands may get clumsy.'}</p>}
        <div className="trip-actions">
          <button className="btn primary" onClick={p.onToggleOutside}><Icon name="door" /> I'm back inside</button>
          {share}
          {!p.c.wet && <button className="btn ghost" onClick={p.onGotWet}><Icon name="drop" /> I just got wet</button>}
        </div>
        {p.c.wet && <div className="wet-note">The forecast includes wet gear{p.c.wetFromMin != null && ` since minute ${p.c.wetFromMin}`}.</div>}
      </section>
    );
  }

  return (
    <section className={`slab t1 reveal trip trip-${r.level}`}>
      <h2><Art name="clock" /> <span>Before you go</span></h2>
      <div className="trip-verdict" aria-live="polite" aria-busy={p.pending}>
        <div className="trip-head"><VerdictGem level={r.level} /><span className={`trip-tag ${r.level}`}>{verdict}</span></div>
        <p className="trip-line">
          {r.level === 'go' && <>Your gear covers the planned {plan} minutes in this forecast.</>}
          {r.level === 'careful' && <>Your hands could get clumsy before your {plan} minutes are up. Keys and zips may be hard to use.</>}
          {r.level === 'stop' && <>Your {part} could reach frostbite risk after about {fmt(r.frostMin)}, before your {plan} minutes are up.</>}
        </p>
      </div>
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

      {r.level !== 'go' && (r.fixes.length > 0 || shorter != null) && (
        <div className="trip-fixes">
          <span className="trip-sub">Tap a fix to apply it</span>
          {r.fixes.slice(0, mobile ? 2 : 3).map((f) => (
            <button key={f.label} className={`fix ${f.covers ? 'covers' : ''}`} onClick={() => p.setConditions({ ...p.c, ...f.patch })}>
              <span className="fix-label">{f.label}</span>
              <span className="fix-gain">{f.covers ? `covers ${plan} min` : `about ${fmt(f.okMin)}`}</span>
            </button>
          ))}
          {shorter != null && <button className="fix" onClick={() => setPlan(shorter)}>
            <span className="fix-label">Keep it shorter</span>
            <span className="fix-gain">{shorter} min</span>
          </button>}
        </div>
      )}

      <GearChecklist conditions={p.c} />
      <div className="trip-actions">
        <button className="btn primary" onClick={p.onToggleOutside}>
          <Icon name="door" /> Start my {plan < 60 ? `${plan}-minute` : `${plan / 60}-hour`} trip
        </button>
        {share}
        <span className="trip-sub">Be back by {clock}. Keep FrostCast open for warnings.</span>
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
