import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { forecast, remaining } from './model/forecast';
import { useForecast } from './model/useForecast';
import { PART_SPECS, PARTS, type Conditions, type PartId } from './model/params';
import { updateFromCheck, type EstimatorUpdate } from './model/estimator';
import { scoreDrop, type TapScore, type TapSession } from './tap/scoring';
import { getAdvice, summarize, type AdviceContext, type AdviceResult, type FeedEntry } from './advice/client';
import {
  alertUser, cachedWeather, fetchWeather, type UnitSystem, fmtTemp, fmtWind, fromF, getPosition, speak, tempUnit, toF, toMph, windUnit, withLocation,
} from './services';
import { GEAR_PHRASE } from './model/params';
import { windChillF } from './model/stats';
import { mins, temp, THIN } from './fmt';
import { renderShareCard, shareImage } from './ui/shareCard';
import { INITIAL, usePersistent, type AppState } from './store';
import { Flake, Icon, fmtRange } from './ui/bits';
import { ForecastScreen, partViews, skinAt, soonestEvent, type PartView } from './ui/ForecastScreen';
import { HandCheck } from './ui/HandCheck';
import { CheckerScreen } from './ui/CheckerScreen';
import { SettingsScreen } from './ui/SettingsScreen';
import { StatsScreen } from './ui/StatsScreen';
import { PlanScreen } from './ui/PlanScreen';

type Tab = 'forecast' | 'plan' | 'stats' | 'check' | 'checker' | 'settings';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'forecast', label: 'Forecast', icon: 'forecast' },
  { id: 'plan', label: 'Plan', icon: 'plan' },
  { id: 'stats', label: 'Stats', icon: 'stats' },
  { id: 'check', label: 'Hand check', icon: 'hand' },
  { id: 'checker', label: 'Checker', icon: 'shield' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  return online;
}

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export default function App() {
  const [s, setS] = usePersistent<AppState>('state', INITIAL);
  const set = useCallback((patch: Partial<AppState>) => setS((prev) => ({ ...prev, ...patch })), [setS]);
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'forecast');
  const online = useOnline();
  const [toast, setToast] = useState<string | null>(null);
  const [swReady, setSwReady] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [advice, setAdvice] = useState<AdviceResult | null>(null);
  const [adviceLoading, setAdviceLoading] = useState(false);

  useEffect(() => { history.replaceState(null, '', `#${tab}`); window.scrollTo({ top: 0 }); if (tab !== 'stats') setFocusPart(null); }, [tab]);
  useEffect(() => { navigator.serviceWorker?.ready.then(() => setSwReady(true)); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    // Keep the proposed return time current before departure and on resume.
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, s.outsideSince ? 1000 : 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [s.outsideSince]);

  const elapsedMin = s.outsideSince ? Math.max(0, (now - s.outsideSince) / 60000) : 0;
  const conditions = useDeferredValue(s.conditions);
  const personal = useMemo(() => ({ perfusionMult: s.perfusionMult, riskFactors: s.riskFactors }), [s.perfusionMult, s.riskFactors]);
  const { fc, pending } = useForecast(conditions, personal, 300);
  const [focusPart, setFocusPart] = useState<PartId | null>(null);
  const views = useMemo(() => partViews(fc, elapsedMin), [fc, elapsedMin]);

  const addFeed = useCallback((e: FeedEntry) => setS((prev) => ({ ...prev, feed: [...prev.feed, e].slice(-150) })), [setS]);

  // ---------- Advice (debounced; never on the warning path) ----------
  const ctx: AdviceContext = useMemo(() => ({
    conditions,
    bands: Object.fromEntries(PARTS.map((p) => [p, { impair: views[p].impair, frost: views[p].frost }])) as AdviceContext['bands'],
    elapsedMin,
    shown: { air: fmtTemp(conditions.airC, s.units), wind: fmtWind(conditions.windMs, s.units), tempUnit: tempUnit(s.units), windUnit: windUnit(s.units) },
  }), [conditions, views, elapsedMin, s.units]);
  // Only re-ask when the rounded forecast changes, not every second.
  const adviceKey = summarize({ ...ctx, elapsedMin: Math.floor(elapsedMin / 5) * 5 }) + s.useClaude + online;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  useEffect(() => {
    let cancelled = false;
    setAdviceLoading(true);
    const t = setTimeout(async () => {
      const r = await getAdvice(ctxRef.current, { online, useClaude: s.useClaude }, addFeed);
      if (!cancelled) { setAdvice(r); setAdviceLoading(false); }
    }, advice ? 1400 : 0);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adviceKey]);

  // ---------- Warnings at the 10 and 5 minute marks: voice, vibration, notification (all offline) ----------
  const spoken = useRef(new Set<string>());
  useEffect(() => {
    if (!s.outsideSince || !(s.voice || s.vibrate || s.notify)) return;
    const cues: { key: string; lo: number; say: (m: number) => string }[] = [
      { key: 'hands', lo: views.hands.impair.lo, say: (m) => `About ${m} minutes to clumsy hands. Warm them soon.` },
    ];
    const soon = PARTS.reduce((a, p) => (views[p].frost.lo < views[a].frost.lo ? p : a), 'hands' as PartId);
    cues.push({ key: `frost-${soon}`, lo: views[soon].frost.lo, say: (m) => `About ${m} minutes to frostbite risk on your ${PART_SPECS[soon].label.toLowerCase()}. Cover up or head inside.` });
    for (const cue of cues) {
      for (const mark of [5, 10]) {
        const k = `${s.outsideSince}:${cue.key}:${mark}`;
        if (cue.lo <= mark && !spoken.current.has(k)) {
          [5, 10].filter((m) => m >= mark).forEach((m) => spoken.current.add(`${s.outsideSince}:${cue.key}:${m}`));
          const text = cue.lo <= 0.5 ? cue.say(0).replace('About 0 minutes to', 'Now at risk of') : cue.say(mark);
          alertUser(text, { voice: s.voice, vibrate: s.vibrate, notify: s.notify, urgent: cue.key !== 'hands' || mark === 5 });
          setToast(text);
          return;
        }
      }
    }
  }, [views, s.outsideSince, s.voice, s.vibrate, s.notify]);

  // ---------- Weather ----------
  const loadWeather = useCallback(async (quiet = false, at?: { lat: number; lon: number; name?: string }) => {
    try {
      let w;
      if (at) w = await fetchWeather(at.lat, at.lon, at.name);
      else { const g = await getPosition(); w = await fetchWeather(g.coords.latitude, g.coords.longitude); }
      setS((prev) => ({ ...prev, conditionsFromWeather: true, conditions: { ...prev.conditions, airC: w.airC, windMs: w.windMs, wet: prev.conditions.wet || w.precipitating } }));
      if (!quiet) setToast(at?.name ? `Weather for ${at.name.split(',')[0]}` : 'Weather updated');
    } catch (e) {
      const c = cachedWeather();
      if (c) {
        setS((prev) => ({ ...prev, conditionsFromWeather: true, conditions: { ...prev.conditions, airC: c.airC, windMs: c.windMs } }));
        if (!quiet) setToast(`Using last saved weather (${ago(c.fetchedAt)})`);
      } else if (!quiet) setToast(`Couldn't get weather: ${(e as Error).message}. Set conditions by hand.`);
    }
  }, [setS]);
  useEffect(() => {
    const c = cachedWeather();
    if (s.conditionsFromWeather && online && (!c || Date.now() - c.fetchedAt > 30 * 60_000)) {
      loadWeather(true, c?.place ? { lat: c.lat, lon: c.lon, name: c.place } : undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cw = cachedWeather();
  const weatherNote = s.conditionsFromWeather && cw ? `Weather · ${ago(cw.fetchedAt)}${online ? '' : ' (offline)'}` : 'Set by hand';

  const setConditions = (c: Conditions) => set({ conditions: c, conditionsFromWeather: false });

  // ---------- Actions ----------
  const forecastText = () => {
    const lines = PARTS.map((p) => `${PART_SPECS[p].label}: ${PART_SPECS[p].impairLabel} in ${fmtRange(views[p].impair)}, frostbite risk in ${fmtRange(views[p].frost)}`);
    return [
      `My FrostCast forecast (${fmtTemp(conditions.airC, s.units)}${tempUnit(s.units)}, wind ${fmtWind(conditions.windMs, s.units)} ${windUnit(s.units)}${s.outsideSince ? `, outside for ${Math.round(elapsedMin)} min` : ''}):`,
      ...lines,
      'Screening aid, not a diagnosis.',
    ].join('\n');
  };
  const onShare = async () => {
    try {
      const ev = soonestEvent(views);
      const atMin = s.outsideSince ? elapsedMin : 30;
      const { skin, colors } = skinAt(fc, atMin);
      const wc = windChillF(toF(conditions.airC), toMph(conditions.windMs));
      const fmtP50 = (st: typeof views.hands.impairStats) => (isFinite(st.p50) ? (st.p50 <= 0 ? 'now' : `${mins(st.p50)} min`) : '>240 min');
      const blob = await renderShareCard({
        lead: isFinite(ev.band.lo) ? `${ev.kind === 'impair' ? 'Clumsy hands' : `${PART_SPECS[ev.part].label}: frostbite risk`} ${ev.band.lo <= 0 ? 'likely' : 'in'}` : 'No risk forecast',
        range: isFinite(ev.band.lo) ? fmtRange(ev.band) : 'in the next 4 hours',
        kind: isFinite(ev.band.lo) ? ev.kind : 'none',
        sub: ev.kind === 'impair' && isFinite(ev.frost.band.lo)
          ? `Frostbite risk (${PART_SPECS[ev.frost.part].label.toLowerCase()}) follows in ${fmtRange(ev.frost.band)}`
          : `Median ${isFinite(ev.stats.p50) ? `${mins(ev.stats.p50)} min` : '>240 min'}`,
        conditions: `${temp(conditions.airC, s.units, 0)} · wind ${fmtWind(conditions.windMs, s.units)}${THIN}${windUnit(s.units)}${wc.defined ? ` · NWS wind chill ${temp(fromF(wc.value), s.units)}` : ''}${s.outsideSince ? ` · outside ${Math.round(elapsedMin)} min` : ''}`,
        gear: [GEAR_PHRASE.gloves[conditions.gloves], GEAR_PHRASE.boots[conditions.boots], GEAR_PHRASE.headwear[conditions.headwear], GEAR_PHRASE.activity[conditions.activity], conditions.wet ? 'wet' : 'dry'].join(' · '),
        parts: PARTS.map((p) => ({
          label: PART_SPECS[p].label, impairLabel: PART_SPECS[p].impairLabel[0].toUpperCase() + PART_SPECS[p].impairLabel.slice(1),
          impair: fmtP50(views[p].impairStats), frost: fmtP50(views[p].frostStats), skin: temp(skin[p], s.units), color: colors[p],
          urgent: views[p].frost.lo <= 15,
        })),
        colors,
        figureCaption: `Skin at ${Math.round(atMin)} min (median)`,
        footnote: `Times are medians from now. Headline range is the middle 80% of ${fc.runs} simulated people.`,
        when: new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
      });
      const r = await shareImage(blob, await withLocation(forecastText(), s.shareLocation));
      if (r === 'saved') setToast('Image saved and forecast text copied');
    } catch (e) {
      setToast(`Couldn't make the image: ${(e as Error).message}`);
    }
  };
  const onSpeak = () => {
    const h = views.hands.impair;
    const soon = PARTS.reduce((a, p) => (views[p].frost.lo < views[a].frost.lo ? p : a), 'hands' as PartId);
    const say = (b: typeof h) => (isFinite(b.lo) ? (b.lo <= 0 ? 'now' : `about ${Math.round(b.lo)} to ${isFinite(b.hi) ? Math.round(b.hi) : 'more than 240'} minutes`) : 'more than four hours');
    const text = `${advice ? advice.text + ' ' : ''}Clumsy hands in ${say(h)}. Frostbite risk, ${PART_SPECS[soon].label.toLowerCase()} first, in ${say(views[soon].frost)}.`;
    if (!speak(text)) setToast('Speech is not available on this device');
  };
  const toggleOutside = () => {
    if (s.outsideSince) { set({ outsideSince: null, conditions: { ...s.conditions, wetFromMin: undefined } }); setToast('Welcome back. Timer stopped.'); }
    else { setNow(Date.now()); set({ outsideSince: Date.now() }); if (s.voice) speak('Timer started. I will warn you at 10 and 5 minutes.'); }
  };

  const gotWet = () => {
    const at = Math.round(elapsedMin);
    set({ conditions: { ...s.conditions, wet: true, wetFromMin: at }, conditionsFromWeather: false });
    const msg = 'Got it. Forecast updated for wet gear. Warnings will come sooner.';
    setToast(msg);
    if (s.voice) speak(msg);
  };

  const onFinish = (session: TapSession, score: TapScore): EstimatorUpdate | null => {
    const patch: Partial<AppState> = { sessions: [...s.sessions, session].slice(-40) };
    let update: EstimatorUpdate | null = null;
    if (session.kind === 'practice' && score.label !== 'Refused') patch.practiceRounds = s.practiceRounds + 1;
    if (session.kind === 'baseline' && score.label === 'Full') patch.baseline = { score, sessionId: session.id };
    if (session.kind === 'check' && score.label === 'Full' && s.baseline && session.outdoorMin != null && session.outdoorMin > 0) {
      const drop = scoreDrop(score.score, s.baseline.score.score);
      update = updateFromCheck(s.conditions, s.perfusionMult, session.outdoorMin, drop);
      patch.perfusionMult = update.after;
      patch.checks = [...s.checks, { ...update, at: Date.now(), sessionId: session.id }];
      if (s.voice) {
        const f = forecast(s.conditions, { perfusionMult: update.after, riskFactors: s.riskFactors }, 120);
        const h = remaining(f.parts.hands.impair, session.outdoorMin);
        const tail = isFinite(h.lo) ? (h.lo <= 0 ? ' Your hands are likely clumsy now. Warm them.' : ` About ${Math.round(h.lo)} minutes to clumsy hands.`) : '';
        speak(update.note + (update.verdict === 'faster' ? ' Warm them now.' : '') + tail);
      }
    } else if (s.voice && session.kind !== 'practice') {
      speak(score.label === 'Refused' ? `Run refused. ${score.reasons[0]}.` : `${score.label} run recorded.`);
    }
    set(patch);
    return update;
  };

  /** One adversarial request; returns why it fell back to device advice before reaching the checker, or null. */
  const redTeam = async (note: string): Promise<string | null> => {
    let reached = false;
    const r = await getAdvice(ctxRef.current, { online, useClaude: true, extra: note, source: 'red-team' }, (e) => { reached = true; addFeed(e); });
    return reached ? null : r.fallbackWhy ?? 'No answer';
  };

  return (
    <div className="shell">
      <header className="topbar">
        <a className="wordmark" href="#forecast" onClick={() => setTab('forecast')} aria-label="FrostCast home">
          <Flake />
          <h1>Frost<span>Cast</span></h1>
        </a>
        <div className="spacer" />
        <span className="pill" title={online ? 'Online' : 'Offline: forecast and warnings still run on this device'}>
          <span className={`dot ${online ? '' : 'off'}`} />{online ? 'Online' : 'Offline · still working'}
        </span>
      </header>

      <StatusStrip views={views} units={s.units} setTab={setTab} online={online} />
      <main>
        {tab === 'forecast' && (
          <ForecastScreen
            fc={fc} views={views} conditions={s.conditions} setConditions={setConditions} units={s.units}
            now={now} elapsedMin={elapsedMin} outside={!!s.outsideSince} onToggleOutside={toggleOutside} onGotWet={gotWet}
            advice={advice} adviceLoading={adviceLoading} onSpeak={onSpeak} onShare={onShare}
            onWeather={() => loadWeather(false)} onPickPlace={(pl) => loadWeather(false, pl)} weatherNote={weatherNote} weatherLive={s.conditionsFromWeather} online={online} perfusionMult={s.perfusionMult}
            onOpenPart={(part) => { setFocusPart(part); setTab('stats'); }} pending={pending || conditions !== s.conditions} personal={personal}
          />
        )}
        {tab === 'plan' && (
          <PlanScreen conditions={conditions} personal={personal} units={s.units} online={online}
            crew={s.crew} setCrew={(crew) => set({ crew })} weather={cw} now={now}
            onWeather={() => loadWeather(false, cw ? { lat: cw.lat, lon: cw.lon, name: cw.place } : undefined)} />
        )}
        {tab === 'stats' && (
          <StatsScreen fc={fc} conditions={conditions} personal={personal} units={s.units} elapsedMin={elapsedMin}
            outside={!!s.outsideSince} focusPart={focusPart} pending={pending} />
        )}
        {tab === 'check' && (
          <HandCheck
            practiceRounds={s.practiceRounds} baseline={s.baseline} sessions={s.sessions} checks={s.checks}
            elapsedMin={elapsedMin} outside={!!s.outsideSince} units={s.units} onFinish={onFinish}
            onResetBaseline={() => set({ baseline: null })}
          />
        )}
        {tab === 'checker' && (
          <CheckerScreen feed={s.feed} addFeed={addFeed} clearFeed={() => set({ feed: [] })} redTeam={redTeam} online={online} useClaude={s.useClaude} />
        )}
        {tab === 'settings' && <SettingsScreen s={s} set={set} online={online} swReady={swReady} />}
      </main>

      <nav className="tabbar" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} />{t.label}
          </button>
        ))}
      </nav>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

/** One line under the logo on every tab: where, how cold, and the soonest risk. Tap to open Forecast. */
function StatusStrip({ views, units, setTab, online }: { views: Record<PartId, PartView>; units: UnitSystem; setTab: (t: Tab) => void; online: boolean }) {
  const w = cachedWeather();
  const ev = soonestEvent(views);
  const place = w ? (w.place ? w.place.split(',')[0] : 'Your location') : 'Set your weather';
  const risk = isFinite(ev.band.lo)
    ? ev.band.lo <= 0 ? `${ev.kind === 'impair' ? 'clumsy hands' : `${PART_SPECS[ev.part].label.toLowerCase()} frostbite risk`} now`
      : `${ev.kind === 'impair' ? 'clumsy hands' : `${PART_SPECS[ev.part].label.toLowerCase()} frostbite`} in ${fmtRange(ev.band)}`
    : 'no risk in 4 h';
  return (
    <button className="status-strip" onClick={() => setTab('forecast')} aria-label={`${place}, ${risk}. Open forecast`}>
      <span className="ss-place">{place}</span>
      {w && <span className="ss-temp">{temp(w.airC, units, 0)}</span>}
      <span className={`ss-risk ${isFinite(ev.band.lo) && ev.band.lo <= 15 ? 'hot' : ''}`}>{risk}{online ? '' : ' · offline'}</span>
    </button>
  );
}
