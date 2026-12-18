import { useEffect, useMemo, useRef, useState } from 'react';
import { HORIZON_MIN, remaining, shiftStats, type Band, type Forecast, type TimeStats } from '../model/forecast';
import { mins, temp, THIN } from '../fmt';
import { GEAR_LABELS, PART_SPECS, PARTS, type Conditions, type PartId } from '../model/params';
import type { AdviceResult } from '../advice/client';
import { type WeatherReading, type Place, fmtTemp, fmtWind, fromF, fromMph, tempUnit, windUnit, type UnitSystem } from '../services';
import { Icon, Seg, Switch, useNarrow } from './bits';
import { LowPolyFigure, tempColor } from './LowPolyFigure';
import { FirstAid, LocalBar, PhoneCard } from './EmergencySection';
import { Art, PartArt } from './LowPolyIcons';
import { TripCard } from './TripCard';
import type { Personal } from '../model/forecast';
import { PART_COLOR } from './StatsScreen';

export interface PartView { part: PartId; impair: Band; frost: Band; impairStats: TimeStats; frostStats: TimeStats }

export function partViews(fc: Forecast, elapsedMin: number): Record<PartId, PartView> {
  const out = {} as Record<PartId, PartView>;
  for (const p of PARTS) {
    out[p] = {
      part: p,
      impair: remaining(fc.parts[p].impair, elapsedMin),
      frost: remaining(fc.parts[p].frost, elapsedMin),
      impairStats: shiftStats(fc.parts[p].impairStats, elapsedMin),
      frostStats: shiftStats(fc.parts[p].frostStats, elapsedMin),
    };
  }
  return out;
}

interface Props {
  fc: Forecast;
  views: Record<PartId, PartView>;
  conditions: Conditions;
  setConditions: (c: Conditions) => void;
  units: UnitSystem;
  now: number;
  elapsedMin: number;
  outside: boolean;
  onToggleOutside: () => void;
  onGotWet: () => void;
  advice: AdviceResult | null;
  adviceLoading: boolean;
  onSpeak: () => void;
  onShare: () => void;
  onWeather: () => void;
  onPickPlace: (p: Place) => void;
  weather: WeatherReading | null;
  online: boolean;
  onOpenStats: (p: PartId | 'times') => void;
  pending: boolean;
  personal: Personal;
}

export function ForecastScreen(p: Props) {
  const { views, conditions: c, units } = p;
  const narrow = useNarrow();
  const soonest = useMemo(() => soonestEvent(views), [views]);

  const set = (patch: Partial<Conditions>) => p.setConditions({ ...c, ...patch });
  const tripBase = useMemo(() => ({
    frost: soonest.frost.band.lo, clumsy: views.hands.impair.lo, limitPart: soonest.frost.part,
  }), [soonest, views]);

  return (
    <div className="grid forecast-grid">
      <LocalBar weather={p.weather} units={units} online={p.online} onWeather={p.onWeather} onPickPlace={p.onPickPlace} />
      <TripCard c={c} personal={p.personal} outside={p.outside} elapsedMin={p.elapsedMin} setConditions={p.setConditions} onToggleOutside={p.onToggleOutside}
        onGotWet={p.onGotWet}
        cautious={tripBase} now={p.now} pending={p.pending}
        caution={isFinite(soonest.band.lo) && isFinite(soonest.band.mid) && soonest.band.mid > 0 ? Math.max(0.4, Math.min(1, soonest.band.lo / soonest.band.mid)) : 0.7} />
      <section className="slab t1 reveal advice" style={{ animationDelay: '60ms' }}>
        <h2><Art name="snow" /> <span>What to do now</span></h2>
        {p.advice ? (
          <>
            <p className="text">{p.advice.text}</p>
            <details className="why"><summary>Why this advice?</summary>{p.advice.reason}</details>
            <div className="meta">
              <span className="chip">
                {p.advice.source === 'claude' ? 'Picked by Claude · passed checker' : 'On-device advice'}
              </span>
              {p.advice.source === 'device' && p.advice.fallbackWhy && p.advice.fallbackWhy !== 'AI advice is off' && <span className="muted">{p.advice.fallbackWhy}</span>}
              {p.adviceLoading && <span>Updating…</span>}
              <button className="btn ghost small" onClick={p.onSpeak}><Icon name="speak" /> Read aloud</button>
            </div>
          </>
        ) : <p className="why">Working out advice…</p>}
        <p className="notice" style={{ marginTop: 16 }}>
          FrostCast is a screening aid, not clinically validated, and it never diagnoses. If skin turns white, grey or waxy, or stays numb after rewarming, get medical help.
        </p>
      </section>

      <details className="more span-all" open={!narrow}>
        <summary><span><Art name="book" size={28} /> More</span> Gear, body map, times, phone and first aid</summary>
        <div className="grid more-grid">
          <section className="slab reveal">
            <h2><Art name="thermometer" /> <span>Conditions</span></h2>
            <Controls c={c} set={set} units={units} />
          </section>
          <section className="slab reveal">
            <h2><Art name="people" /> <span>Body map</span> <span className="hint">Tap a part for its chart in Stats</span></h2>
            <BodyMap onOpen={p.onOpenStats} fc={p.fc} units={units} nowMin={p.outside ? p.elapsedMin : null} />
          </section>
          <section className="slab reveal span-all timeline">
            <h2><Art name="clock" /> <span>How long until…</span> <span className="hint">Typical times {p.outside ? 'from now' : 'from when you step out'}</span></h2>
            <Timeline views={views} />
            <div className="row-gap forecast-tools">
              <button className="btn ghost small" onClick={() => p.onOpenStats('times')}><Icon name="stats" /> Detailed times in Stats</button>
              <button className="btn ghost small" onClick={p.onShare} disabled={p.pending}><Icon name="share" /> Share my forecast</button>
            </div>
          </section>
          <PhoneCard airC={c.airC} />
          <FirstAid />
        </div>
      </details>
    </div>
  );
}

/** The first warning: clumsy hands if they come first, else the earliest frostbite risk. */
export function soonestEvent(views: Record<PartId, PartView>) {
  let best: { part: PartId; kind: 'impair' | 'frost'; band: Band; stats: TimeStats } | null = null;
  for (const part of PARTS) {
    const f = views[part].frost;
    if (!best || f.lo < best.band.lo) best = { part, kind: 'frost', band: f, stats: views[part].frostStats };
  }
  const hands = views.hands.impair;
  if (best && hands.lo < best.band.lo) return { part: 'hands' as PartId, kind: 'impair' as const, band: hands, stats: views.hands.impairStats, frost: best };
  return { ...best!, frost: best! };
}

/** Median skin temperature and its color for each part at a minute since stepping out. */
export function skinAt(fc: Forecast, minute: number) {
  const ti = Math.max(0, Math.min(HORIZON_MIN, Math.round(minute)));
  const skin = Object.fromEntries(PARTS.map((p) => [p, fc.parts[p].curve.mid[ti]])) as Record<PartId, number>;
  const colors = Object.fromEntries(PARTS.map((p) => [p, tempColor(skin[p], PART_SPECS[p].impairC)])) as Record<PartId, [number, number, number]>;
  return { ti, skin, colors };
}

const SCRUB_MAX = 120;

function BodyMap({ onOpen, fc, units, nowMin }: {
  onOpen: (p: PartId) => void; fc: Forecast; units: UnitSystem; nowMin: number | null;
}) {
  // Scrub time, in minutes since stepping out. Follows "now" while you're outside unless you grab it.
  const [scrub, setScrub] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const raf = useRef(0);
  const t = Math.min(SCRUB_MAX, Math.max(0, scrub ?? (nowMin != null ? nowMin : 30)));
  const ti = Math.round(t);
  useEffect(() => {
    if (!playing) return;
    const t0 = performance.now(), from = 0, dur = 6000;
    const step = (now: number) => {
      const f = Math.min(1, (now - t0) / dur);
      setScrub(from + (SCRUB_MAX - from) * (1 - Math.pow(1 - f, 2)));
      if (f < 1) raf.current = requestAnimationFrame(step); else setPlaying(false);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]);
  const { skin, colors } = skinAt(fc, ti);
  const labels = Object.fromEntries(PARTS.map((p) => [p, `${PART_SPECS[p].label} skin ${temp(skin[p], units)} at ${ti} min`])) as Record<PartId, string>;
  const card = (part: PartId) => (
    <button type="button" className="part-card" onClick={() => onOpen(part)} aria-label={`${labels[part]}. Open statistics`}>
      <span className="name"><PartArt part={part} color={PART_COLOR[part]} size={24} />{PART_SPECS[part].label}</span>
      <b className="skin"><i className="swatch" style={{ background: `rgb(${colors[part].map(Math.round).join(',')})` }} />{temp(skin[part], units)}</b>
    </button>
  );
  return (
    <>
      <div className="bodymap">
        <div className="col">{card('ears')}{card('hands')}</div>
        <div className="figure"><LowPolyFigure colors={colors} labels={labels} onPick={onOpen} /></div>
        <div className="col">{card('nose')}{card('feet')}</div>
        <div className="scrub-block">
          <div className="scrubber">
            <button type="button" className="btn ghost small" onClick={() => { if (playing) setPlaying(false); else { setScrub(0); setPlaying(true); } }} aria-label={playing ? 'Stop' : 'Play the first two hours'}>
              <Icon name={playing ? 'stop' : 'play'} />
            </button>
            <label className="scrub-track">
              <span className="sr-only">Minutes outside</span>
              <input type="range" min={0} max={SCRUB_MAX} step={1} value={ti}
                onChange={(e) => { setPlaying(false); setScrub(+e.target.value); }} />
            </label>
            <span className="scrub-val mono">{ti}{THIN}min{nowMin != null && Math.abs(ti - nowMin) < 0.5 ? ' · now' : ''}</span>
          </div>
          <div className="temp-legend" aria-hidden="true">
            <i />
            <div><span>warm</span><span>numb / clumsy</span><span>near freezing</span><span>frostbite risk</span></div>
          </div>
        </div>
      </div>
      <p className="footnote" style={{ marginTop: 12 }}>
        Drag or press play to see how skin temperature could change during the first two hours outside.
      </p>
    </>
  );
}

function Timeline({ views }: { views: Record<PartId, PartView> }) {
  const say = (b: Band) => (b.mid <= 0 ? 'now' : isFinite(b.mid) ? `about ${mins(b.mid)}${THIN}min` : isFinite(b.lo) ? 'over 4 h for most people' : 'not within 4 h');
  const tone = (b: Band) => (!isFinite(b.mid) ? 'calm' : b.mid < 15 ? 'soon' : b.mid < 60 ? 'mid' : 'calm');
  const order = [...PARTS].sort((a, b) => Math.min(views[a].impair.mid, views[a].frost.mid) - Math.min(views[b].impair.mid, views[b].frost.mid));
  return (
    <ul className="part-times">
      {order.map((p) => (
        <li key={p}>
          <b><PartArt part={p} color={PART_COLOR[p]} size={32} />{PART_SPECS[p].label}</b>
          <span className={`pt-cell impair t-${tone(views[p].impair)}`}><small>{p === 'hands' ? 'Clumsy hands' : 'Numbness'}</small>{say(views[p].impair)}</span>
          <span className={`pt-cell t-${tone(views[p].frost)}`}><small>Frostbite risk</small>{say(views[p].frost)}</span>
        </li>
      ))}
    </ul>
  );
}

function Controls({ c, set, units }: { c: Conditions; set: (p: Partial<Conditions>) => void; units: UnitSystem }) {
  const us = units === 'us';
  const tVal = fmtTemp(c.airC, units);
  const wVal = fmtWind(c.windMs, units);
  return (
    <div>
      <div className="control">
        <div className="top"><label htmlFor="air">Air temperature</label><span className="val">{tVal}{tempUnit(units)}</span></div>
        <input id="air" type="range" min={us ? -40 : -40} max={us ? 50 : 10} step={1} value={tVal}
          onChange={(e) => set({ airC: us ? fromF(+e.target.value) : +e.target.value })} />
      </div>
      <div className="control">
        <div className="top"><label htmlFor="wind">Wind</label><span className="val">{wVal} {windUnit(units)}</span></div>
        <input id="wind" className="wind" type="range" min={0} max={us ? 50 : 80} step={1} value={wVal}
          onChange={(e) => set({ windMs: us ? fromMph(+e.target.value) : +e.target.value / 3.6 })} />
      </div>
      <div className="control">
        <Switch label="Wet gloves or socks" desc="Snow, sweat or rain soaking through" checked={c.wet} onChange={(wet) => set({ wet, wetFromMin: undefined })} />
      </div>
      <div className="control"><span className="lbl">Hands</span><Seg label="Gloves" value={c.gloves} options={GEAR_LABELS.gloves} onChange={(gloves) => set({ gloves })} /></div>
      <div className="control"><span className="lbl">Feet</span><Seg label="Boots" value={c.boots} options={GEAR_LABELS.boots} onChange={(boots) => set({ boots })} /></div>
      <div className="control"><span className="lbl">Head</span><Seg label="Headwear" value={c.headwear} options={GEAR_LABELS.headwear} onChange={(headwear) => set({ headwear })} /></div>
      <div className="control"><span className="lbl">Activity</span><Seg label="Activity" value={c.activity} options={GEAR_LABELS.activity} onChange={(activity) => set({ activity })} /></div>
    </div>
  );
}
